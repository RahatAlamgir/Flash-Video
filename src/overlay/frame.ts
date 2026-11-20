import { getState } from "../state/store";

/**
 * The canvas: the picture size of the finished video. It is whatever the user chose, or,
 * while "automatic", the size of the first video clip (lowest track, earliest start), or
 * Full HD when there is no video yet. Text and picture positions are fractions of the canvas,
 * so they stay put when its size changes.
 */

const FALLBACK = { width: 1920, height: 1080 };

/** Video sizes must be even numbers for H.264. */
export function makeEven(n: number): number {
  return Math.max(16, n - (n % 2));
}

export function canvasSize(): { width: number; height: number } {
  const { canvas, clips, assets } = getState();
  if (canvas) return canvas;

  const first = clips
    .filter((c) => c.kind === "video")
    .sort((a, b) => a.track - b.track || a.start - b.start)[0];
  const asset = first && assets.find((a) => a.id === first.assetId);
  if (asset && asset.width > 0 && asset.height > 0) {
    return { width: makeEven(asset.width), height: makeEven(asset.height) };
  }
  return FALLBACK;
}

/** Width divided by height of the canvas. */
export function frameAspect(): number {
  const { width, height } = canvasSize();
  return width / height;
}

/**
 * The canvas shape at a standard quality, named by its SHORT side (like "1080p"):
 * 1080 gives 1920 x 1080 for a landscape canvas and 1080 x 1920 for a vertical one.
 */
export function frameSizeForShortSide(short: number): { width: number; height: number } {
  const aspect = frameAspect();
  return aspect >= 1
    ? { width: makeEven(Math.round(short * aspect)), height: makeEven(short) }
    : { width: makeEven(short), height: makeEven(Math.round(short / aspect)) };
}

/** "16:9", "9:16", "1:1"... or a decimal like "2.35:1" when the shape isn't a simple ratio. */
export function describeAspect(width: number, height: number): string {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(width, height);
  const [w, h] = [width / divisor, height / divisor];
  return w <= 21 && h <= 21 ? `${w}:${h}` : `${(width / height).toFixed(2)}:1`;
}
