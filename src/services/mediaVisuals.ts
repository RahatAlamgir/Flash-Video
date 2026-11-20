import { invoke } from "@tauri-apps/api/core";
import type { MediaAsset } from "../types";

/**
 * The pictures drawn on timeline clips, made in the background after a file is imported:
 *  - a filmstrip (small frames from a video), shown on video clips
 *  - a waveform (how loud the sound is), shown on detached-sound clips
 * Until they are ready the clips are just a flat colour; nothing waits for them.
 */

export interface Filmstrip {
  /** All the frames side by side. */
  image: HTMLImageElement;
  count: number;
  /** Seconds of video between one frame and the next: frame k shows time k * step. */
  step: number;
  frameWidth: number;
  frameHeight: number;
}

export interface Waveform {
  /** Loudness readings, 0 (silent) to 255. */
  peaks: Uint8Array;
  perSecond: number;
}

const filmstrips = new Map<string, Filmstrip>();
const waveforms = new Map<string, Waveform>();
/** Goes up each time something new is ready, so drawings made from older data can be told apart. */
const versions = new Map<string, number>();
const listeners = new Set<() => void>();

export const getFilmstrip = (assetId: string): Filmstrip | undefined => filmstrips.get(assetId);
export const getWaveform = (assetId: string): Waveform | undefined => waveforms.get(assetId);
export const visualsVersion = (assetId: string): number => versions.get(assetId) ?? 0;

/** Run `callback` whenever a filmstrip or waveform becomes ready. Returns an unsubscribe function. */
export function onVisualsChanged(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function bump(assetId: string): void {
  versions.set(assetId, visualsVersion(assetId) + 1);
  listeners.forEach((callback) => callback());
}

export function registerFilmstrip(assetId: string, strip: Filmstrip): void {
  filmstrips.set(assetId, strip);
  bump(assetId);
}

export function registerWaveform(assetId: string, wave: Waveform): void {
  waveforms.set(assetId, wave);
  bump(assetId);
}

export function forgetVisuals(assetId: string): void {
  filmstrips.delete(assetId);
  waveforms.delete(assetId);
}

function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Start making a video's filmstrip and waveform. Failures are ignored: the clip just stays plain. */
export function loadVisuals(asset: MediaAsset): void {
  if (asset.kind === "image") return;

  // (sound files only have the waveform)
  if (asset.kind === "video") void (async () => {
    try {
      const result = await invoke<{ jpegBase64: string; count: number; step: number }>("video_filmstrip", {
        path: asset.path,
        duration: asset.duration,
        width: asset.width,
        height: asset.height,
      });
      const image = new Image();
      image.src = `data:image/jpeg;base64,${result.jpegBase64}`;
      await image.decode();
      registerFilmstrip(asset.id, {
        image,
        count: result.count,
        step: result.step,
        frameWidth: image.naturalWidth / result.count,
        frameHeight: image.naturalHeight,
      });
    } catch {
      // no filmstrip: the clip keeps its plain colour
    }
  })();

  if (!asset.hasAudio) return;
  void (async () => {
    try {
      const result = await invoke<{ peaksBase64: string; perSecond: number }>("audio_waveform", { path: asset.path });
      registerWaveform(asset.id, { peaks: base64ToBytes(result.peaksBase64), perSecond: result.perSecond });
    } catch {
      // no waveform
    }
  })();
}
