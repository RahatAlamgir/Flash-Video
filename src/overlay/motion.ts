import type { Clip, Crop, Keyframe } from "../types";

/**
 * What a clip looks like at a moment: where it is, how big, turned, see-through, how loud, and how it is cropped.
 * One keyframe holds all of these, so one set of keyframes animates everything.
 *
 * IMPORTANT: the export uses the same formula (src-tauri/src/commands/export/keyframes.rs and picture.rs).
 * If you change it here, change it there too, or the exported video won't match the preview.
 *
 * Between two keyframes every value eases out of the first and into the second ("smoothstep"),
 * so it starts and stops gently. Before the first keyframe and after the last it stays put.
 * A clip without keyframes just has its fixed settings.
 */

export interface Motion {
  /** Centre of the object as a fraction of the frame. */
  x: number;
  y: number;
  /** Size multiplier (1 = the object's own size). */
  scale: number;
  /** Degrees clockwise. */
  rotation: number;
  /** 0 to 1 */
  opacity: number;
  /** 0 to 1 (videos and sounds) */
  volume: number;
  crop: Crop;
  /** Strength of the shadow and glow, 0 to 1 (used by videos). */
  shadowOpacity: number;
  glowOpacity: number;
  /** Picture clean-up (videos): sharpness 0..1, brightness -1..1, contrast 0..2 (1 = unchanged), colour 0..3 (1 = unchanged). */
  sharpen: number;
  brightness: number;
  contrast: number;
  saturation: number;
}

/** Gentle start and stop: 0 -> 1 with zero speed at both ends. */
export const smooth = (p: number): number => p * p * (3 - 2 * p);

const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };

const pick = (k: Keyframe): Motion => ({
  x: k.x,
  y: k.y,
  scale: k.scale,
  rotation: k.rotation,
  opacity: k.opacity,
  volume: k.volume,
  crop: { ...k.crop },
  shadowOpacity: k.shadowOpacity,
  glowOpacity: k.glowOpacity,
  sharpen: k.sharpen,
  brightness: k.brightness,
  contrast: k.contrast,
  saturation: k.saturation,
});

const mix = (a: number, b: number, p: number) => a + (b - a) * p;

/** The clip's fixed settings (what it looks like with no keyframes). */
export function baseMotion(clip: Clip): Motion {
  const look = clip.kind === "video" ? clip.transform : clip.overlay;
  const enhance = clip.kind === "video" ? clip.transform?.enhance : undefined;
  return {
    x: look?.x ?? 0.5,
    y: look?.y ?? 0.5,
    scale: 1,
    rotation: look?.rotation ?? 0,
    opacity: look?.opacity ?? 1,
    volume: clip.volume,
    crop: look?.crop ? { ...look.crop } : { ...NO_CROP },
    shadowOpacity: look?.effects?.shadowOpacity ?? 1,
    glowOpacity: look?.effects?.glowOpacity ?? 1,
    sharpen: enhance?.sharpen ?? 0,
    brightness: enhance?.brightness ?? 0,
    contrast: enhance?.contrast ?? 1,
    saturation: enhance?.saturation ?? 1,
  };
}

/** The clip `localTime` seconds after its start. */
export function motionAt(clip: Clip, localTime: number): Motion {
  const keys = clip.keyframes;
  if (keys.length === 0) return baseMotion(clip);
  if (localTime <= keys[0].time) return pick(keys[0]);
  const last = keys[keys.length - 1];
  if (localTime >= last.time) return pick(last);

  let i = 0;
  while (keys[i + 1].time <= localTime) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const p = smooth((localTime - a.time) / (b.time - a.time));
  return {
    x: mix(a.x, b.x, p),
    y: mix(a.y, b.y, p),
    scale: mix(a.scale, b.scale, p),
    rotation: mix(a.rotation, b.rotation, p),
    opacity: mix(a.opacity, b.opacity, p),
    volume: mix(a.volume, b.volume, p),
    crop: {
      left: mix(a.crop.left, b.crop.left, p),
      top: mix(a.crop.top, b.crop.top, p),
      right: mix(a.crop.right, b.crop.right, p),
      bottom: mix(a.crop.bottom, b.crop.bottom, p),
    },
    shadowOpacity: mix(a.shadowOpacity, b.shadowOpacity, p),
    glowOpacity: mix(a.glowOpacity, b.glowOpacity, p),
    sharpen: mix(a.sharpen, b.sharpen, p),
    brightness: mix(a.brightness, b.brightness, p),
    contrast: mix(a.contrast, b.contrast, p),
    saturation: mix(a.saturation, b.saturation, p),
  };
}
