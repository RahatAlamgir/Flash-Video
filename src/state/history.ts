import type { CanvasSetting, Clip, MediaAsset } from "../types";
import { getState, setState, subscribe } from "./store";

/**
 * Undo and redo (up to 20 steps). A step is one thing the user did:
 *  - a drag, resize or slider movement is ONE step, however many tiny changes it makes
 *  - a menu click or a key press is one step
 *  - typing in a text box is merged into one step
 * What is remembered: the clips, the tracks, the canvas and the media library. Selection, the playhead
 * and zoom are not. Importing media is not a step of its own (undoing never un-imports a file).
 *
 * This works because the project state is never changed in place: every edit makes new objects, so
 * keeping an old state is just keeping a reference to it.
 */

export const MAX_UNDO_STEPS = 20;
/** Typing that stops for longer than this starts a new step. */
const TYPING_MERGE_MS = 1000;

interface Snapshot {
  clips: Clip[];
  trackCount: number;
  canvas: CanvasSetting | null;
  assets: MediaAsset[];
}

const undoStack: Snapshot[] = [];
let redoStack: Snapshot[] = [];

let lastSaved: Snapshot = capture();
/** The state from before the step that is in progress. */
let stepStart: Snapshot | null = null;
let restoring = false;
/** True while the mouse button is down (a drag is happening). */
let dragging = false;
let lastCommitTime = 0;
let lastCommitWasTyping = false;

function capture(): Snapshot {
  const { clips, trackCount, canvas, assets } = getState();
  return { clips, trackCount, canvas, assets };
}

/** Did anything the user would call a change happen between two snapshots? */
function sameContent(a: Snapshot, b: Snapshot): boolean {
  return JSON.stringify([a.clips, a.trackCount, a.canvas]) === JSON.stringify([b.clips, b.trackCount, b.canvas]);
}

/** Only new media was added (not worth a step of its own). */
function onlyMediaAdded(before: Snapshot, now: Snapshot): boolean {
  return sameContent(before, now) && before.assets.every((a) => now.assets.some((n) => n.id === a.id));
}

function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["range", "checkbox"].includes((el as HTMLInputElement).type)));
}

/** Close the step in progress: remember the state from before it. */
function commit(): void {
  if (!stepStart) return;
  const before = stepStart;
  stepStart = null;
  const now = capture();
  lastSaved = now;

  if (onlyMediaAdded(before, now) || (sameContent(before, now) && before.assets.length === now.assets.length)) return;

  const typing = isTyping();
  const keepTyping = typing && lastCommitWasTyping && Date.now() - lastCommitTime < TYPING_MERGE_MS && undoStack.length > 0;
  if (!keepTyping) {
    undoStack.push(before);
    if (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
  }
  redoStack = [];
  lastCommitTime = Date.now();
  lastCommitWasTyping = typing;
}

function onChange(): void {
  if (restoring) return;
  if (!stepStart) stepStart = lastSaved;
  // Outside a drag, the step ends when the current action has finished; inside one, when the mouse is released.
  if (!dragging) queueMicrotask(commit);
}

/** Put the media library back as it was, without removing anything imported since. */
function mergeAssets(current: MediaAsset[], snapshot: MediaAsset[]): MediaAsset[] {
  return [...current, ...snapshot.filter((a) => !current.some((c) => c.id === a.id))];
}

function restore(snapshot: Snapshot): void {
  restoring = true;
  const { selectedClipId } = getState();
  setState({
    clips: snapshot.clips,
    trackCount: snapshot.trackCount,
    canvas: snapshot.canvas,
    assets: mergeAssets(getState().assets, snapshot.assets),
    selectedClipId: snapshot.clips.some((c) => c.id === selectedClipId) ? selectedClipId : null,
  });
  restoring = false;
  stepStart = null;
  lastSaved = capture();
  lastCommitWasTyping = false;
}

/** Go back one step. Returns false if there is nothing to undo. */
export function undo(): boolean {
  if (dragging) return false;
  commit(); // finish anything still in progress
  const target = undoStack.pop();
  if (!target) return false;
  redoStack.push(capture());
  restore(target);
  return true;
}

/** Go forward again after an undo. Returns false if there is nothing to redo. */
export function redo(): boolean {
  if (dragging) return false;
  commit();
  const target = redoStack.pop();
  if (!target) return false;
  undoStack.push(capture());
  restore(target);
  return true;
}

export function undoSteps(): number {
  return undoStack.length;
}

export function redoSteps(): number {
  return redoStack.length;
}

/** Start remembering changes. Call once when the app starts. */
export function initHistory(): void {
  lastSaved = capture();
  subscribe(["clips", "trackCount", "canvas", "assets"], onChange);

  // A drag (mouse button held down) is one step: it ends a moment after the button is released,
  // once the release handlers have made their last change.
  window.addEventListener("pointerdown", () => (dragging = true), true);
  const endDrag = () => {
    if (!dragging) return;
    window.setTimeout(() => {
      dragging = false;
      commit();
    }, 0);
  };
  window.addEventListener("pointerup", endDrag, true);
  window.addEventListener("pointercancel", endDrag, true);
  window.addEventListener("blur", endDrag);
}
