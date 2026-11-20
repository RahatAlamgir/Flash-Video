import type { ChromaKey } from "../types";

/**
 * Background removal (one colour): every pixel close to the chosen colour becomes see-through.
 * The export does the same with FFmpeg's `colorkey` filter, and this uses the same formula so the preview matches:
 * the distance between two colours (0 = the same, 1 = black against white) is compared with `similarity`, and
 * `softness` makes the edge fade out gradually instead of cutting.
 */

export function parseHex(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Make the pixels of `data` (RGBA, as in a canvas) see-through where they match the colour. */
export function keyPixels(data: Uint8ClampedArray, chroma: ChromaKey): void {
  const [kr, kg, kb] = parseHex(chroma.color);
  const similarity = Math.max(0.001, chroma.similarity);
  const soft = chroma.softness > 0.0001;
  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - kr;
    const dg = data[i + 1] - kg;
    const db = data[i + 2] - kb;
    const diff = Math.sqrt((dr * dr + dg * dg + db * db) / (255 * 255 * 3));
    const keep = soft ? Math.min(1, Math.max(0, (diff - similarity) / chroma.softness)) : diff > similarity ? 1 : 0;
    if (keep < 1) data[i + 3] = Math.round(data[i + 3] * keep);
  }
}

/** A picture with its background removed, drawn on a canvas of the picture's own size. (A few are kept, so it is not redone every frame.) */
const keyedPictures = new Map<string, HTMLCanvasElement>();

export function keyedPicture(url: string, image: HTMLImageElement, chroma: ChromaKey): CanvasImageSource {
  const id = `${url}|${chroma.color}|${chroma.similarity}|${chroma.softness}`;
  const known = keyedPictures.get(id);
  if (known) return known;

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, image.naturalWidth);
  canvas.height = Math.max(1, image.naturalHeight);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  try {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    keyPixels(pixels.data, chroma);
    ctx.putImageData(pixels, 0, 0);
  } catch (error) {
    // The browser won't let the picture be read: use it as it is rather than fail.
    console.warn("Background removal could not read the picture:", error);
    return image;
  }

  keyedPictures.set(id, canvas);
  if (keyedPictures.size > 8) keyedPictures.delete(keyedPictures.keys().next().value as string);
  return canvas;
}
