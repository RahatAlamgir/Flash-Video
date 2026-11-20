import { getState, setState } from "../state/store";
import {
  clipDuration,
  clipEnd,
  clipsOnTrack,
  MAX_SPEED,
  MAX_TRACKS,
  MIN_CLIP_SOURCE,
  MIN_SPEED,
  neighborLimits,
  resolvePlacement,
} from "../state/timelineMath";
import { MAX_OVERLAY_SECONDS, newTransform } from "../overlay/defaults";
import { DEFAULT_AUDIO } from "../state/audio";
import { motionAt } from "../overlay/motion";
import type { AudioSettings, Clip, MediaAsset } from "../types";
import { clamp } from "../utils/dom";
import { addImageClip } from "./overlayEditor";

/** All edits to the video clips and the timeline go through here so the rules live in one place. */

export function addAsset(asset: MediaAsset): void {
  setState({ assets: [...getState().assets, asset], selectedAssetId: asset.id, selectedClipId: null });
}

export function removeAsset(assetId: string): void {
  const { assets, clips, selectedAssetId, selectedClipId } = getState();
  // (the film strip and waveform are kept: undoing the removal brings the file back with them)
  const remainingClips = clips.filter((c) => c.assetId !== assetId);
  const selectedStillExists = remainingClips.some((c) => c.id === selectedClipId);
  setState({
    assets: assets.filter((a) => a.id !== assetId),
    clips: remainingClips,
    selectedAssetId: selectedAssetId === assetId ? null : selectedAssetId,
    selectedClipId: selectedStillExists ? selectedClipId : null,
  });
}

/** Extra points clips stick to besides other clips: the playhead. */
export function snapTargets(snap: number): number[] {
  return snap > 0 ? [getState().playhead] : [];
}

export interface Placement {
  track: number;
  start: number;
  /** Seconds within which the clip sticks to neighbouring edges (0 = no sticking). */
  snap?: number;
}

/** Put an asset on the timeline. Without a placement it goes at the end of the bottom track. */
export function addClipFromAsset(assetId: string, placement?: Placement): void {
  const { assets, clips, trackCount } = getState();
  const asset = assets.find((a) => a.id === assetId);
  if (!asset) return;
  // Pictures become overlay clips with their own sizing, not video clips.
  if (asset.kind === "image") {
    addImageClip(asset, placement);
    return;
  }

  const track = placement ? clamp(placement.track, 0, trackCount - 1) : 0;
  const desiredStart = placement
    ? placement.start
    : clipsOnTrack(clips, 0).reduce((end, c) => Math.max(end, clipEnd(c)), 0);
  const snap = placement?.snap ?? 0;
  const start = resolvePlacement(clips, track, desiredStart, asset.duration, undefined, snap, snapTargets(snap));

  // A sound file becomes a sound clip (green): no picture, so no position or look.
  const isSound = asset.kind === "audio";
  const clip: Clip = {
    id: crypto.randomUUID(),
    kind: isSound ? "audio" : "video",
    assetId,
    overlay: null,
    transform: isSound ? null : newTransform(),
    audioDetached: false,
    keyframes: [],
    track,
    start,
    inPoint: 0,
    outPoint: asset.duration,
    speed: 1,
    volume: 1,
    audio: { ...DEFAULT_AUDIO },
  };
  setState({ clips: [...clips, clip], selectedClipId: clip.id, selectedAssetId: null });
}

/** Move a clip to another time and/or track. */
export function moveClipTo(clipId: string, track: number, start: number, snap = 0): void {
  const { clips, trackCount } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (!clip) return;
  const newTrack = clamp(track, 0, trackCount - 1);
  const newStart = resolvePlacement(clips, newTrack, start, clipDuration(clip), clipId, snap, snapTargets(snap));
  if (newTrack === clip.track && Math.abs(newStart - clip.start) < 1e-6) return;
  setState({ clips: clips.map((c) => (c.id === clipId ? { ...c, track: newTrack, start: newStart } : c)) });
}

export function selectClip(clipId: string | null): void {
  setState({ selectedClipId: clipId, selectedAssetId: null });
}

export function selectAsset(assetId: string | null): void {
  setState({ selectedAssetId: assetId, selectedClipId: null });
}

/** Cut a clip in two at the playhead. Both halves stay exactly where they were. */
export function splitAtPlayhead(): void {
  const { clips, playhead, selectedClipId } = getState();
  const isUnderPlayhead = (c: Clip) => playhead > c.start && playhead < clipEnd(c);

  // Prefer the selected clip; otherwise the topmost clip under the playhead.
  const hit =
    clips.find((c) => c.id === selectedClipId && isUnderPlayhead(c)) ??
    clips.filter(isUnderPlayhead).sort((a, b) => b.track - a.track)[0];
  if (!hit) return;

  const sourceTime = hit.inPoint + (playhead - hit.start) * hit.speed;
  if (sourceTime - hit.inPoint < MIN_CLIP_SOURCE || hit.outPoint - sourceTime < MIN_CLIP_SOURCE) return;

  // Keyframes: each half keeps its own, and both get a keyframe at the cut so the movement carries on unbroken.
  const cut = playhead - hit.start;
  const here = { time: cut, ...motionAt(hit, cut) };
  const keysBefore = hit.keyframes.length ? [...hit.keyframes.filter((k) => k.time < cut), here] : [];
  const keysAfter = hit.keyframes.length
    ? [{ ...here, time: 0 }, ...hit.keyframes.filter((k) => k.time > cut).map((k) => ({ ...k, time: k.time - cut }))]
    : [];

  // The fade-in (and entrance animation) stays with the first half, the fade-out (and exit animation) with the second.
  const first: Clip = {
    ...hit,
    outPoint: sourceTime,
    keyframes: keysBefore,
    audio: { ...hit.audio, fadeOut: 0 },
    overlay: hit.overlay && { ...hit.overlay, animation: { ...hit.overlay.animation, outKind: "none" } },
  };
  const second: Clip = {
    ...hit,
    id: crypto.randomUUID(),
    start: playhead,
    inPoint: sourceTime,
    keyframes: keysAfter,
    audio: { ...hit.audio, fadeIn: 0 },
    overlay: hit.overlay && { ...hit.overlay, animation: { ...hit.overlay.animation, inKind: "none" } },
  };
  const next = clips.flatMap((c) => (c.id === hit.id ? [first, second] : [c]));
  setState({ clips: next, selectedClipId: second.id, selectedAssetId: null });
}

/** Remove the selected clip. The space it leaves stays empty. */
export function deleteSelectedClip(): void {
  const { clips, selectedClipId } = getState();
  if (!selectedClipId) return;
  setState({ clips: clips.filter((c) => c.id !== selectedClipId), selectedClipId: null });
}

/**
 * Trim one edge of a clip to a point in the source file. The other edge stays
 * put on the timeline, and the clip can't grow into a neighbour.
 */
export function trimClipEdge(clipId: string, edge: "in" | "out", sourceTime: number): void {
  const { clips, assets } = getState();
  const clip = clips.find((c) => c.id === clipId);
  const asset = clip && assets.find((a) => a.id === clip.assetId);
  // Text has no file; its "source" is just as long as the longest allowed overlay.
  if (!clip || (!asset && clip.kind !== "text" && clip.kind !== "shape")) return;
  const hasRealLength = clip.kind === "video" || clip.kind === "audio";
  const sourceLength = asset && hasRealLength ? asset.duration : MAX_OVERLAY_SECONDS;
  const limits = neighborLimits(clips, clip);

  let { inPoint, outPoint, start } = clip;
  if (edge === "in") {
    inPoint = clamp(sourceTime, 0, outPoint - MIN_CLIP_SOURCE);
    start = clip.start + (inPoint - clip.inPoint) / clip.speed;
    if (start < limits.minStart) {
      start = limits.minStart;
      inPoint = clip.inPoint + (start - clip.start) * clip.speed;
    }
  } else {
    outPoint = clamp(sourceTime, inPoint + MIN_CLIP_SOURCE, sourceLength);
    if (start + (outPoint - inPoint) / clip.speed > limits.maxEnd) {
      outPoint = inPoint + (limits.maxEnd - start) * clip.speed;
    }
  }
  // Trimming the front moves the clip's start, but the picture keeps its moments: keyframe times follow.
  const shift = start - clip.start;
  const moved = <T extends { time: number }>(keys: T[]) => (shift === 0 ? keys : keys.map((k) => ({ ...k, time: k.time - shift })));
  const next = {
    ...clip,
    inPoint,
    outPoint,
    start,
    keyframes: moved(clip.keyframes),
  };
  setState({ clips: clips.map((c) => (c.id === clipId ? next : c)) });
}

/** Change speed or volume, keeping the clip from running into a neighbour. */
export function updateClip(clipId: string, patch: Partial<Pick<Clip, "speed" | "volume">>): void {
  const { clips } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (!clip) return;

  let speed = clamp(patch.speed ?? clip.speed, MIN_SPEED, MAX_SPEED);
  const volume = clamp(patch.volume ?? clip.volume, 0, 1);

  const room = neighborLimits(clips, clip).maxEnd - clip.start;
  if (Number.isFinite(room)) speed = Math.max(speed, (clip.outPoint - clip.inPoint) / room);
  if (speed > MAX_SPEED) return;

  setState({ clips: clips.map((c) => (c.id === clipId ? { ...c, speed, volume } : c)) });
}

/** Change a clip's sound settings. Fades are kept inside the clip and can't overlap. */
export function updateClipAudio(clipId: string, patch: Partial<AudioSettings>): void {
  const { clips } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (!clip) return;

  const duration = clipDuration(clip);
  const next: AudioSettings = { ...clip.audio, ...patch };
  next.denoise = clamp(Math.round(next.denoise), 0, 3) as AudioSettings["denoise"];
  next.fadeIn = clamp(next.fadeIn, 0, duration);
  next.fadeOut = clamp(next.fadeOut, 0, duration);
  if (next.fadeIn + next.fadeOut > duration) {
    if (patch.fadeIn !== undefined) next.fadeOut = duration - next.fadeIn;
    else next.fadeIn = duration - next.fadeOut;
  }
  setState({ clips: clips.map((c) => (c.id === clipId ? { ...c, audio: next } : c)) });
}

export function addTrack(): void {
  const { trackCount } = getState();
  if (trackCount < MAX_TRACKS) setState({ trackCount: trackCount + 1 });
}

/** Remove the top track, but only if nothing is on it. */
export function removeTopTrack(): void {
  const { trackCount, clips } = getState();
  if (trackCount <= 1 || clips.some((c) => c.track === trackCount - 1)) return;
  setState({ trackCount: trackCount - 1 });
}
