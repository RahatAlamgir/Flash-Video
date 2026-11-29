import { DEFAULT_OVERLAY_SECONDS, newImageOverlay, newShapeOverlay, newTextOverlay } from "../overlay/defaults";
import { getState, setState } from "../state/store";
import { DEFAULT_AUDIO } from "../state/audio";
import { clipDuration, isRangeFree, MAX_TRACKS, resolvePlacement } from "../state/timelineMath";
import { changedEdge, cleanChroma, cleanCrop, cleanEffects, cleanRotation } from "../overlay/sanitize";
import type { AnimationSettings, ChromaKey, Clip, Cutout, Crop, MediaAsset, EffectsStyle, OverlayProps, ShapeStyle, TextStyle } from "../types";
import { clamp } from "../utils/dom";

/** Adding and changing text and picture clips (overlays). */

export interface OverlayPlacement {
  track: number;
  start: number;
  /** Seconds within which the clip sticks to neighbouring edges (0 = no sticking). */
  snap?: number;
}

/**
 * Where a new overlay should go when the user didn't choose: at the playhead, on the
 * highest track that is free there. If every track is busy, a new track is added.
 */
function chooseSpot(start: number, duration: number): { track: number; start: number } {
  const { clips, trackCount } = getState();
  for (let track = trackCount - 1; track >= 0; track--) {
    if (isRangeFree(clips, track, start, duration)) return { track, start };
  }
  if (trackCount < MAX_TRACKS) {
    setState({ trackCount: trackCount + 1 });
    return { track: trackCount, start };
  }
  const top = trackCount - 1;
  return { track: top, start: resolvePlacement(clips, top, start, duration) };
}

function newOverlayClip(kind: "text" | "image" | "shape", assetId: string, overlay: OverlayProps, track: number, start: number): Clip {
  return {
    id: crypto.randomUUID(),
    kind,
    assetId,
    overlay,
    transform: null,
    audioDetached: false,
    keyframes: [],
    track,
    start,
    inPoint: 0,
    outPoint: DEFAULT_OVERLAY_SECONDS,
    speed: 1,
    volume: 1,
    audio: { ...DEFAULT_AUDIO },
  };
}

function addClip(clip: Clip): void {
  setState({ clips: [...getState().clips, clip], selectedClipId: clip.id, selectedAssetId: null });
}

/** A new piece of text, in the middle of the frame, at the playhead. */
export function addTextClip(): void {
  const spot = chooseSpot(getState().playhead, DEFAULT_OVERLAY_SECONDS);
  addClip(newOverlayClip("text", "", newTextOverlay(), spot.track, spot.start));
}

/** A new shape, in the middle of the frame, at the playhead. */
export function addShapeClip(): void {
  const spot = chooseSpot(getState().playhead, DEFAULT_OVERLAY_SECONDS);
  addClip(newOverlayClip("shape", "", newShapeOverlay(), spot.track, spot.start));
}

/** Put a picture from the media library on the timeline. */
export function addImageClip(asset: MediaAsset, placement?: OverlayPlacement): void {
  const overlay = newImageOverlay(asset);
  if (placement) {
    const { clips, trackCount } = getState();
    const track = clamp(placement.track, 0, trackCount - 1);
    const snap = placement.snap ?? 0;
    const start = resolvePlacement(
      clips,
      track,
      placement.start,
      DEFAULT_OVERLAY_SECONDS,
      undefined,
      snap,
      snap > 0 ? [getState().playhead] : [],
    );
    addClip(newOverlayClip("image", asset.id, overlay, track, start));
    return;
  }
  const spot = chooseSpot(getState().playhead, DEFAULT_OVERLAY_SECONDS);
  addClip(newOverlayClip("image", asset.id, overlay, spot.track, spot.start));
}

export interface OverlayPatch {
  x?: number;
  y?: number;
  width?: number;
  /** The picture's own shape (width divided by height). Pictures only. */
  aspect?: number;
  opacity?: number;
  /** Degrees clockwise. */
  rotation?: number;
  /** Pictures only. */
  crop?: Partial<Crop>;
  text?: Partial<TextStyle>;
  shape?: Partial<ShapeStyle>;
  effects?: Partial<EffectsStyle>;
  chroma?: Partial<ChromaKey>;
  /** The AI cut-out (null removes it). Pictures only. */
  cutout?: Cutout | null;
  animation?: Partial<AnimationSettings>;
}

/** Change a text or picture clip's position, size, look, text or animation. Values are kept in range. */
export function updateOverlay(clipId: string, patch: OverlayPatch): void {
  const { clips } = getState();
  const clip = clips.find((c) => c.id === clipId);
  if (!clip?.overlay) return;
  const old = clip.overlay;
  const duration = clipDuration(clip);

  const next: OverlayProps = {
    ...old,
    x: clamp(patch.x ?? old.x, 0, 1),
    y: clamp(patch.y ?? old.y, 0, 1),
    width: clamp(patch.width ?? old.width, 0.02, 8),
    aspect: old.text ? 0 : clamp(patch.aspect ?? old.aspect, 0.05, 20),
    opacity: clamp(patch.opacity ?? old.opacity, 0, 1),
    rotation: cleanRotation(patch.rotation ?? old.rotation),
    crop: cleanCrop({ ...old.crop, ...patch.crop }, changedEdge(patch.crop)),
    animation: { ...old.animation, ...patch.animation },
    // Always a fresh copy: old states are kept for undo, so nothing in them may be changed in place.
    text: old.text ? { ...old.text, ...patch.text } : null,
    shape: old.shape ? { ...old.shape, ...patch.shape } : null,
    effects: cleanEffects({ ...old.effects, ...patch.effects }),
    chroma: cleanChroma({ ...old.chroma, ...patch.chroma }),
    cutout: patch.cutout === undefined ? old.cutout : patch.cutout,
  };
  next.animation.inDuration = clamp(next.animation.inDuration, 0, duration);
  next.animation.outDuration = clamp(next.animation.outDuration, 0, duration);
  if (next.text) next.text.fontSize = clamp(next.text.fontSize, 0.01, 0.5);
  if (next.shape) {
    next.shape.borderWidth = clamp(next.shape.borderWidth, 0.001, 0.2);
    next.shape.borderOpacity = clamp(next.shape.borderOpacity, 0, 1);
    next.shape.fillOpacity = clamp(next.shape.fillOpacity, 0, 1);
  }

  setState({ clips: clips.map((c) => (c.id === clipId ? { ...c, overlay: next } : c)) });
}
