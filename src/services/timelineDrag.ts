import { getState } from "../state/store";
import { clipDuration, clipEnd, resolvePlacement } from "../state/timelineMath";
import type { Clip } from "../types";
import { TRACK_HEIGHT } from "../ui/timelineLayout";
import { clamp } from "../utils/dom";
import { addClipFromAsset, moveClipTo, selectClip, snapTargets, trimClipEdge } from "./editor";
import { seek } from "./playback";

/**
 * All mouse dragging around the timeline. It uses pointer events on purpose:
 * Tauri's own file-drop handling stops HTML5 drag and drop from working on Windows.
 *
 *  - drag a media card onto a track to add it where you drop it
 *  - drag a clip anywhere (any time, any track)
 *  - drag a clip's left or right edge to trim it
 *  - drag on the ruler (or the red playhead handle) to move the playhead
 *
 * Clips stick to neighbouring edges when close; hold Alt to turn that off.
 */

const DRAG_THRESHOLD = 5;
/** How close (in pixels) a clip edge must be to stick to another edge. */
const SNAP_PIXELS = 10;

interface Target {
  scroll: HTMLElement;
  content: HTMLElement;
  /** Holds one row per track. */
  tracks: HTMLElement;
}

let target: Target | null = null;
let preview: HTMLElement | null = null;

function timeAt(clientX: number): number {
  if (!target) return 0;
  return (clientX - target.content.getBoundingClientRect().left) / getState().zoom;
}

/** The track whose row is under `clientY` (rows are drawn with the top track first). */
function trackAt(clientY: number): number {
  if (!target) return 0;
  const { trackCount } = getState();
  const row = Math.floor((clientY - target.tracks.getBoundingClientRect().top) / TRACK_HEIGHT);
  return clamp(trackCount - 1 - row, 0, trackCount - 1);
}

function snapSeconds(altKey: boolean): number {
  return altKey ? 0 : SNAP_PIXELS / getState().zoom;
}

function isOverTimeline(x: number, y: number): boolean {
  if (!target) return false;
  const r = target.scroll.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** Show a ghost box where the clip would land. */
function showPreview(track: number, start: number, duration: number): void {
  if (!target) return;
  const { trackCount, zoom } = getState();
  if (!preview || preview.parentElement !== target.tracks) {
    preview?.remove();
    preview = document.createElement("div");
    preview.className = "drop-preview";
    target.tracks.appendChild(preview);
  }
  preview.style.left = `${start * zoom}px`;
  preview.style.width = `${Math.max(2, duration * zoom)}px`;
  preview.style.top = `${(trackCount - 1 - track) * TRACK_HEIGHT + 4}px`;
}

function hidePreview(): void {
  preview?.remove();
  preview = null;
}

/** Start dragging a media card. Call this from the card's pointerdown. */
export function beginAssetDrag(assetId: string, label: string, down: PointerEvent): void {
  if (down.button !== 0) return;
  const asset = getState().assets.find((a) => a.id === assetId);
  if (!asset) return;
  const startX = down.clientX;
  const startY = down.clientY;
  let ghost: HTMLElement | null = null;

  const landing = (e: PointerEvent) => {
    const track = trackAt(e.clientY);
    const snap = snapSeconds(e.altKey);
    const desired = timeAt(e.clientX);
    const start = resolvePlacement(getState().clips, track, desired, asset.duration, undefined, snap, snapTargets(snap));
    return { track, start, desired, snap };
  };

  const onMove = (e: PointerEvent) => {
    if (!ghost) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD) return;
      ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      ghost.textContent = label;
      document.body.appendChild(ghost);
      document.body.classList.add("is-dragging-media");
    }
    ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
    if (isOverTimeline(e.clientX, e.clientY)) {
      const spot = landing(e);
      showPreview(spot.track, spot.start, asset.duration);
    } else {
      hidePreview();
    }
  };

  const finish = (e: PointerEvent, commit: boolean) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    if (!ghost) return;
    const dropped = commit && isOverTimeline(e.clientX, e.clientY);
    const spot = landing(e);
    ghost.remove();
    hidePreview();
    document.body.classList.remove("is-dragging-media");
    if (dropped) addClipFromAsset(assetId, { track: spot.track, start: spot.desired, snap: spot.snap });
  };
  const onUp = (e: PointerEvent) => finish(e, true);
  const onCancel = (e: PointerEvent) => finish(e, false);

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
}

type Mode = "none" | "scrub" | "pending" | "move" | "trim-in" | "trim-out";

/** Wire up scrubbing, moving clips and edge trimming on the timeline. */
export function attachTimelineInteractions(scroll: HTMLElement, content: HTMLElement, tracks: HTMLElement): void {
  target = { scroll, content, tracks };

  let mode: Mode = "none";
  let clipId: string | null = null;
  let startX = 0;
  let startClip: Clip | null = null;

  // The tracks are rebuilt on every change, so always look the element up fresh.
  const clipElement = () => (clipId ? tracks.querySelector<HTMLElement>(`.clip[data-id="${clipId}"]`) : null);

  content.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const el = event.target as HTMLElement;
    const clipEl = el.closest<HTMLElement>(".clip");
    startX = event.clientX;
    content.setPointerCapture(event.pointerId);

    // Only the ruler and the red playhead handle move the playhead.
    if (el.closest(".ruler") || el.closest(".playhead-head")) {
      mode = "scrub";
      clipId = null;
      seek(timeAt(event.clientX));
      return;
    }

    // Empty space just clears the selection.
    if (!clipEl) {
      mode = "none";
      clipId = null;
      selectClip(null);
      return;
    }

    clipId = clipEl.dataset.id!;
    startClip = getState().clips.find((c) => c.id === clipId) ?? null;
    selectClip(clipId);
    if (el.classList.contains("clip-handle")) {
      mode = el.classList.contains("clip-handle-in") ? "trim-in" : "trim-out";
      return;
    }
    mode = "pending";
  });

  content.addEventListener("pointermove", (event) => {
    if (mode === "none") return;
    const dx = event.clientX - startX;

    if (mode === "scrub") {
      seek(timeAt(event.clientX));
      return;
    }
    if (mode === "pending" && Math.abs(dx) > DRAG_THRESHOLD) mode = "move";

    if (mode === "move" && clipId && startClip) {
      const grabbed = clipElement();
      if (grabbed) {
        // The clip can't be pulled left of the start of the timeline.
        const shownDx = Math.max(dx, -startClip.start * getState().zoom);
        grabbed.classList.add("is-dragging");
        grabbed.style.transform = `translateX(${shownDx}px)`;
      }
      const spot = dropSpot(event);
      showPreview(spot.track, spot.start, clipDuration(startClip));
      return;
    }

    if ((mode === "trim-in" || mode === "trim-out") && startClip && clipId) {
      let delta = (dx / getState().zoom) * startClip.speed;

      // Stick the trimmed edge to the red playhead when it comes close.
      const snap = snapSeconds(event.altKey);
      if (snap > 0) {
        const { playhead } = getState();
        const edgeTime =
          mode === "trim-in"
            ? startClip.start + delta / startClip.speed
            : startClip.start + (startClip.outPoint + delta - startClip.inPoint) / startClip.speed;
        const edgeAtStart = mode === "trim-in" ? startClip.start : clipEnd(startClip);
        if (Math.abs(edgeTime - playhead) < snap) delta = (playhead - edgeAtStart) * startClip.speed;
      }

      if (mode === "trim-in") trimClipEdge(clipId, "in", startClip.inPoint + delta);
      else trimClipEdge(clipId, "out", startClip.outPoint + delta);
    }
  });

  /** Where the dragged clip would land for the current pointer position. */
  const dropSpot = (event: PointerEvent) => {
    const clip = startClip!;
    const track = trackAt(event.clientY);
    const desired = clip.start + (event.clientX - startX) / getState().zoom;
    const snap = snapSeconds(event.altKey);
    const start = resolvePlacement(getState().clips, track, desired, clipDuration(clip), clip.id, snap, snapTargets(snap));
    return { track, start, desired, snap };
  };

  const finish = (event: PointerEvent, commit: boolean) => {
    if (mode === "move" && clipId && startClip) {
      const grabbed = clipElement();
      if (grabbed) {
        grabbed.classList.remove("is-dragging");
        grabbed.style.transform = "";
      }
      hidePreview();
      if (commit) {
        const spot = dropSpot(event);
        moveClipTo(clipId, spot.track, spot.desired, spot.snap);
      }
    }
    mode = "none";
    clipId = null;
    startClip = null;
  };
  content.addEventListener("pointerup", (event) => finish(event, true));
  content.addEventListener("pointercancel", (event) => finish(event, false));
}
