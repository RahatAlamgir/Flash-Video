import type { EffectsStyle } from "../types";

/**
 * Shadow and glow for text and shapes. The object is drawn first on its own canvas; this puts it on a
 * slightly bigger canvas (room for the soft edges) with the glow and shadow painted underneath.
 * The preview and the export both use it, so the exported result matches what you see.
 */

/** A picture of an object, made by textRenderer / shapeRenderer. */
export interface Bitmap {
  canvas: HTMLCanvasElement;
  /** The object's own size in frame pixels (without the room for shadow / glow). */
  width: number;
  height: number;
  /** Size of the whole canvas in frame pixels (the object plus room for shadow / glow). */
  canvasWidth: number;
  canvasHeight: number;
}

/** Soft edges reach about twice their blur size. */
const REACH = 2;

/** Extra room needed on every side, in frame pixels. */
export function effectsPadding(effects: EffectsStyle | undefined, frameHeight: number): number {
  if (!effects) return 0;
  let pad = 0;
  if (effects.glow) pad = Math.max(pad, effects.glowSize * frameHeight * REACH);
  if (effects.shadow) pad = Math.max(pad, (effects.shadowBlur * REACH + effects.shadowDistance) * frameHeight);
  return Math.ceil(pad);
}

function rgba(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Put `layer` (the object, `width` x `height` frame pixels, drawn at `pixelRatio`) on a canvas with room around it
 * and paint the glow and shadow under it. With no effects switched on the layer is returned as it is.
 */
export function withEffects(
  layer: HTMLCanvasElement,
  width: number,
  height: number,
  effects: EffectsStyle | undefined,
  frameHeight: number,
  pixelRatio: number,
): Bitmap {
  const pad = effectsPadding(effects, frameHeight);
  if (!effects || pad === 0 || (!effects.glow && !effects.shadow)) {
    return { canvas: layer, width, height, canvasWidth: width, canvasHeight: height };
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((width + pad * 2) * pixelRatio);
  canvas.height = Math.ceil((height + pad * 2) * pixelRatio);
  const ctx = canvas.getContext("2d")!;
  const x = pad * pixelRatio;
  const y = pad * pixelRatio;

  // A canvas shadow follows the shape of what is drawn. To get only the shadow (not a second copy of the
  // object), draw the object far off to the left and push its shadow the same distance back.
  const far = canvas.width + layer.width + 50;
  const paintShadow = (color: string, blur: number, dx: number, dy: number) => {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * pixelRatio;
    ctx.shadowOffsetX = far + dx * pixelRatio;
    ctx.shadowOffsetY = dy * pixelRatio;
    ctx.drawImage(layer, x - far, y);
  };

  if (effects.glow) {
    const color = rgba(effects.glowColor, effects.glowOpacity);
    const size = effects.glowSize * frameHeight;
    // two passes so the glow is strong near the object
    paintShadow(color, size, 0, 0);
    paintShadow(color, size, 0, 0);
  }
  if (effects.shadow) {
    const angle = (effects.shadowAngle * Math.PI) / 180;
    const distance = effects.shadowDistance * frameHeight;
    paintShadow(
      rgba(effects.shadowColor, effects.shadowOpacity),
      effects.shadowBlur * frameHeight,
      Math.cos(angle) * distance,
      Math.sin(angle) * distance,
    );
  }

  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.drawImage(layer, x, y);
  return { canvas, width, height, canvasWidth: width + pad * 2, canvasHeight: height + pad * 2 };
}
