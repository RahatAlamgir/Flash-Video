import { DEFAULT_ENHANCE } from "../overlay/defaults";
import { clearKeyframes } from "../services/keyframes";
import { updateOverlay, type OverlayPatch } from "../services/overlayEditor";
import { updateVideoTransform, type TransformPatch } from "../services/videoEditor";
import { getState } from "../state/store";
import type { Clip } from "../types";
import type { MenuItem } from "../ui/contextMenu";

/**
 * The optional blocks of the Properties panel (Keyframes, Appearance, Remove background, Crop, Enhance, Shadow and
 * glow, Transitions). None is shown until the user adds it from the right-click menu of the clip (on the canvas or in
 * the timeline), so the panel stays short.
 * A block that is already in use (a crop is set, a keyframe exists...) is always shown, and a block stays once shown.
 */

export type BlockId = "keyframes" | "appearance" | "background" | "crop" | "enhance" | "effects" | "transitions";

/** In the order they appear in the panel. */
const ORDER: BlockId[] = ["keyframes", "appearance", "background", "crop", "enhance", "effects", "transitions"];

const label = (clip: Clip, id: BlockId): string =>
  ({
    keyframes: "Keyframes",
    appearance: "Appearance",
    background: "Remove background",
    crop: "Crop",
    enhance: "Enhance",
    effects: "Shadow and glow",
    transitions: clip.kind === "video" ? "Transitions" : "Animation",
  })[id];

/** Which blocks make sense for this kind of clip. */
export function blocksFor(clip: Clip): BlockId[] {
  if (clip.kind === "audio") return ["keyframes"];
  const picture = clip.kind === "image" || clip.kind === "video";
  return ORDER.filter((id) => (id === "background" || id === "crop" ? picture : id === "enhance" ? clip.kind === "video" : true));
}

/** The settings that hold a clip's look (a video's picture settings, or an overlay). */
function look(clip: Clip) {
  return clip.kind === "video" ? clip.transform : clip.overlay;
}

/** Has the user already changed something in this block? */
function inUse(clip: Clip, id: BlockId): boolean {
  const l = look(clip);
  if (id === "keyframes") return clip.keyframes.length > 0;
  if (!l) return false;
  switch (id) {
    case "appearance":
      return l.opacity !== 1 || l.rotation !== 0;
    case "background":
      return l.chroma.enabled || !!l.cutout;
    case "crop":
      return l.crop.left > 0 || l.crop.top > 0 || l.crop.right > 0 || l.crop.bottom > 0;
    case "enhance": {
      const e = clip.transform?.enhance;
      return !!e && (e.denoise > 0 || e.sharpen > 0 || e.brightness !== 0 || e.contrast !== 1 || e.saturation !== 1 || e.smoothSlow);
    }
    case "effects":
      return l.effects.shadow || l.effects.glow;
    case "transitions":
      return l.animation.inKind !== "none" || l.animation.outKind !== "none";
  }
}

/** The blocks the user added, per clip (kept while the app is open). */
const added = new Map<string, Set<BlockId>>();
const listeners: (() => void)[] = [];

/** Be told when a block is added or removed. */
export function onBlocksChanged(listener: () => void): void {
  listeners.push(listener);
}
const changed = () => listeners.forEach((l) => l());

/** The blocks to show for this clip right now: the ones added, plus any that are in use (which then stay). */
export function shownBlocks(clip: Clip): BlockId[] {
  const set = added.get(clip.id) ?? new Set<BlockId>();
  for (const id of blocksFor(clip)) if (inUse(clip, id)) set.add(id);
  added.set(clip.id, set);
  return blocksFor(clip).filter((id) => set.has(id));
}

/** Are there blocks this clip could still add? */
export const hasHiddenBlocks = (clip: Clip): boolean => shownBlocks(clip).length < blocksFor(clip).length;

/** Mark a block's HTML with its name (so the right-click knows which one it is on) and keep it open. */
export function wrapBlock(clip: Clip, id: BlockId, html: string): string {
  if (!shownBlocks(clip).includes(id)) return "";
  return html.replace(/<section([^>]*)>/, `<section$1 data-block="${id}" data-collapse="open">`);
}

function addBlock(clip: Clip, id: BlockId): void {
  const set = added.get(clip.id) ?? new Set<BlockId>();
  set.add(id);
  added.set(clip.id, set);
  changed();
}

/** Put a block's settings back to normal and hide it. */
function removeBlock(clip: Clip, id: BlockId): void {
  const patch = (p: TransformPatch & OverlayPatch) => (clip.kind === "video" ? updateVideoTransform(clip.id, p) : updateOverlay(clip.id, p));
  switch (id) {
    case "keyframes":
      clearKeyframes(clip.id);
      break;
    case "appearance":
      patch({ opacity: 1, rotation: 0 });
      break;
    case "background":
      patch({ chroma: { enabled: false }, cutout: null });
      break;
    case "crop":
      patch({ crop: { left: 0, top: 0, right: 0, bottom: 0 } });
      break;
    case "enhance":
      patch({ enhance: { ...DEFAULT_ENHANCE } });
      break;
    case "effects":
      patch({ effects: { shadow: false, glow: false } });
      break;
    case "transitions":
      patch({ animation: { inKind: "none", outKind: "none" } });
      break;
  }
  added.get(clip.id)?.delete(id);
  changed();
}

/**
 * Menu entries for the right-click menus of the canvas and the timeline: add a property the clip does not show yet,
 * or remove one it shows (which also puts its settings back to normal).
 */
export function propertyMenuItems(clipId: string): MenuItem[] {
  const clip = getState().clips.find((c) => c.id === clipId);
  if (!clip) return [];
  const shown = shownBlocks(clip);
  const hidden = blocksFor(clip).filter((id) => !shown.includes(id));
  return [
    {
      label: "Add property",
      disabled: hidden.length === 0,
      children: hidden.map((id) => ({ label: label(clip, id), onSelect: () => addBlock(clip, id) })),
    },
    {
      label: "Remove property",
      disabled: shown.length === 0,
      children: shown.map((id) => ({ label: label(clip, id), danger: true, onSelect: () => removeBlock(clip, id) })),
    },
  ];
}
