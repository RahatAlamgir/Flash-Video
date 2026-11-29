import { getState, setState } from "../state/store";
import { clipDuration, isRangeFree, MAX_TRACKS, resolvePlacement } from "../state/timelineMath";
import { changedEdge, cleanChroma, cleanCrop, cleanEffects, cleanEnhance, cleanRotation } from "../overlay/sanitize";
import type { AnimationSettings, ChromaKey, Clip, Cutout, Crop, EffectsStyle, EnhanceSettings, VideoTransform } from "../types";
import { clamp } from "../utils/dom";

/** Changes that belong to video clips: their size/position in the frame, and detaching their sound. */

export const MIN_VIDEO_SCALE = 0.05;
export const MAX_VIDEO_SCALE = 10;

/** What can be changed on a video's picture. Groups (crop, animation, effects, enhance) take just the parts to change. */
export interface TransformPatch {
  x?: number;
  y?: number;
  scale?: number;
  opacity?: number;
  rotation?: number;
  crop?: Partial<Crop>;
  animation?: Partial<AnimationSettings>;
  effects?: Partial<EffectsStyle>;
  enhance?: Partial<EnhanceSettings>;
  chroma?: Partial<ChromaKey>;
  /** The AI cut-out (null removes it). */
  cutout?: Cutout | null;
}

/** Move, resize, turn, crop or restyle a video's picture. Values are kept in range. */
export function updateVideoTransform(clipId: string, patch: TransformPatch): void {
  const { clips } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (clip?.kind !== "video" || !clip.transform) return;
  const old = clip.transform;
  const duration = clipDuration(clip);

  // (Always fresh copies: old states are kept for undo, so nothing in them may be changed in place.)
  const next: VideoTransform = {
    x: clamp(patch.x ?? old.x, 0, 1),
    y: clamp(patch.y ?? old.y, 0, 1),
    scale: clamp(patch.scale ?? old.scale, MIN_VIDEO_SCALE, MAX_VIDEO_SCALE),
    opacity: clamp(patch.opacity ?? old.opacity, 0, 1),
    rotation: cleanRotation(patch.rotation ?? old.rotation),
    crop: cleanCrop({ ...old.crop, ...patch.crop }, changedEdge(patch.crop)),
    animation: { ...old.animation, ...patch.animation },
    effects: cleanEffects({ ...old.effects, ...patch.effects }),
    enhance: cleanEnhance({ ...old.enhance, ...patch.enhance }),
    chroma: cleanChroma({ ...old.chroma, ...patch.chroma }),
    cutout: patch.cutout === undefined ? old.cutout : patch.cutout,
  };
  next.animation.inDuration = clamp(next.animation.inDuration, 0, duration);
  next.animation.outDuration = clamp(next.animation.outDuration, 0, duration);
  setState({ clips: clips.map((c) => (c.id === clipId ? { ...c, transform: next } : c)) });
}

/**
 * Where the detached sound goes: the nearest free track below the video, then above it,
 * and a new track if every track is busy there.
 */
function chooseSoundSpot(video: Clip): { track: number; start: number } {
  const { clips, trackCount } = getState();
  const duration = clipDuration(video);
  const below = Array.from({ length: video.track }, (_, i) => video.track - 1 - i);
  const above = Array.from({ length: trackCount - video.track - 1 }, (_, i) => video.track + 1 + i);

  for (const track of [...below, ...above]) {
    if (isRangeFree(clips, track, video.start, duration)) return { track, start: video.start };
  }
  if (trackCount < MAX_TRACKS) {
    setState({ trackCount: trackCount + 1 });
    return { track: trackCount, start: video.start };
  }
  // No room anywhere: put it on the nearest free spot of the video's own track.
  return { track: video.track, start: resolvePlacement(clips, video.track, video.start, duration, video.id) };
}

/**
 * Pull the sound out of a video clip into its own audio clip. The sound starts out exactly
 * in sync (same moment, same trim, same speed); after that it can be moved, trimmed, faded or deleted
 * separately. The video itself becomes silent.
 */
export function detachAudio(clipId: string): void {
  const { clips, assets } = getState();
  const video = clips.find((c) => c.id === clipId);
  const asset = video && assets.find((a) => a.id === video.assetId);
  if (video?.kind !== "video" || video.audioDetached || !asset?.hasAudio) return;

  const spot = chooseSoundSpot(video);
  const sound: Clip = {
    id: crypto.randomUUID(),
    kind: "audio",
    assetId: video.assetId,
    overlay: null,
    transform: null,
    audioDetached: false,
    keyframes: [],
    track: spot.track,
    start: spot.start,
    inPoint: video.inPoint,
    outPoint: video.outPoint,
    speed: video.speed,
    volume: video.volume,
    audio: { ...video.audio },
  };
  setState({
    clips: [...getState().clips.map((c) => (c.id === clipId ? { ...c, audioDetached: true } : c)), sound],
    selectedClipId: sound.id,
    selectedAssetId: null,
  });
}

/** Let a video play its own sound again (the audio clip made earlier stays until you delete it). */
export function restoreAudio(clipId: string): void {
  const { clips } = getState();
  if (!clips.some((c) => c.id === clipId && c.kind === "video")) return;
  setState({ clips: clips.map((c) => (c.id === clipId ? { ...c, audioDetached: false } : c)) });
}
