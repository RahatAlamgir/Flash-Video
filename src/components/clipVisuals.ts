import { getFilmstrip, getWaveform, onVisualsChanged, visualsVersion, type Filmstrip, type Waveform } from "../services/mediaVisuals";
import { getState } from "../state/store";
import { clipDuration } from "../state/timelineMath";
import { LABEL_WIDTH } from "../ui/timelineLayout";
import type { Clip } from "../types";

/**
 * Draws pictures on the clips in the timeline:
 *  - video: a film strip of small frames, always at their natural shape (never stretched)
 *  - detached sound: a waveform
 * (Pictures use a plain CSS background, set where the clip is built.)
 *
 * A clip can be thousands of pixels wide when zoomed in, so each is drawn in 1000 px pieces,
 * and only the pieces near what is on screen. Finished pieces are kept and reused.
 */

/** Width of one drawn piece, in CSS pixels. */
const SEGMENT = 1000;
const MAX_CACHED_PIECES = 300;
const WAVE_COLOR = "rgba(255, 255, 255, 0.78)";
const WAVE_STEP = 2;

const cache = new Map<string, HTMLCanvasElement>();

function remember(key: string, canvas: HTMLCanvasElement): void {
  cache.delete(key);
  cache.set(key, canvas);
  if (cache.size > MAX_CACHED_PIECES) cache.delete(cache.keys().next().value as string);
}

/** Frames of a video, laid side by side at their natural shape. */
function drawFilmstrip(ctx: CanvasRenderingContext2D, strip: Filmstrip, clip: Clip, from: number, width: number, height: number, zoom: number): void {
  const pixelsPerSourceSecond = zoom / clip.speed;
  const tileWidth = Math.max(8, Math.round(height * (strip.frameWidth / strip.frameHeight)));
  for (let tile = Math.floor(from / tileWidth); tile * tileWidth < from + width; tile++) {
    // the frame for this tile is the one nearest the moment shown at its middle
    const time = clip.inPoint + ((tile + 0.5) * tileWidth) / pixelsPerSourceSecond;
    const index = Math.min(strip.count - 1, Math.max(0, Math.round(time / strip.step)));
    ctx.drawImage(strip.image, index * strip.frameWidth, 0, strip.frameWidth, strip.frameHeight, tile * tileWidth - from, 0, tileWidth, height);
  }
}

/** The sound as a row of mirrored bars: tall where it is loud, a thin line where it is silent. */
function drawWaveform(ctx: CanvasRenderingContext2D, wave: Waveform, clip: Clip, from: number, width: number, height: number, zoom: number): void {
  const pixelsPerSourceSecond = zoom / clip.speed;
  const middle = height / 2;
  ctx.fillStyle = WAVE_COLOR;
  for (let x = 0; x < width; x += WAVE_STEP) {
    const start = clip.inPoint + (from + x) / pixelsPerSourceSecond;
    const end = clip.inPoint + (from + x + WAVE_STEP) / pixelsPerSourceSecond;
    const first = Math.max(0, Math.floor(start * wave.perSecond));
    const last = Math.min(wave.peaks.length, Math.max(first + 1, Math.ceil(end * wave.perSecond)));
    let peak = 0;
    for (let i = first; i < last; i++) peak = Math.max(peak, wave.peaks[i] ?? 0);
    // a gentle curve, so quiet sound is still visible next to loud sound
    const barHeight = Math.max(1, Math.pow(peak / 255, 0.6) * (height - 8));
    ctx.fillRect(x, middle - barHeight / 2, WAVE_STEP - 0.5, barHeight);
  }
}

/** Make one piece of a clip's picture (or reuse the one made before). */
function piece(clip: Clip, assetId: string, index: number, width: number, height: number, zoom: number): HTMLCanvasElement | null {
  const strip = clip.kind === "video" ? getFilmstrip(assetId) : undefined;
  const wave = clip.kind === "audio" ? getWaveform(assetId) : undefined;
  if (!strip && !wave) return null;

  const ratio = window.devicePixelRatio || 1;
  const key = [clip.id, index, zoom.toFixed(3), clip.inPoint.toFixed(3), clip.speed, visualsVersion(assetId), width, height, ratio].join("|");
  const cached = cache.get(key);
  if (cached) {
    remember(key, cached);
    return cached;
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.style.left = `${index * SEGMENT}px`;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(ratio, ratio);
  if (strip) drawFilmstrip(ctx, strip, clip, index * SEGMENT, width, height, zoom);
  else if (wave) drawWaveform(ctx, wave, clip, index * SEGMENT, width, height, zoom);
  remember(key, canvas);
  return canvas;
}

/**
 * `scroll` is the scrolling timeline area and `tracks` holds the clip elements.
 * Call `update()` after the clips have been redrawn; it also updates itself on scrolling.
 */
export function mountClipVisuals(scroll: HTMLElement, tracks: HTMLElement): { update: () => void } {
  const update = () => {
    const { clips, zoom } = getState();
    // the part of the timeline on screen (in timeline pixels), plus a screen's worth on each side
    const viewLeft = scroll.scrollLeft - LABEL_WIDTH - scroll.clientWidth;
    const viewRight = scroll.scrollLeft - LABEL_WIDTH + scroll.clientWidth * 2;

    tracks.querySelectorAll<HTMLElement>(".clip[data-id]").forEach((element) => {
      const clip = clips.find((c) => c.id === element.dataset.id);
      const holder = element.querySelector<HTMLElement>(".clip-visual");
      if (!clip || !holder || (clip.kind !== "video" && clip.kind !== "audio")) return;

      const clipLeft = clip.start * zoom;
      const clipWidth = Math.max(1, clipDuration(clip) * zoom);
      const height = holder.clientHeight;
      const from = Math.max(0, viewLeft - clipLeft);
      const to = Math.min(clipWidth, viewRight - clipLeft);
      if (to <= from || height <= 0) return;

      for (let index = Math.floor(from / SEGMENT); index <= Math.floor((to - 1) / SEGMENT); index++) {
        const width = Math.min(SEGMENT, clipWidth - index * SEGMENT);
        const canvas = piece(clip, clip.assetId, index, Math.round(width), height, zoom);
        if (canvas && canvas.parentElement !== holder) holder.appendChild(canvas);
      }
    });
  };

  let frame = 0;
  const soon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  };
  scroll.addEventListener("scroll", soon, { passive: true });
  onVisualsChanged(soon);
  return { update };
}
