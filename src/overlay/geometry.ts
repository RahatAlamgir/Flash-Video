import type { Crop, EffectsStyle, EnhanceSettings } from "../types";

/**
 * Where a picture is on screen once it is cropped and turned, and the CSS that shows effects.
 * Shared by the preview players (services/playback.ts), the overlay layer and the mouse code.
 */

/** A picture's full (uncropped) rectangle in frame pixels: x, y = its centre. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The part of a picture that stays visible after cropping, as a box (left, top, width, height) in frame pixels,
 * plus where the picture's centre is inside that box (turning happens around the picture's centre, not the box's).
 */
export function visibleBox(rect: Rect, crop: Crop) {
  const left = rect.x - rect.width / 2 + crop.left * rect.width;
  const top = rect.y - rect.height / 2 + crop.top * rect.height;
  const width = rect.width * (1 - crop.left - crop.right);
  const height = rect.height * (1 - crop.top - crop.bottom);
  return { left, top, width, height, originX: rect.x - left, originY: rect.y - top };
}

/** Is the point (px, py) on the visible part of the picture, taking its turn (degrees) into account? */
export function pointOnPicture(px: number, py: number, rect: Rect, crop: Crop, rotation: number): boolean {
  const angle = (-rotation * Math.PI) / 180;
  const dx = px - rect.x;
  const dy = py - rect.y;
  const lx = dx * Math.cos(angle) - dy * Math.sin(angle);
  const ly = dx * Math.sin(angle) + dy * Math.cos(angle);
  const box = visibleBox({ ...rect, x: 0, y: 0 }, crop);
  return lx >= box.left && lx <= box.left + box.width && ly >= box.top && ly <= box.top + box.height;
}

/** Half the width and height of the box that just holds a rectangle of half-size (hw, hh) turned by `rotation` degrees. */
export function turnedHalfSize(hw: number, hh: number, rotation: number): { width: number; height: number } {
  const a = (rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a));
  const sin = Math.abs(Math.sin(a));
  return { width: hw * cos + hh * sin, height: hw * sin + hh * cos };
}

/** CSS `clip-path` that cuts a picture's edges (percentages of the picture itself). Empty when nothing is cropped. */
export function cropClipPath(crop: Crop): string {
  if (crop.left <= 0 && crop.top <= 0 && crop.right <= 0 && crop.bottom <= 0) return "";
  const pct = (n: number) => `${(n * 100).toFixed(3)}%`;
  return `inset(${pct(crop.top)} ${pct(crop.right)} ${pct(crop.bottom)} ${pct(crop.left)})`;
}

/**
 * The same cut for a video player, which fills the whole frame while its picture sits in the middle of it
 * (object-fit: contain). `aspect` is the picture's width / height.
 */
export function videoCropClipPath(crop: Crop, frameW: number, frameH: number, aspect: number): string {
  if (crop.left <= 0 && crop.top <= 0 && crop.right <= 0 && crop.bottom <= 0) return "";
  const pictureW = Math.min(frameW, frameH * aspect);
  const pictureH = pictureW / aspect;
  const left = (frameW - pictureW) / 2;
  const top = (frameH - pictureH) / 2;
  const px = (n: number) => `${n.toFixed(2)}px`;
  return `inset(${px(top + crop.top * pictureH)} ${px(left + crop.right * pictureW)} ${px(top + crop.bottom * pictureH)} ${px(left + crop.left * pictureW)})`;
}

/** CSS filter for shadow and glow around a video (sizes are fractions of the frame height). Empty when both are off. */
export function effectsFilter(fx: EffectsStyle, frameH: number): string {
  const parts: string[] = [];
  const color = (hex: string, alpha: number) => {
    const n = Number.parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  };
  if (fx.glow && fx.glowSize > 0) {
    const glow = `drop-shadow(0px 0px ${(fx.glowSize * frameH).toFixed(2)}px ${color(fx.glowColor, fx.glowOpacity)})`;
    parts.push(glow, glow); // twice, so it is strong close to the picture
  }
  if (fx.shadow) {
    const angle = (fx.shadowAngle * Math.PI) / 180;
    const distance = fx.shadowDistance * frameH;
    parts.push(
      `drop-shadow(${(Math.cos(angle) * distance).toFixed(2)}px ${(Math.sin(angle) * distance).toFixed(2)}px ${(fx.shadowBlur * frameH).toFixed(2)}px ${color(fx.shadowColor, fx.shadowOpacity)})`,
    );
  }
  return parts.join(" ");
}

/** CSS filter for the colour part of the clean-up (brightness, contrast, saturation). Empty when unchanged. */
export function enhanceFilter(e: EnhanceSettings): string {
  const parts: string[] = [];
  if (Math.abs(e.brightness) > 0.001) parts.push(`brightness(${(1 + e.brightness).toFixed(3)})`);
  if (Math.abs(e.contrast - 1) > 0.001) parts.push(`contrast(${e.contrast.toFixed(3)})`);
  if (Math.abs(e.saturation - 1) > 0.001) parts.push(`saturate(${e.saturation.toFixed(3)})`);
  return parts.join(" ");
}
