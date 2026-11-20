import { addTrack, removeTopTrack, selectClip, splitAtPlayhead } from "../services/editor";
import { alignClip, fillCanvas, fitToCanvas, isCanvasObject, resetPlacement } from "../services/arrange";
import { deleteClip, duplicateClip } from "../services/clipActions";
import { detachAudio, restoreAudio } from "../services/videoEditor";
import { getState } from "../state/store";
import { propertyMenuItems } from "./blocks";
import { clipEnd, MAX_TRACKS } from "../state/timelineMath";
import { showContextMenu, type MenuItem } from "../ui/contextMenu";

/** What each right-click menu offers. */

/** Right-click on a video, text or picture on the canvas. Selects it, then opens the menu. */
export function showCanvasObjectMenu(x: number, y: number, clipId: string): void {
  const clip = getState().clips.find((c) => c.id === clipId);
  if (!isCanvasObject(clip)) return;
  selectClip(clipId);

  const items: MenuItem[] = [
    {
      label: "Align",
      children: [
        { label: "Align left", onSelect: () => alignClip(clipId, "left") },
        { label: "Align center", onSelect: () => alignClip(clipId, "center") },
        { label: "Align right", onSelect: () => alignClip(clipId, "right") },
        { separator: true },
        { label: "Align top", onSelect: () => alignClip(clipId, "top") },
        { label: "Align middle", onSelect: () => alignClip(clipId, "middle") },
        { label: "Align bottom", onSelect: () => alignClip(clipId, "bottom") },
      ],
    },
    // (fit and fill set the object's fixed size, so they are off while it has keyframes)
    { label: "Fit to canvas", disabled: clip.keyframes.length > 0, onSelect: () => fitToCanvas(clipId) },
    // Text has no fixed shape to stretch over the canvas, so "fill" is for videos and pictures.
    { label: "Fill canvas", disabled: clip.kind === "text" || clip.keyframes.length > 0, onSelect: () => fillCanvas(clipId) },
    { label: clip.kind === "video" ? "Reset size and position" : "Reset position", onSelect: () => resetPlacement(clipId) },
    { separator: true },
    ...propertyMenuItems(clipId),
    { separator: true },
    { label: "Duplicate", onSelect: () => duplicateClip(clipId) },
    { separator: true },
    { label: "Delete", hint: "Del", danger: true, onSelect: () => deleteClip(clipId) },
  ];
  showContextMenu(x, y, items);
}

/** Right-click on a clip in the timeline. Selects it, then opens the menu. */
export function showTimelineClipMenu(x: number, y: number, clipId: string): void {
  const { clips, assets, playhead } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (!clip) return;
  selectClip(clipId);

  const items: MenuItem[] = [
    {
      label: "Split",
      hint: "S",
      disabled: !(playhead > clip.start && playhead < clipEnd(clip)),
      onSelect: splitAtPlayhead,
    },
  ];

  if (clip.kind === "video") {
    const hasSound = assets.find((a) => a.id === clip.assetId)?.hasAudio ?? false;
    if (clip.audioDetached) {
      items.push({ label: "Use the video's own sound again", onSelect: () => restoreAudio(clipId) });
    } else if (hasSound) {
      items.push({ label: "Split audio", onSelect: () => detachAudio(clipId) });
    }
  }

  items.push(
    { separator: true },
    ...propertyMenuItems(clipId),
    { separator: true },
    { label: "Duplicate", onSelect: () => duplicateClip(clipId) },
    { separator: true },
    { label: "Delete", hint: "Del", danger: true, onSelect: () => deleteClip(clipId) },
  );
  showContextMenu(x, y, items);
}

/** Right-click on empty space in the timeline. */
export function showTimelineEmptyMenu(x: number, y: number): void {
  const { trackCount, clips } = getState();
  showContextMenu(x, y, [
    { label: "Add track", disabled: trackCount >= MAX_TRACKS, onSelect: addTrack },
    {
      label: "Remove top track",
      disabled: trackCount <= 1 || clips.some((c) => c.track === trackCount - 1),
      onSelect: removeTopTrack,
    },
  ]);
}
