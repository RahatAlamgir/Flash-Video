import type { ChromaKey, Crop, EffectsStyle, EnhanceSettings } from "../types";
import { clamp } from "../utils/dom";

/**
 * Keeps edited picture settings in a sensible range. Shared by videos (videoEditor.ts) and by text,
 * pictures and shapes (overlayEditor.ts), which have the same rotation, crop and effects.
 */

/** Degrees in the range -180 to 180. */
export function cleanRotation(degrees: number): number {
  const turned = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return Math.round(turned * 100) / 100;
}

/** Each edge 0 to 90%, and the left + right (and top + bottom) never cut away everything. `changed` is the edge just edited. */
export function cleanCrop(crop: Crop, changed?: keyof Crop): Crop {
  const next = {
    left: clamp(crop.left, 0, 0.9),
    top: clamp(crop.top, 0, 0.9),
    right: clamp(crop.right, 0, 0.9),
    bottom: clamp(crop.bottom, 0, 0.9),
  };
  const limit = (a: "left" | "top", b: "right" | "bottom") => {
    if (next[a] + next[b] > 0.9) {
      if (changed === a) next[a] = 0.9 - next[b];
      else next[b] = 0.9 - next[a];
    }
  };
  limit("left", "right");
  limit("top", "bottom");
  return next;
}

export function cleanEffects(fx: EffectsStyle): EffectsStyle {
  return {
    ...fx,
    shadowOpacity: clamp(fx.shadowOpacity, 0, 1),
    glowOpacity: clamp(fx.glowOpacity, 0, 1),
    shadowBlur: clamp(fx.shadowBlur, 0, 0.15),
    shadowDistance: clamp(fx.shadowDistance, 0, 0.15),
    glowSize: clamp(fx.glowSize, 0, 0.15),
    shadowAngle: ((fx.shadowAngle % 360) + 360) % 360,
  };
}

export function cleanChroma(c: ChromaKey): ChromaKey {
  const color = /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color.toLowerCase() : "#00ff00";
  return { ...c, color, similarity: clamp(c.similarity, 0, 1), softness: clamp(c.softness, 0, 1) };
}

export function cleanEnhance(e: EnhanceSettings): EnhanceSettings {
  return {
    ...e,
    denoise: clamp(Math.round(e.denoise), 0, 3) as EnhanceSettings["denoise"],
    sharpen: clamp(e.sharpen, 0, 1),
    brightness: clamp(e.brightness, -1, 1),
    contrast: clamp(e.contrast, 0, 2),
    saturation: clamp(e.saturation, 0, 3),
  };
}

/** The edge that a crop patch changed (so the other edge gives way when they meet). */
export function changedEdge(patch: Partial<Crop> | undefined): keyof Crop | undefined {
  if (!patch) return undefined;
  return (Object.keys(patch) as (keyof Crop)[])[0];
}
