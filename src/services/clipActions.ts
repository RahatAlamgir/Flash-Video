import { getState, setState } from "../state/store";
import { clipDuration, isRangeFree, MAX_TRACKS } from "../state/timelineMath";
import type { Clip } from "../types";
import { clamp } from "../utils/dom";

/** Actions on a single clip that the right-click menus offer. */

/** Remove a clip. The space it leaves stays empty. */
export function deleteClip(clipId: string): void {
  const { clips, selectedClipId } = getState();
  if (!clips.some((c) => c.id === clipId)) return;
  setState({
    clips: clips.filter((c) => c.id !== clipId),
    selectedClipId: selectedClipId === clipId ? null : selectedClipId,
  });
}

/**
 * Copy a clip onto a free track at the same moment (the nearest free track above, then below,
 * or a new one). Text and pictures are nudged a little so the copy can be seen next to the original.
 */
export function duplicateClip(clipId: string): void {
  const { clips, trackCount } = getState();
  const original = clips.find((c) => c.id === clipId);
  if (!original) return;

  const duration = clipDuration(original);
  const above = Array.from({ length: trackCount - original.track - 1 }, (_, i) => original.track + 1 + i);
  const below = Array.from({ length: original.track }, (_, i) => original.track - 1 - i);

  let track = [...above, ...below].find((t) => isRangeFree(clips, t, original.start, duration));
  let newTrackCount = trackCount;
  if (track === undefined) {
    if (trackCount >= MAX_TRACKS) return; // no room anywhere
    track = trackCount;
    newTrackCount = trackCount + 1;
  }

  const nudge = original.overlay ? 0.03 : 0;
  const copy: Clip = {
    ...original,
    id: crypto.randomUUID(),
    track,
    audio: { ...original.audio },
    transform: original.transform && {
      ...original.transform,
      crop: { ...original.transform.crop },
      animation: { ...original.transform.animation },
      effects: { ...original.transform.effects },
      enhance: { ...original.transform.enhance },
      chroma: { ...original.transform.chroma },
      cutout: original.transform.cutout && { ...original.transform.cutout },
    },
    keyframes: original.keyframes.map((k) => ({ ...k, crop: { ...k.crop } })),
    overlay: original.overlay && {
      ...original.overlay,
      x: clamp(original.overlay.x + nudge, 0, 1),
      y: clamp(original.overlay.y + nudge, 0, 1),
      animation: { ...original.overlay.animation },
      text: original.overlay.text && { ...original.overlay.text },
      shape: original.overlay.shape && { ...original.overlay.shape },
      effects: { ...original.overlay.effects },
      chroma: { ...original.overlay.chroma },
      cutout: original.overlay.cutout && { ...original.overlay.cutout },
      crop: { ...original.overlay.crop },
    },
  };
  setState({ trackCount: newTrackCount, clips: [...clips, copy], selectedClipId: copy.id, selectedAssetId: null });
}
