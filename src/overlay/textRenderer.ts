import type { EffectsStyle, TextStyle } from "../types";
import { withEffects, type Bitmap } from "./effects";

/**
 * Draws text into a picture. The preview and the export both use this, so the
 * exported text looks exactly like what you see while editing.
 */

export const FONT_FAMILIES = [
  "Segoe UI",
  "Arial",
  "Verdana",
  "Trebuchet MS",
  "Georgia",
  "Times New Roman",
  "Impact",
  "Comic Sans MS",
  "Courier New",
  "Consolas",
];

const LINE_HEIGHT = 1.25;

export type TextBitmap = Bitmap;

function fontString(style: TextStyle, sizePx: number): string {
  return `${style.italic ? "italic " : ""}${style.bold ? "bold " : ""}${sizePx}px "${style.fontFamily}", sans-serif`;
}

/** Break the text into lines that fit `maxWidth`. Respects the user's own line breaks. */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(" ");
    let line = "";
    for (const word of words) {
      const attempt = line ? `${line} ${word}` : word;
      if (ctx.measureText(attempt).width <= maxWidth || !line) {
        line = attempt;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  // A single very long word: cut it so it never runs outside the box.
  return lines.flatMap((line) => splitLongLine(ctx, line, maxWidth));
}

function splitLongLine(ctx: CanvasRenderingContext2D, line: string, maxWidth: number): string[] {
  if (ctx.measureText(line).width <= maxWidth || line.length < 2) return [line];
  const parts: string[] = [];
  let current = "";
  for (const char of line) {
    if (current && ctx.measureText(current + char).width > maxWidth) {
      parts.push(current);
      current = char;
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

/**
 * Draw `style` for a frame of `frameWidth` x `frameHeight`. `width` is the box width as a fraction
 * of the frame width. `pixelRatio` > 1 makes a sharper picture for high-density screens.
 * `effects` adds shadow / glow around the text (the picture is then a little bigger than the text box).
 */
export function renderTextBitmap(
  style: TextStyle,
  width: number,
  frameWidth: number,
  frameHeight: number,
  pixelRatio = 1,
  effects?: EffectsStyle,
): TextBitmap {
  const fontPx = Math.max(4, style.fontSize * frameHeight);
  const padding = fontPx * (style.background ? 0.3 : 0.12);
  const boxWidth = Math.max(fontPx, width * frameWidth);

  // Measure first, on a scratch canvas.
  const scratch = document.createElement("canvas").getContext("2d")!;
  scratch.font = fontString(style, fontPx);
  const lines = wrapLines(scratch, style.text || " ", boxWidth - padding * 2);
  const boxHeight = lines.length * fontPx * LINE_HEIGHT + padding * 2;

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(boxWidth * pixelRatio);
  canvas.height = Math.ceil(boxHeight * pixelRatio);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(pixelRatio, pixelRatio);

  if (style.background) {
    ctx.fillStyle = style.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(0, 0, boxWidth, boxHeight, fontPx * 0.25);
    ctx.fill();
  }

  ctx.font = fontString(style, fontPx);
  ctx.textBaseline = "top";
  ctx.textAlign = style.align;
  ctx.lineJoin = "round";
  const x = style.align === "left" ? padding : style.align === "right" ? boxWidth - padding : boxWidth / 2;
  lines.forEach((line, i) => {
    const y = padding + i * fontPx * LINE_HEIGHT + (fontPx * (LINE_HEIGHT - 1)) / 2;
    if (style.outline) {
      ctx.lineWidth = Math.max(2, fontPx * 0.12);
      ctx.strokeStyle = "#000000";
      ctx.strokeText(line, x, y);
    }
    ctx.fillStyle = style.color;
    ctx.fillText(line, x, y);
  });

  return withEffects(canvas, boxWidth, boxHeight, effects, frameHeight, pixelRatio);
}
