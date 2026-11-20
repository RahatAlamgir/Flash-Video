import type { EffectsStyle, ShapeKind, ShapeStyle } from "../types";
import { withEffects, type Bitmap } from "./effects";
import { DEFAULT_SHAPE_STYLE } from "./defaults";

/**
 * Draws a shape into a picture. The preview and the export both use this, so the exported
 * shape looks exactly like what you see while editing (same idea as textRenderer.ts).
 */

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  rectangle: "Rectangle",
  rounded: "Rounded rectangle",
  ellipse: "Ellipse",
  triangle: "Triangle",
  diamond: "Diamond",
  hexagon: "Hexagon",
  star: "Star",
  heart: "Heart",
  plus: "Plus",
  "arrow-right": "Arrow right",
  "arrow-left": "Arrow left",
  "arrow-up": "Arrow up",
  "arrow-down": "Arrow down",
};
export const SHAPE_KINDS = Object.keys(SHAPE_LABELS) as ShapeKind[];

export type ShapeBitmap = Bitmap;

type Point = [number, number];

/** A right-pointing arrow in a 0..1 box: u runs along the arrow, v across it. */
const ARROW: Point[] = [
  [0, 0.28],
  [0.55, 0.28],
  [0.55, 0],
  [1, 0.5],
  [0.55, 1],
  [0.55, 0.72],
  [0, 0.72],
];

/** The other three arrows are the same one turned: where u, v land in the box for each direction. */
const ARROW_TURNS: Record<string, (u: number, v: number) => Point> = {
  "arrow-right": (u, v) => [u, v],
  "arrow-left": (u, v) => [1 - u, v],
  "arrow-up": (u, v) => [v, 1 - u],
  "arrow-down": (u, v) => [v, u],
};

/** The cross: how thick its arms are, as a fraction of the box. */
const PLUS_ARM = 0.36;

function polygon(ctx: CanvasRenderingContext2D, points: Point[], x: number, y: number, w: number, h: number): void {
  points.forEach(([u, v], i) => {
    const px = x + u * w;
    const py = y + v * h;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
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
    polygon(ctx, [[0.5, 0], [1, 1], [0, 1]], x, y, w, h);
  } else if (kind === "diamond") {
    polygon(ctx, [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], x, y, w, h);
  } else if (kind === "hexagon") {
    polygon(ctx, [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]], x, y, w, h);
  } else if (kind === "plus") {
    const a = 0.5 - PLUS_ARM / 2;
    const b = 0.5 + PLUS_ARM / 2;
    polygon(ctx, [[a, 0], [b, 0], [b, a], [1, a], [1, b], [b, b], [b, 1], [a, 1], [a, b], [0, b], [0, a], [a, a]], x, y, w, h);
  } else if (kind === "heart") {
    // The well-known heart outline, drawn in a box 20 wide and 18.35 tall, stretched to fit.
    const px = (X: number) => x + ((X - 2) / 20) * w;
    const py = (Y: number) => y + ((Y - 3) / 18.35) * h;
    const curve = (a: number, b: number, c: number, d: number, e: number, f: number) =>
      ctx.bezierCurveTo(px(a), py(b), px(c), py(d), px(e), py(f));
    ctx.moveTo(px(12), py(21.35));
    ctx.lineTo(px(10.55), py(20.03));
    curve(5.4, 15.36, 2, 12.28, 2, 8.5);
    curve(2, 5.42, 4.42, 3, 7.5, 3);
    curve(9.24, 3, 10.91, 3.81, 12, 5.09);
    curve(13.09, 3.81, 14.76, 3, 16.5, 3);
    curve(19.58, 3, 22, 5.42, 22, 8.5);
    curve(22, 12.28, 18.6, 15.36, 13.45, 20.04);
    ctx.lineTo(px(12), py(21.35));
    ctx.closePath();
  } else if (kind in ARROW_TURNS) {
    polygon(ctx, ARROW.map(([u, v]) => ARROW_TURNS[kind](u, v)), x, y, w, h);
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
 * `effects` adds shadow / glow around it (the picture is then a little bigger than the shape).
 */
export function renderShapeBitmap(
  style: ShapeStyle,
  width: number,
  aspect: number,
  frameWidth: number,
  frameHeight: number,
  pixelRatio = 1,
  fillOpacity = 1,
  effects?: EffectsStyle,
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
  return withEffects(canvas, boxWidth, boxHeight, effects, frameHeight, pixelRatio);
}

/** A small picture of a shape in one colour (for the shape picker and the timeline). Made once per shape and colour. */
const shapeIcons = new Map<string, string>();
export function shapeIcon(kind: ShapeKind, fillColor: string): string {
  const id = `${kind}|${fillColor}`;
  let url = shapeIcons.get(id);
  if (!url) {
    const style = { ...DEFAULT_SHAPE_STYLE, kind, fillColor, border: false };
    url = renderShapeBitmap(style, 1, 1, 44, 44, 2).canvas.toDataURL("image/png");
    shapeIcons.set(id, url);
  }
  return url;
}
