import type { AnimationSettings, MediaAsset, OverlayProps, ShapeStyle, TextStyle, VideoTransform } from "../types";

/** Pictures can be stretched on the timeline up to this many seconds. */
export const MAX_OVERLAY_SECONDS = 3600;
/** How long a new text or picture lasts on the timeline. */
export const DEFAULT_OVERLAY_SECONDS = 5;

/** A video starts centred and fitted to the frame. */
export const DEFAULT_TRANSFORM: VideoTransform = { x: 0.5, y: 0.5, scale: 1, opacity: 1 };

export const DEFAULT_ANIMATION: AnimationSettings = {
  inKind: "none",
  inDuration: 0.5,
  outKind: "none",
  outDuration: 0.5,
};

export const DEFAULT_TEXT_STYLE: TextStyle = {
  text: "Your text",
  fontFamily: "Segoe UI",
  fontSize: 0.09,
  color: "#ffffff",
  bold: true,
  italic: false,
  align: "center",
  outline: true,
  background: false,
  backgroundColor: "#000000",
};

export function newTextOverlay(): OverlayProps {
  return {
    x: 0.5,
    y: 0.5,
    width: 0.6,
    aspect: 0,
    opacity: 1,
    animation: { ...DEFAULT_ANIMATION },
    text: { ...DEFAULT_TEXT_STYLE },
    shape: null,
  };
}

/** A picture starts at half the frame width, keeping its own shape. */
export function newImageOverlay(asset: MediaAsset): OverlayProps {
  return {
    x: 0.5,
    y: 0.5,
    width: 0.5,
    aspect: asset.width / Math.max(1, asset.height),
    opacity: 1,
    animation: { ...DEFAULT_ANIMATION },
    text: null,
    shape: null,
  };
}

export const DEFAULT_SHAPE_STYLE: ShapeStyle = {
  kind: "rectangle",
  fillColor: "#4c6bdf",
  border: false,
  borderColor: "#ffffff",
  borderWidth: 0.01,
  borderOpacity: 1,
};

/** A new shape: a blue rectangle, a third of the frame wide, with no border. */
export function newShapeOverlay(): OverlayProps {
  return {
    x: 0.5,
    y: 0.5,
    width: 0.3,
    aspect: 1.5,
    opacity: 1,
    animation: { ...DEFAULT_ANIMATION },
    text: null,
    shape: { ...DEFAULT_SHAPE_STYLE },
  };
}
