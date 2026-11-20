import type { Crop, EffectsStyle } from "../types";
import { withEffects, type Bitmap } from "./effects";

/**
 * Draws a picture (from a file) into a canvas with its crop and a shadow / glow around it. Used when a picture
 * has effects: the preview and the export both draw it this way (see textRenderer.ts for the same idea with text).
 * Pictures without effects are shown directly, which is faster.
 */
export function renderImageBitmap(
  image: CanvasImageSource,
  width: number,
  aspect: number,
  frameWidth: number,
  frameHeight: number,
  pixelRatio: number,
  crop: Crop,
  effects?: EffectsStyle,
): Bitmap {
  const boxWidth = Math.max(2, width * frameWidth);
  const boxHeight = Math.max(2, boxWidth / Math.max(0.01, aspect));

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(boxWidth * pixelRatio));
  canvas.height = Math.max(1, Math.ceil(boxHeight * pixelRatio));
  const ctx = canvas.getContext("2d")!;
  ctx.scale(pixelRatio, pixelRatio);

  // Cut away the cropped edges (the picture keeps its size and its centre).
  ctx.beginPath();
  ctx.rect(crop.left * boxWidth, crop.top * boxHeight, boxWidth * (1 - crop.left - crop.right), boxHeight * (1 - crop.top - crop.bottom));
  ctx.clip();
  ctx.drawImage(image, 0, 0, boxWidth, boxHeight);

  return withEffects(canvas, boxWidth, boxHeight, effects, frameHeight, pixelRatio);
}
