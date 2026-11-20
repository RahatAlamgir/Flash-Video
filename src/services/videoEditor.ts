import { getState, setState } from "../state/store";
import { clipDuration, isRangeFree, MAX_TRACKS, resolvePlacement } from "../state/timelineMath";
import type { Clip, VideoTransform } from "../types";
import { clamp } from "../utils/dom";

/** Changes that belong to video clips: their size/position in the frame, and detaching their sound. */

export const MIN_VIDEO_SCALE = 0.05;
export const MAX_VIDEO_SCALE = 10;

/** Move or resize a video's picture in the frame. Values are kept in range. */
export function updateVideoTransform(clipId: string, patch: Partial<VideoTransform>): void {
  const { clips } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (clip?.kind !== "video" || !clip.transform) return;

  const next: VideoTransform = {
    x: clamp(patch.x ?? clip.transform.x, 0, 1),
    y: clamp(patch.y ?? clip.transform.y, 0, 1),
    scale: clamp(patch.scale ?? clip.transform.scale, MIN_VIDEO_SCALE, MAX_VIDEO_SCALE),
    opacity: clamp(patch.opacity ?? clip.transform.opacity ?? 1, 0, 1),
  };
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
