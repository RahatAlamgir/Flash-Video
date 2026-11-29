import { activeCutout } from "../overlay/cutout";
import type { Clip, EffectsStyle, MediaAsset, OverlayProps } from "../types";

const NO_CROP = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * How a picture looks, in the form the Rust export reads (the `look` of a clip or overlay; see
 * src-tauri/src/commands/export/look.rs, which must agree with the names here). Things that change over time
 * (turn, opacity, volume, crop) travel with the keyframes instead; see `exportKeyframes` in exporter.ts.
 */

/** Shadow and glow in the form the export reads: sizes in pixels of the finished video (`height`). */
export function exportEffects(fx: EffectsStyle, height: number) {
  return {
    shadow: fx.shadow,
    shadowColor: fx.shadowColor,
    shadowOpacity: fx.shadowOpacity,
    shadowBlur: fx.shadowBlur * height,
    shadowDistance: fx.shadowDistance * height,
    shadowAngle: fx.shadowAngle,
    glow: fx.glow,
    glowColor: fx.glowColor,
    glowOpacity: fx.glowOpacity,
    glowSize: fx.glowSize * height,
  };
}

/** The look of a text / picture / shape overlay. `cropBaked`: the crop is already drawn into the picture we send. */
export function overlayLook(overlay: OverlayProps, cropBaked: boolean) {
  return {
    rotation: overlay.rotation,
    crop: cropBaked ? NO_CROP : overlay.crop,
  };
}

/** The look of a video clip. Shadow and glow sizes become pixels of the finished video (`height`). */
export function videoLook(clip: Clip, asset: MediaAsset, height: number) {
  const t = clip.transform;
  if (!t) return {};
  const fx = t.effects;
  return {
    rotation: t.rotation,
    crop: t.crop,
    animIn: t.animation.inKind,
    animInDuration: t.animation.inDuration,
    animOut: t.animation.outKind,
    animOutDuration: t.animation.outDuration,
    effects: exportEffects(fx, height),
    chroma: { ...t.chroma },
    // An AI cut-out is laid over the picture as its transparency (the clip's `matte`, see exporter.ts).
    cutout: !!activeCutout(clip),
    srcWidth: asset.width,
    srcHeight: asset.height,
    denoiseVideo: t.enhance.denoise,
    sharpen: t.enhance.sharpen,
    brightness: t.enhance.brightness,
    contrast: t.enhance.contrast,
    saturation: t.enhance.saturation,
    smoothSlow: t.enhance.smoothSlow,
  };
}
