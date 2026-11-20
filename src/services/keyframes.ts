import { motionAt } from "../overlay/motion";
import { cleanCrop } from "../overlay/sanitize";
import { getState, setState } from "../state/store";
import { clipDuration } from "../state/timelineMath";
import type { Clip, Crop, Keyframe } from "../types";
import { clamp } from "../utils/dom";

/**
 * Keyframes: making things change over time. One keyframe holds everything about a clip at one moment: where it is,
 * how big, turned, see-through, how loud and how it is cropped. Add one, move the playhead, change anything (drag the
 * object, turn it, move a slider) and a keyframe is made there; played, everything glides from one to the next.
 * Once a clip has keyframes, every such change at the playhead sets a keyframe at the playhead.
 */

/** Two keyframes closer than this (seconds) are the same one. */
const SAME_MOMENT = 0.03;
export const MIN_KEY_SCALE = 0.05;
export const MAX_KEY_SCALE = 20;

/** The settings a keyframe can change (anything left out stays as it is at that moment). */
export interface KeyPatch {
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  volume?: number;
  crop?: Partial<Crop>;
  shadowOpacity?: number;
  glowOpacity?: number;
  sharpen?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
}

/** Can this clip have keyframes? Everything but a picture-less nothing: sounds only change volume, the rest everything. */
export const canHaveKeyframes = (clip: Clip | undefined): clip is Clip => !!clip;

/** The playhead as seconds after the clip's start, or null when the playhead is outside the clip. */
export function localTimeOf(clip: Clip, playhead = getState().playhead): number | null {
  const local = playhead - clip.start;
  return local >= 0 && local <= clipDuration(clip) ? local : null;
}

/** The index of the keyframe at this moment, or -1. */
export function keyframeIndexAt(clip: Clip, localTime: number): number {
  return clip.keyframes.findIndex((k) => Math.abs(k.time - localTime) < SAME_MOMENT);
}

/** Set (or create) the keyframe at `localTime`. Anything not in `patch` stays as the clip is at that moment. */
export function setKeyframe(clipId: string, localTime: number, patch: KeyPatch = {}): void {
  const { clips } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (!canHaveKeyframes(clip)) return;

  const time = clamp(localTime, 0, clipDuration(clip));
  const index = keyframeIndexAt(clip, time);
  const current: Keyframe = index >= 0 ? clip.keyframes[index] : { time, ...motionAt(clip, time) };

  const key: Keyframe = {
    time: current.time,
    x: clamp(patch.x ?? current.x, 0, 1),
    y: clamp(patch.y ?? current.y, 0, 1),
    scale: clamp(patch.scale ?? current.scale, MIN_KEY_SCALE, MAX_KEY_SCALE),
    rotation: clamp(Math.round((patch.rotation ?? current.rotation) * 100) / 100, -1440, 1440),
    opacity: clamp(patch.opacity ?? current.opacity, 0, 1),
    volume: clamp(patch.volume ?? current.volume, 0, 1),
    crop: cleanCrop({ ...current.crop, ...patch.crop }, patch.crop ? (Object.keys(patch.crop)[0] as keyof Crop) : undefined),
    shadowOpacity: clamp(patch.shadowOpacity ?? current.shadowOpacity, 0, 1),
    glowOpacity: clamp(patch.glowOpacity ?? current.glowOpacity, 0, 1),
    sharpen: clamp(patch.sharpen ?? current.sharpen, 0, 1),
    brightness: clamp(patch.brightness ?? current.brightness, -1, 1),
    contrast: clamp(patch.contrast ?? current.contrast, 0, 2),
    saturation: clamp(patch.saturation ?? current.saturation, 0, 3),
  };
  const keyframes =
    index >= 0
      ? clip.keyframes.map((k, i) => (i === index ? key : k))
      : [...clip.keyframes, key].sort((a, b) => a.time - b.time);
  setState({ clips: clips.map((c) => (c.id === clipId ? { ...c, keyframes } : c)) });
}

export function removeKeyframe(clipId: string, index: number): void {
  const { clips } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (!clip || index < 0 || index >= clip.keyframes.length) return;
  setState({ clips: clips.map((c) => (c.id === clipId ? { ...c, keyframes: c.keyframes.filter((_, i) => i !== index) } : c)) });
}

/** Remove every keyframe of a clip (it keeps its fixed settings). */
export function clearKeyframes(clipId: string): void {
  const { clips } = getState();
  setState({ clips: clips.map((c) => (c.id === clipId ? { ...c, keyframes: [] } : c)) });
}

/** Add a keyframe at the playhead for the selected clip, or remove the one that is there. */
export function toggleKeyframeAtPlayhead(clipId = getState().selectedClipId): void {
  const clip = getState().clips.find((c) => c.id === clipId);
  if (!clip || !canHaveKeyframes(clip)) return;
  const local = localTimeOf(clip);
  if (local === null) return;
  const index = keyframeIndexAt(clip, local);
  if (index >= 0) removeKeyframe(clip.id, index);
  else setKeyframe(clip.id, local);
}

/**
 * A change to something a keyframe holds (opacity, turn, crop, volume...). If the clip has keyframes, it is made as a
 * keyframe at the playhead and this returns true (nothing more to do); if not, returns false and the caller changes
 * the fixed setting. Off the clip with keyframes, nothing happens (and it still returns true).
 */
export function changeAtPlayhead(clipId: string, patch: KeyPatch): boolean {
  const clip = getState().clips.find((c) => c.id === clipId);
  if (!clip || clip.keyframes.length === 0) return false;
  const local = localTimeOf(clip);
  if (local !== null) setKeyframe(clipId, local, patch);
  return true;
}
