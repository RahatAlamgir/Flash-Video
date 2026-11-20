import { canvasSize } from "../overlay/frame";
import { renderTextBitmap } from "../overlay/textRenderer";
import { getState } from "../state/store";
import type { Clip } from "../types";
import { setKeyframe } from "./keyframes";
import { updateOverlay } from "./overlayEditor";
import { updateVideoTransform } from "./videoEditor";

/**
 * Lining up and sizing the objects on the canvas (the right-click menu): align to the canvas
 * edges or centre, fit inside the canvas, fill the canvas, reset. Works for videos, text and pictures.
 */

export type AlignTo = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** Pictures and shapes have a width and their own shape (aspect); text is sized by its font. */
const isPictureLike = (clip: Clip) => clip.kind === "image" || clip.kind === "shape";

/** How big the object is, as fractions of the canvas (1 = as wide / tall as the canvas). */
function objectSize(clip: Clip): { width: number; height: number } | null {
  const { width: W, height: H } = canvasSize();

  if (clip.kind === "video" && clip.transform) {
    const asset = getState().assets.find((a) => a.id === clip.assetId);
    if (!asset) return null;
    const fit = Math.min(W / asset.width, H / asset.height) * clip.transform.scale;
    return { width: (asset.width * fit) / W, height: (asset.height * fit) / H };
  }
  if (isPictureLike(clip) && clip.overlay) {
    return { width: clip.overlay.width, height: (clip.overlay.width * W) / clip.overlay.aspect / H };
  }
  if (clip.kind === "text" && clip.overlay?.text) {
    const bitmap = renderTextBitmap(clip.overlay.text, clip.overlay.width, W, H, 1);
    return { width: bitmap.width / W, height: bitmap.height / H };
  }
  return null;
}

/** Centre of the object (fractions of the canvas). */
function position(clip: Clip): { x: number; y: number } | null {
  if (clip.kind === "video" && clip.transform) return { x: clip.transform.x, y: clip.transform.y };
  if (clip.overlay) return { x: clip.overlay.x, y: clip.overlay.y };
  return null;
}

function setPosition(clip: Clip, x: number, y: number): void {
  // With keyframes the object is placed for the moment the playhead is at.
  if (clip.keyframes.length) setKeyframe(clip.id, getState().playhead - clip.start, { x, y });
  else if (clip.kind === "video") updateVideoTransform(clip.id, { x, y });
  else updateOverlay(clip.id, { x, y });
}

function find(clipId: string): Clip | undefined {
  return getState().clips.find((c) => c.id === clipId);
}

/** Can this clip be moved and sized on the canvas? (Detached sounds can't.) */
export function isCanvasObject(clip: Clip | undefined): clip is Clip {
  return !!clip && (clip.kind === "video" || clip.kind === "text" || clip.kind === "image" || clip.kind === "shape");
}

/** Move the object so its edge (or centre) meets the canvas edge (or centre). */
export function alignClip(clipId: string, to: AlignTo): void {
  const clip = find(clipId);
  const size = clip && objectSize(clip);
  const at = clip && position(clip);
  if (!clip || !size || !at) return;

  let { x, y } = at;
  if (to === "left") x = size.width / 2;
  else if (to === "right") x = 1 - size.width / 2;
  else if (to === "center") x = 0.5;
  else if (to === "top") y = size.height / 2;
  else if (to === "bottom") y = 1 - size.height / 2;
  else y = 0.5;
  setPosition(clip, x, y);
}

/** Centre the object and make it as big as it can be while staying fully inside the canvas. */
export function fitToCanvas(clipId: string): void {
  const clip = find(clipId);
  if (!clip) return;
  const { width: W, height: H } = canvasSize();

  if (clip.kind === "video") {
    updateVideoTransform(clipId, { x: 0.5, y: 0.5, scale: 1 }); // a video's normal size already fits
  } else if (isPictureLike(clip) && clip.overlay) {
    // the width at which the picture touches the canvas on its longer side
    updateOverlay(clipId, { x: 0.5, y: 0.5, width: Math.min(1, (clip.overlay.aspect * H) / W) });
  } else if (clip.kind === "text" && clip.overlay?.text) {
    const size = objectSize(clip);
    if (!size) return;
    const factor = Math.min(1 / size.width, 1 / size.height);
    updateOverlay(clipId, {
      x: 0.5,
      y: 0.5,
      width: clip.overlay.width * factor,
      text: { fontSize: clip.overlay.text.fontSize * factor },
    });
  }
}

/** Centre the object and make it cover the whole canvas (parts that stick out are cropped). */
export function fillCanvas(clipId: string): void {
  const clip = find(clipId);
  if (!clip) return;
  const { width: W, height: H } = canvasSize();

  if (clip.kind === "video") {
    const asset = getState().assets.find((a) => a.id === clip.assetId);
    if (!asset) return;
    const across = W / asset.width;
    const down = H / asset.height;
    updateVideoTransform(clipId, { x: 0.5, y: 0.5, scale: Math.max(across, down) / Math.min(across, down) });
  } else if (isPictureLike(clip) && clip.overlay) {
    updateOverlay(clipId, { x: 0.5, y: 0.5, width: Math.max(1, (clip.overlay.aspect * H) / W) });
  }
}

/** Put the object back in the middle (and, for a video, back to its normal size). */
export function resetPlacement(clipId: string): void {
  const clip = find(clipId);
  if (!clip) return;
  if (clip.keyframes.length) setKeyframe(clipId, getState().playhead - clip.start, { x: 0.5, y: 0.5, scale: 1 });
  else if (clip.kind === "video") updateVideoTransform(clipId, { x: 0.5, y: 0.5, scale: 1 });
  else updateOverlay(clipId, { x: 0.5, y: 0.5 });
}
