import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { ensureFfmpeg } from "../components/ffmpegSetup";
import { MAX_OVERLAY_SECONDS } from "../overlay/defaults";
import { getState, setState } from "../state/store";
import { showToast } from "../ui/toast";
import type { MediaAsset } from "../types";
import { addAsset } from "./editor";
import { loadVisuals } from "./mediaVisuals";

/**
 * Importing files. Videos and sounds in any common format are read with FFprobe; the ones the preview player can't
 * play (MKV, AVI, HEVC, WMA...) get a smaller copy made in the background for the preview (the export always uses the
 * original file). Pictures are read directly.
 */

export const VIDEO_EXTENSIONS = ["mp4", "m4v", "mov", "mkv", "avi", "webm", "wmv", "flv", "mpg", "mpeg", "ts", "mts", "m2ts", "3gp", "ogv"];
export const AUDIO_EXTENSIONS = ["mp3", "wav", "m4a", "aac", "ogg", "oga", "opus", "flac", "wma"];
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "bmp", "gif"];
const SUPPORTED_EXTENSIONS = [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS, ...IMAGE_EXTENSIONS];

/** What the player can open without help, used only when FFprobe isn't available to ask. */
const PLAYABLE_VIDEO = ["mp4", "m4v", "mov", "webm"];
const PLAYABLE_AUDIO = ["mp3", "wav", "m4a", "aac", "ogg", "oga", "opus", "flac"];

interface MediaProbe {
  kind: "video" | "audio";
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  size: number;
  directPlay: boolean;
}

interface FileInfo {
  size: number;
  hasAudio: boolean;
}

/** Open the file picker and import whatever the user chooses. */
export async function pickAndImport(): Promise<void> {
  const selected = await open({
    multiple: true,
    filters: [
      { name: "Videos, sounds and pictures", extensions: SUPPORTED_EXTENSIONS },
      { name: "Videos", extensions: VIDEO_EXTENSIONS },
      { name: "Sounds", extensions: AUDIO_EXTENSIONS },
      { name: "Pictures", extensions: IMAGE_EXTENSIONS },
    ],
  });
  if (!selected) return;
  await importPaths(Array.isArray(selected) ? selected : [selected]);
}

/** Import files by path (from the picker or a drag and drop). */
export async function importPaths(paths: string[]): Promise<void> {
  const supported = paths.filter((p) => SUPPORTED_EXTENSIONS.includes(extensionOf(p)));
  const skipped = paths.length - supported.length;
  if (skipped > 0) showToast(`${skipped} file(s) skipped. Use videos, sounds (MP3, WAV...) or PNG/JPG/WEBP/BMP/GIF pictures.`, "error");

  for (const path of supported) {
    if (getState().assets.some((a) => a.path === path)) {
      showToast(`${fileNameOf(path)} is already imported.`);
      continue;
    }
    try {
      const asset = await buildAsset(path);
      addAsset(asset);
      loadVisuals(asset); // the film strip and waveform for the timeline are made in the background
      if (asset.preview === "making") void makePreview(asset);
    } catch (error) {
      showToast(`Could not import ${fileNameOf(path)}: ${errorMessage(error)}`, "error");
    }
  }
}

async function buildAsset(path: string): Promise<MediaAsset> {
  const extension = extensionOf(path);
  const name = fileNameOf(path);
  const base = { id: crypto.randomUUID(), name, path, fps: 0, preview: "ready" as const, previewProgress: 1 };

  if (IMAGE_EXTENSIONS.includes(extension)) {
    const url = convertFileSrc(path);
    const [meta, info] = await Promise.all([probeImage(url), invoke<FileInfo>("file_info", { path })]);
    return { ...base, kind: "image", hasAudio: false, url, duration: meta.duration, width: meta.width, height: meta.height, size: info.size };
  }

  const isSound = AUDIO_EXTENSIONS.includes(extension);
  let probe: MediaProbe;
  try {
    probe = await invoke<MediaProbe>("media_probe", { path });
  } catch (error) {
    // No FFprobe? Formats the player knows can still be read by the player itself.
    const playable = (isSound ? PLAYABLE_AUDIO : PLAYABLE_VIDEO).includes(extension);
    if (!playable) {
      void ensureFfmpeg(); // offers to download it
      throw new Error(`FFmpeg is needed to read ${extension.toUpperCase()} files (${errorMessage(error)})`);
    }
    probe = await probeInTheBrowser(path, isSound);
  }

  const direct = probe.directPlay;
  return {
    ...base,
    kind: probe.kind,
    hasAudio: probe.hasAudio,
    // Not playable as it is: no picture until the preview copy is ready.
    url: direct ? convertFileSrc(path) : "",
    duration: probe.duration,
    width: probe.width,
    height: probe.height,
    fps: probe.fps,
    size: probe.size,
    preview: direct ? "ready" : "making",
    previewProgress: direct ? 1 : 0,
  };
}

/** Change one asset (matched by path, so it works even if the list changed meanwhile). */
function updateAsset(path: string, patch: Partial<MediaAsset>): void {
  setState({ assets: getState().assets.map((a) => (a.path === path ? { ...a, ...patch } : a)) });
}

let listening = false;

/** Make the preview copy of an asset the player can't play, and switch the asset over to it when it is ready. */
async function makePreview(asset: MediaAsset): Promise<void> {
  if (!listening) {
    listening = true;
    await listen<{ path: string; progress: number }>("preview-progress", ({ payload }) => {
      updateAsset(payload.path, { previewProgress: payload.progress });
    }).catch(() => undefined);
  }
  try {
    const copy = await invoke<string>("make_preview", { path: asset.path, duration: asset.duration, soundOnly: asset.kind === "audio" });
    updateAsset(asset.path, { url: convertFileSrc(copy), preview: "ready", previewProgress: 1 });
  } catch (error) {
    updateAsset(asset.path, { preview: "failed" });
    showToast(`Could not make a preview of ${asset.name}: ${errorMessage(error)}`, "error");
  }
}

/** Read a picture's size. Pictures have no length of their own, so they get a very long one. */
function probeImage(url: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () =>
      resolve({ duration: MAX_OVERLAY_SECONDS, width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("the file could not be read as a picture"));
    image.src = url;
  });
}

/** Fallback without FFprobe: read length and size by loading the file's header in a hidden player. */
async function probeInTheBrowser(path: string, isSound: boolean): Promise<MediaProbe> {
  const url = convertFileSrc(path);
  const [meta, info] = await Promise.all([isSound ? probeSound(url) : probeVideo(url), invoke<FileInfo>("file_info", { path })]);
  return {
    kind: isSound ? "audio" : "video",
    duration: meta.duration,
    width: meta.width,
    height: meta.height,
    fps: 0,
    hasAudio: isSound || info.hasAudio,
    size: info.size,
    directPlay: true,
  };
}

function probeVideo(url: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.muted = true;

    const release = () => {
      probe.removeAttribute("src");
      probe.load();
    };
    probe.onloadedmetadata = () => {
      const result = { duration: probe.duration, width: probe.videoWidth, height: probe.videoHeight };
      release();
      if (!Number.isFinite(result.duration) || result.duration <= 0) reject(new Error("unknown length"));
      else resolve(result);
    };
    probe.onerror = () => {
      release();
      reject(new Error("the file could not be read as video"));
    };
    probe.src = url;
  });
}

function probeSound(url: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const probe = document.createElement("audio");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      const duration = probe.duration;
      probe.removeAttribute("src");
      probe.load();
      if (!Number.isFinite(duration) || duration <= 0) reject(new Error("unknown length"));
      else resolve({ duration, width: 0, height: 0 });
    };
    probe.onerror = () => reject(new Error("the file could not be read as sound"));
    probe.src = url;
  });
}

function extensionOf(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot < 0 ? "" : path.slice(dot + 1).toLowerCase();
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
