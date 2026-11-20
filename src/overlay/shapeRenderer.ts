import type { ShapeKind, ShapeStyle } from "../types";

/**
 * Draws a shape into a picture. The preview and the export both use this, so the exported
 * shape looks exactly like what you see while editing (same idea as textRenderer.ts).
 */

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  rectangle: "Rectangle",
  rounded: "Rounded rectangle",
  ellipse: "Ellipse",
  triangle: "Triangle",
  star: "Star",
};
export const SHAPE_KINDS = Object.keys(SHAPE_LABELS) as ShapeKind[];

export interface ShapeBitmap {
  canvas: HTMLCanvasElement;
  /** Size in frame pixels (the canvas itself may have more pixels on a sharp screen). */
  width: number;
  height: number;
}

/** Outline of the shape inside the box (x, y, w, h). */
function outline(ctx: CanvasRenderingContext2D, kind: ShapeKind, x: number, y: number, w: number, h: number): void {
  ctx.beginPath();
  if (kind === "rectangle") {
    ctx.rect(x, y, w, h);
  } else if (kind === "rounded") {
    ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.2);
  } else if (kind === "ellipse") {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (kind === "triangle") {
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else {
    // A five-pointed star stretched to fill the box. On a unit circle the star spans
    // x from -0.951 to 0.951 and y from -1 (top point) to 0.809 (bottom points).
    for (let i = 0; i < 10; i++) {
      const radius = i % 2 === 0 ? 1 : 0.4;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = x + ((Math.cos(angle) * radius + 0.951) / 1.902) * w;
      const py = y + ((Math.sin(angle) * radius + 1) / 1.809) * h;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
}

/**
 * Draw `style` as a box of `width` (fraction of the frame width) with the given shape (width / height).
 * `pixelRatio` > 1 makes a sharper picture for high-density screens. `fillOpacity` is the fill's own
 * opacity; the border has its own (style.borderOpacity), and neither changes the other.
 */
export function renderShapeBitmap(
  style: ShapeStyle,
  width: number,
  aspect: number,
  frameWidth: number,
  frameHeight: number,
  pixelRatio = 1,
  fillOpacity = 1,
): ShapeBitmap {
  const boxWidth = Math.max(2, width * frameWidth);
  const boxHeight = Math.max(2, boxWidth / Math.max(0.01, aspect));

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(boxWidth * pixelRatio));
  canvas.height = Math.max(1, Math.ceil(boxHeight * pixelRatio));
  const ctx = canvas.getContext("2d")!;
  ctx.scale(pixelRatio, pixelRatio);

  // The border sits inside the box, so the shape is never bigger than its size says.
  const border = style.border ? Math.max(1, style.borderWidth * frameHeight) : 0;
  const inset = border / 2;
  outline(ctx, style.kind, inset, inset, Math.max(1, boxWidth - border), Math.max(1, boxHeight - border));
  ctx.globalAlpha = fillOpacity;
  ctx.fillStyle = style.fillColor;
  ctx.fill();
  if (border > 0) {
    // Clear the fill under the border first, so a see-through border shows what is behind the
    // shape and not the fill (that is what makes the two opacities independent).
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineWidth = border;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = style.borderOpacity;
    ctx.lineWidth = border;
    ctx.lineJoin = "round";
    ctx.strokeStyle = style.borderColor;
    ctx.stroke();
  }
  return { canvas, width: boxWidth, height: boxHeight };
}
