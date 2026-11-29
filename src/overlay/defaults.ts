import type {
  AnimationSettings,
  ChromaKey,
  Crop,
  EffectsStyle,
  EnhanceSettings,
  MediaAsset,
  OverlayProps,
  ShapeStyle,
  TextStyle,
  VideoTransform,
} from "../types";

/** Pictures can be stretched on the timeline up to this many seconds. */
export const MAX_OVERLAY_SECONDS = 3600;
/** How long a new text or picture lasts on the timeline. */
export const DEFAULT_OVERLAY_SECONDS = 5;


export const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };

export const DEFAULT_ENHANCE: EnhanceSettings = {
  denoise: 0,
  sharpen: 0,
  brightness: 0,
  contrast: 1,
  saturation: 1,
  smoothSlow: false,
};

/** Background removal starts off; green is the usual screen colour. */
export const DEFAULT_CHROMA: ChromaKey = { enabled: false, color: "#00ff00", similarity: 0.3, softness: 0.1 };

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

/** Shadow and glow both start off. The other values are what they become when switched on. */
export const DEFAULT_EFFECTS: EffectsStyle = {
  shadow: false,
  shadowColor: "#000000",
  shadowOpacity: 0.6,
  shadowBlur: 0.015,
  shadowDistance: 0.01,
  shadowAngle: 45,
  glow: false,
  glowColor: "#ffffff",
  glowOpacity: 0.9,
  glowSize: 0.02,
};

/** A video starts centred and fitted to the frame. (Fresh copies: nothing is shared between clips.) */
export function newTransform(): VideoTransform {
  return {
    x: 0.5,
    y: 0.5,
    scale: 1,
    opacity: 1,
    rotation: 0,
    crop: { ...NO_CROP },
    animation: { ...DEFAULT_ANIMATION },
    effects: { ...DEFAULT_EFFECTS },
    enhance: { ...DEFAULT_ENHANCE },
    chroma: { ...DEFAULT_CHROMA },
    cutout: null,
  };
}

export function newTextOverlay(): OverlayProps {
  return {
    x: 0.5,
    y: 0.5,
    width: 0.6,
    aspect: 0,
    opacity: 1,
    rotation: 0,
    crop: { ...NO_CROP },
    animation: { ...DEFAULT_ANIMATION },
    text: { ...DEFAULT_TEXT_STYLE },
    shape: null,
    effects: { ...DEFAULT_EFFECTS },
    chroma: { ...DEFAULT_CHROMA },
    cutout: null,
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
    rotation: 0,
    crop: { ...NO_CROP },
    animation: { ...DEFAULT_ANIMATION },
    text: null,
    shape: null,
    effects: { ...DEFAULT_EFFECTS },
    chroma: { ...DEFAULT_CHROMA },
    cutout: null,
  };
}

export const DEFAULT_SHAPE_STYLE: ShapeStyle = {
  kind: "rectangle",
  fillColor: "#4c6bdf",
  fillOpacity: 1,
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
    rotation: 0,
    crop: { ...NO_CROP },
    animation: { ...DEFAULT_ANIMATION },
    text: null,
    shape: { ...DEFAULT_SHAPE_STYLE },
    effects: { ...DEFAULT_EFFECTS },
    chroma: { ...DEFAULT_CHROMA },
    cutout: null,
  };
}
