import type { Clip, Keyframe } from "../types";

/**
 * Where an object is at a moment, when it has keyframes.
 *
 * IMPORTANT: the export uses the same formula (src-tauri/src/commands/export/keyframes.rs).
 * If you change it here, change it there too, or the exported video won't match the preview.
 *
 * Between two keyframes the object eases out of the first and into the second ("smoothstep"),
 * so it starts and stops gently. Before the first keyframe and after the last it stays put.
 */

export interface Motion {
  x: number;
  y: number;
  /** Size multiplier (1 = the object's own size). */
  scale: number;
}

/** Gentle start and stop: 0 -> 1 with zero speed at both ends. */
export const smooth = (p: number): number => p * p * (3 - 2 * p);

const pick = (k: Keyframe): Motion => ({ x: k.x, y: k.y, scale: k.scale });

/** Where a clip's object is `localTime` seconds after the clip's start. */
export function motionAt(clip: Clip, localTime: number): Motion {
  const keys = clip.keyframes;
  if (keys.length === 0) {
    const place = clip.kind === "video" ? clip.transform : clip.overlay;
    return { x: place?.x ?? 0.5, y: place?.y ?? 0.5, scale: 1 };
  }
  if (localTime <= keys[0].time) return pick(keys[0]);
  const last = keys[keys.length - 1];
  if (localTime >= last.time) return pick(last);

  let i = 0;
  while (keys[i + 1].time <= localTime) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const p = smooth((localTime - a.time) / (b.time - a.time));
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, scale: a.scale + (b.scale - a.scale) * p };
}
