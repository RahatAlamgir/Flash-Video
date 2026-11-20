import { motionAt } from "../overlay/motion";
import { getState } from "../state/store";
import { clamp } from "../utils/dom";
import { setKeyframe } from "./keyframes";
import { updateOverlay } from "./overlayEditor";
import { updateVideoTransform } from "./videoEditor";

/**
 * Moving and resizing text, pictures and videos with the mouse in the preview.
 * Pointer events on the window (not on the element) so a drag keeps working
 * even while the element is redrawn under the mouse.
 *
 *  - drag the body to move; it clicks onto the frame's centre lines and borders (hold Alt to turn that off)
 *  - drag a corner to make it bigger or smaller (text size and picture size keep their shape)
 *  - drag a side to stretch it (text: changes where the lines wrap)
 * Everything resizes around the centre of the overlay, so it stays where it is.
 */

export type HandleId = "move" | "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

/** How close (in pixels) to the centre of the frame the overlay must be to click onto it. */
const SNAP_PIXELS = 8;
const CORNERS: HandleId[] = ["nw", "ne", "se", "sw"];

/**
 * After a drag the browser sends a "click" to whatever is under the mouse, which in the preview
 * would play or pause the video. Throw that one click away.
 */
function swallowNextClick(): void {
  const stop = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  // If no click comes (the mouse was released over another element), don't keep waiting.
  window.setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
}

/** Half the width and height (in frame pixels) of a video, picture or text, so its edges can be snapped. */
function halfSize(clipId: string, frame: HTMLElement, frameW: number, frameH: number, motionScale: number) {
  const { clips, assets } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (clip?.kind === "video" && clip.transform) {
    const asset = assets.find((a) => a.id === clip.assetId);
    if (!asset) return { width: 0, height: 0 };
    const fit = Math.min(frameW / asset.width, frameH / asset.height) * clip.transform.scale;
    return { width: (asset.width * fit * motionScale) / 2, height: (asset.height * fit * motionScale) / 2 };
  }
  const element = frame.querySelector<HTMLElement>(`.overlay-item[data-id="${clipId}"]`);
  return { width: ((element?.offsetWidth ?? 0) * motionScale) / 2, height: ((element?.offsetHeight ?? 0) * motionScale) / 2 };
}

/**
 * Click an object onto the frame along one direction: its centre onto the middle, or its start / end edge
 * onto the frame's edge. `line` is where the guide goes (0, 0.5 or 1 of the frame). Nothing if none is close.
 */
export function snapAxis(center: number, half: number, length: number): { center: number; line: number } | null {
  const options = [
    { center: length / 2, line: 0.5 },
    { center: half, line: 0 },
    { center: length - half, line: 1 },
  ];
  let best: { center: number; line: number } | null = null;
  let bestDistance = SNAP_PIXELS;
  for (const option of options) {
    const distance = Math.abs(center - option.center);
    if (distance < bestDistance) [best, bestDistance] = [option, distance];
  }
  return best;
}

/** `onGuides` is told where to draw the vertical / horizontal guide lines (as a fraction of the frame, or null for none). */
export function beginOverlayDrag(
  clipId: string,
  handle: HandleId,
  down: PointerEvent,
  frame: HTMLElement,
  onGuides: (vertical: number | null, horizontal: number | null) => void,
): void {
  if (down.button !== 0) return;
  const clip = getState().clips.find((c) => c.id === clipId);
  // Text and pictures have an `overlay`; a video has a `transform` (position and size of its picture).
  const overlay = clip?.overlay ?? null;
  const transform = clip?.kind === "video" ? clip.transform : null;
  if (!overlay && !transform) return;
  down.preventDefault();

  // With keyframes, dragging sets the keyframe at the playhead instead of changing the object's fixed place.
  const keyed = clip!.keyframes.length > 0;
  const localTime = getState().playhead - clip!.start;
  const motion = motionAt(clip!, localTime);
  const start = overlay
    ? { x: motion.x, y: motion.y, width: overlay.width, aspect: overlay.aspect, fontSize: overlay.text?.fontSize ?? 0 }
    : { x: motion.x, y: motion.y, width: 0, aspect: 0, fontSize: 0 };
  const startScale = transform?.scale ?? 1;
  const isText = overlay?.text != null;
  const rect = frame.getBoundingClientRect();
  const frameW = rect.width;
  const frameH = rect.height;
  const centerX = rect.left + start.x * frameW;
  const centerY = rect.top + start.y * frameH;
  const startDistance = Math.hypot(down.clientX - centerX, down.clientY - centerY) || 1;

  let moved = false;
  const onMove = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 3) moved = true;
    if (handle === "move") {
      let x = start.x + (e.clientX - down.clientX) / frameW;
      let y = start.y + (e.clientY - down.clientY) / frameH;
      let lineX: number | null = null;
      let lineY: number | null = null;
      if (!e.altKey) {
        const half = halfSize(clipId, frame, frameW, frameH, motion.scale);
        const sx = snapAxis(x * frameW, half.width, frameW);
        const sy = snapAxis(y * frameH, half.height, frameH);
        if (sx) [x, lineX] = [sx.center / frameW, sx.line];
        if (sy) [y, lineY] = [sy.center / frameH, sy.line];
      }
      onGuides(lineX, lineY);
      if (keyed) setKeyframe(clipId, localTime, { x, y });
      else if (transform) updateVideoTransform(clipId, { x, y });
      else updateOverlay(clipId, { x, y });
    } else if (CORNERS.includes(handle)) {
      const factor = clamp(Math.hypot(e.clientX - centerX, e.clientY - centerY) / startDistance, 0.05, 20);
      if (keyed) setKeyframe(clipId, localTime, { scale: motion.scale * factor });
      else if (transform) updateVideoTransform(clipId, { scale: startScale * factor });
      else if (isText) updateOverlay(clipId, { width: start.width * factor, text: { fontSize: start.fontSize * factor } });
      else updateOverlay(clipId, { width: start.width * factor }); // the picture keeps its shape
    } else if (transform || keyed) {
      // a video, or anything with keyframes, only scales from its corners (keeping its shape); the sides do nothing
    } else if (handle === "e" || handle === "w") {
      updateOverlay(clipId, { width: clamp((2 * Math.abs(e.clientX - rect.left - start.x * frameW)) / frameW, 0.03, 2) });
    } else if (!isText) {
      // Stretching the height changes the picture's shape: its width stays, its height follows the mouse.
      const heightPx = Math.max(4, 2 * Math.abs(e.clientY - rect.top - start.y * frameH));
      updateOverlay(clipId, { aspect: (start.width * frameW) / heightPx });
    }
  };

  const finish = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    onGuides(null, null);
    if (moved) swallowNextClick();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
}
