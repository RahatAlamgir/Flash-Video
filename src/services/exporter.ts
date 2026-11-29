import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { keyedPicture } from "../overlay/chromaKey";
import { activeCutout } from "../overlay/cutout";
import { canvasSize, frameSizeForShortSide } from "../overlay/frame";
import { renderImageBitmap } from "../overlay/imageRenderer";
import { renderShapeBitmap } from "../overlay/shapeRenderer";
import { renderTextBitmap } from "../overlay/textRenderer";
import { getState } from "../state/store";
import { clipDuration } from "../state/timelineMath";
import type { Clip } from "../types";
import { exportEffects, overlayLook, videoLook } from "./exportLook";
import { loadImage } from "./imageCache";

/** Talks to the Rust export commands (which run FFmpeg). */

export type ExportFormat = "mp4" | "mkv";
export type ResolutionChoice = "match" | "1080" | "720" | "480";
export type QualityChoice = "high" | "balanced" | "small";

export interface ExportSettings {
  format: ExportFormat;
  resolution: ResolutionChoice;
  /** Frames per second, or 0 for "the same as the first video". */
  fps: number;
  quality: QualityChoice;
  /** "cpu" or the id of a working graphics-card encoder ("nvenc", "qsv", "amf"). */
  encoder: string;
}

export interface EncoderInfo {
  id: string;
  label: string;
}

export interface ExportProgress {
  percent: number;
  seconds: number;
}

export interface ExportFinished {
  ok: boolean;
  cancelled: boolean;
  error: string | null;
  path: string;
}

interface ExportClipRequest {
  path: string;
  track: number;
  start: number;
  inPoint: number;
  outPoint: number;
  speed: number;
  volume: number;
  denoise: number;
  lowCut: boolean;
  normalize: boolean;
  fadeIn: number;
  fadeOut: number;
  /** Where the picture sits in the frame (fractions) and how big it is (1 = fits the frame). */
  posX: number;
  posY: number;
  zoom: number;
  opacity: number;
  keyframes: ExportKeyframe[];
  /** How the picture looks beyond its place and size (see exportLook.ts). */
  look: object;
  /** A detached sound: draw no picture. */
  audioOnly: boolean;
  /** A video whose sound was detached: play no sound. */
  muteAudio: boolean;
  /** AI cut-out: the mask video laid over the picture (its first frame is the source at `from` seconds). */
  matte: { path: string; from: number } | null;
}

/** One keyframe: where the clip is (in output pixels), how big, turned, see-through, how loud, cropped. See overlay/motion.ts. */
interface ExportKeyframe {
  t: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  volume: number;
  crop: { left: number; top: number; right: number; bottom: number };
  /** Strength of the shadow and glow (videos). */
  shadowOpacity: number;
  glowOpacity: number;
  sharpen: number;
  brightness: number;
  contrast: number;
  saturation: number;
}

interface ExportOverlayRequest {
  kind: "text" | "image";
  track: number;
  start: number;
  duration: number;
  centerX: number;
  centerY: number;
  widthPx: number;
  heightPx: number;
  opacity: number;
  keyframes: ExportKeyframe[];
  animIn: string;
  animInDuration: number;
  animOut: string;
  animOutDuration: number;
  look: object;
  imagePath: string | null;
  /** Text is drawn here (same code as the preview) and sent as a PNG picture. */
  pngBase64: string | null;
}

interface ExportRequest {
  outputPath: string;
  format: ExportFormat;
  width: number;
  height: number;
  fps: number;
  crf: number;
  encoder: string;
  clips: ExportClipRequest[];
  overlays: ExportOverlayRequest[];
}

/** Lower number = better picture and bigger file. */
const CRF: Record<QualityChoice, number> = { high: 18, balanced: 23, small: 28 };
/** The short side of the output for the fixed choices; the other side follows the canvas's shape. */
const FIXED_SHORT_SIDES: Record<Exclude<ResolutionChoice, "match">, number> = { "1080": 1080, "720": 720, "480": 480 };

/** Throws a readable message if FFmpeg can't be found. Returns its version line. */
export function checkFfmpeg(): Promise<string> {
  return invoke<string>("ffmpeg_status");
}

let encodersPromise: Promise<EncoderInfo[]> | null = null;

/**
 * The graphics-card encoders that work on this PC. The first call asks Rust to test
 * each one (about a second); the answer is remembered. Never throws: no GPU = empty list.
 */
export function listGpuEncoders(): Promise<EncoderInfo[]> {
  encodersPromise ??= invoke<EncoderInfo[]>("detect_encoders").catch(() => []);
  return encodersPromise;
}

/** The output size: the canvas itself, or the canvas's shape at a standard height. */
export function resolveSize(choice: ResolutionChoice): { width: number; height: number } {
  if (choice === "match") return canvasSize();
  return frameSizeForShortSide(FIXED_SHORT_SIDES[choice]);
}

/** A clip's keyframes in output pixels. Moments closer than a thousandth of a second are merged away. */
function exportKeyframes(clip: Clip, width: number, height: number): ExportKeyframe[] {
  const result: ExportKeyframe[] = [];
  for (const k of clip.keyframes) {
    if (result.length && k.time - result[result.length - 1].t < 0.001) continue;
    result.push({ t: k.time, x: k.x * width, y: k.y * height, scale: k.scale, rotation: k.rotation, opacity: k.opacity, volume: k.volume, crop: { ...k.crop }, shadowOpacity: k.shadowOpacity, glowOpacity: k.glowOpacity, sharpen: k.sharpen, brightness: k.brightness, contrast: k.contrast, saturation: k.saturation });
  }
  return result;
}

/** Frame rate for 0 = "the same as the first video": that video's own rate (rounded), or 30 if it isn't known. */
function resolveFps(choice: number): number {
  if (choice > 0) return choice;
  const { clips, assets } = getState();
  const first = clips
    .filter((c) => c.kind === "video")
    .sort((a, b) => a.track - b.track || a.start - b.start)
    .map((c) => assets.find((a) => a.id === c.assetId))
    .find((a) => a && a.fps > 0);
  return first ? Math.min(120, Math.max(1, Math.round(first.fps))) : 30;
}

/** Text, pictures and shapes, ready to send: positions in output pixels, everything but plain pictures already drawn. */
async function buildOverlays(width: number, height: number): Promise<ExportOverlayRequest[]> {
  const { clips, assets } = getState();
  const result: ExportOverlayRequest[] = [];
  for (const clip of clips) {
    const overlay = clip.overlay;
    if (clip.kind === "video" || !overlay) continue;

    // Shadow / glow that change over time are drawn by the exporter frame by frame, so the picture is sent without
    // them; otherwise they are drawn into the picture here.
    const keys = exportKeyframes(clip, width, height);
    const fxOn = overlay.effects.shadow || overlay.effects.glow;
    const fxAnimated = fxOn && keys.some((k) => k.shadowOpacity !== keys[0].shadowOpacity || k.glowOpacity !== keys[0].glowOpacity);
    const drawnFx = fxAnimated ? { ...overlay.effects, shadow: false, glow: false } : overlay.effects;

    const common = {
      track: clip.track,
      start: clip.start,
      duration: clipDuration(clip),
      centerX: overlay.x * width,
      centerY: overlay.y * height,
      opacity: overlay.opacity,
      keyframes: keys,
      look: fxAnimated ? { ...overlayLook(overlay, false), effects: exportEffects(overlay.effects, height) } : overlayLook(overlay, false),
      animIn: overlay.animation.inKind,
      animInDuration: overlay.animation.inDuration,
      animOut: overlay.animation.outKind,
      animOutDuration: overlay.animation.outDuration,
    };

    const picture = (bitmap: { canvas: HTMLCanvasElement }): ExportOverlayRequest => ({
      ...common,
      kind: "text",
      widthPx: bitmap.canvas.width,
      heightPx: bitmap.canvas.height,
      imagePath: null,
      pngBase64: bitmap.canvas.toDataURL("image/png").split(",")[1],
    });

    if (clip.kind === "text" && overlay.text) {
      result.push(picture(renderTextBitmap(overlay.text, overlay.width, width, height, 1, drawnFx)));
    } else if (clip.kind === "shape" && overlay.shape) {
      // A shape is drawn like text (same code as the preview) and sent as a picture, with its fill opacity drawn in.
      result.push(picture(renderShapeBitmap(overlay.shape, overlay.width, overlay.aspect, width, height, 1, overlay.shape.fillOpacity, drawnFx)));
    } else {
      const asset = assets.find((a) => a.id === clip.assetId);
      if (!asset) continue;
      // With an AI cut-out the picture is the cut-out PNG (a transparent background) instead of the file.
      const cut = overlay.cutout;
      const sourceUrl = cut ? cut.url : asset.url;
      const sourcePath = cut ? cut.path : asset.path;
      // A picture with background removal is always drawn here (the keyed pixels), like one with effects.
      const hasEffects = (fxOn && !fxAnimated) || overlay.chroma.enabled;
      if (hasEffects) {
        // A picture with shadow / glow is drawn here (crop included) and sent as a picture, like text.
        const image = await loadImage(sourceUrl);
        const bitmap = renderImageBitmap(overlay.chroma.enabled ? keyedPicture(sourceUrl, image, overlay.chroma) : image, overlay.width, overlay.aspect, width, height, 1, overlay.crop, drawnFx);
        result.push({ ...picture(bitmap), look: fxAnimated ? { ...overlayLook(overlay, true), effects: exportEffects(overlay.effects, height) } : overlayLook(overlay, true) });
      } else {
        result.push({
          ...common,
          kind: "image",
          widthPx: Math.max(1, Math.round(overlay.width * width)),
          heightPx: Math.max(1, Math.round((overlay.width * width) / overlay.aspect)),
          imagePath: sourcePath,
          pngBase64: null,
        });
      }
    }
  }
  return result;
}

export async function buildRequest(settings: ExportSettings, outputPath: string): Promise<ExportRequest> {
  const { clips, assets } = getState();
  const { width, height } = resolveSize(settings.resolution);
  return {
    outputPath,
    format: settings.format,
    width,
    height,
    fps: resolveFps(settings.fps),
    crf: CRF[settings.quality],
    encoder: settings.encoder,
    overlays: await buildOverlays(width, height),
    clips: clips.flatMap((clip) => {
      const asset = assets.find((a) => a.id === clip.assetId);
      // Videos and detached sounds go to FFmpeg as clips; text and pictures are sent as overlays.
      if ((clip.kind !== "video" && clip.kind !== "audio") || !asset) return [];
      const cut = clip.kind === "video" ? activeCutout(clip) : null;
      return [
        {
          path: asset.path,
          track: clip.track,
          start: clip.start,
          inPoint: clip.inPoint,
          outPoint: clip.outPoint,
          speed: clip.speed,
          volume: clip.volume,
          denoise: clip.audio.denoise,
          lowCut: clip.audio.lowCut,
          normalize: clip.audio.normalize,
          fadeIn: clip.audio.fadeIn,
          fadeOut: clip.audio.fadeOut,
          posX: clip.transform?.x ?? 0.5,
          posY: clip.transform?.y ?? 0.5,
          zoom: clip.transform?.scale ?? 1,
          opacity: clip.transform?.opacity ?? 1,
          keyframes: exportKeyframes(clip, width, height),
          look: clip.kind === "video" ? videoLook(clip, asset, height) : {},
          audioOnly: clip.kind === "audio",
          muteAudio: clip.kind === "video" && clip.audioDetached,
          matte: cut ? { path: cut.path, from: cut.from } : null,
        },
      ];
    }),
  };
}

export interface ExportHandlers {
  onProgress: (progress: ExportProgress) => void;
  onFinished: (result: ExportFinished) => void;
}

/** Start exporting in the background. Results arrive through the handlers. */
export async function startExport(
  settings: ExportSettings,
  outputPath: string,
  handlers: ExportHandlers,
): Promise<void> {
  const unlisteners: UnlistenFn[] = [];
  const stopListening = () => unlisteners.splice(0).forEach((fn) => fn());

  unlisteners.push(await listen<ExportProgress>("export-progress", (e) => handlers.onProgress(e.payload)));
  unlisteners.push(
    await listen<ExportFinished>("export-finished", (e) => {
      stopListening();
      handlers.onFinished(e.payload);
    }),
  );

  try {
    await invoke("start_export", { request: await buildRequest(settings, outputPath) });
  } catch (error) {
    stopListening();
    throw error;
  }
}

export function cancelExport(): Promise<void> {
  return invoke("cancel_export");
}

export function revealInFolder(path: string): Promise<void> {
  return invoke("reveal_in_folder", { path });
}
