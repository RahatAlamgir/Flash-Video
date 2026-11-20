import { motionAt, type Motion } from "../overlay/motion";
import { getState, setState } from "../state/store";
import { clipDuration } from "../state/timelineMath";
import type { Clip, Keyframe } from "../types";
import { clamp } from "../utils/dom";

/**
 * Keyframes: making an object move over time. Put it somewhere at one moment (a keyframe), move the
 * playhead, put it somewhere else (another keyframe), and it glides between the two when played.
 * Once a clip has keyframes, dragging it in the preview sets a keyframe at the playhead.
 */

/** Two keyframes closer than this (seconds) are the same one. */
const SAME_MOMENT = 0.03;
export const MIN_KEY_SCALE = 0.05;
export const MAX_KEY_SCALE = 20;

/** Can this clip move around? (Detached sounds can't.) */
export const canHaveKeyframes = (clip: Clip | undefined): clip is Clip =>
  !!clip && (clip.kind === "video" || clip.kind === "text" || clip.kind === "image" || clip.kind === "shape");

/** The playhead as seconds after the clip's start, or null when the playhead is outside the clip. */
export function localTimeOf(clip: Clip, playhead = getState().playhead): number | null {
  const local = playhead - clip.start;
  return local >= 0 && local <= clipDuration(clip) ? local : null;
}

/** The index of the keyframe at this moment, or -1. */
export function keyframeIndexAt(clip: Clip, localTime: number): number {
  return clip.keyframes.findIndex((k) => Math.abs(k.time - localTime) < SAME_MOMENT);
}

/** Set (or create) the keyframe at `localTime`. Anything not in `patch` stays as the object is at that moment. */
export function setKeyframe(clipId: string, localTime: number, patch: Partial<Motion> = {}): void {
  const { clips } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (!canHaveKeyframes(clip)) return;

  const time = clamp(localTime, 0, clipDuration(clip));
  const index = keyframeIndexAt(clip, time);
  const current = index >= 0 ? clip.keyframes[index] : { time, ...motionAt(clip, time) };
  const key: Keyframe = {
    time: current.time,
    x: clamp(patch.x ?? current.x, 0, 1),
    y: clamp(patch.y ?? current.y, 0, 1),
    scale: clamp(patch.scale ?? current.scale, MIN_KEY_SCALE, MAX_KEY_SCALE),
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
