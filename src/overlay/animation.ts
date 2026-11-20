import type { AnimationKind, AnimationSettings } from "../types";

/**
 * How text and pictures move when they appear and disappear.
 *
 * IMPORTANT: the export uses the same formulas (src-tauri/src/commands/export/overlay_graph.rs).
 * If you change anything here, change it there too, or the exported video won't match the preview.
 *
 * An animation has an "in" half and an "out" half. Each has a progress `p` that is 1 when the
 * overlay is fully shown and falls towards 0 at the edge of the clip.
 */

/** How far a slide travels, as a fraction of the frame. */
export const SLIDE_DISTANCE = 0.25;

export const ANIMATION_LABELS: Record<AnimationKind, { in: string; out: string }> = {
  none: { in: "None", out: "None" },
  fade: { in: "Fade in", out: "Fade out" },
  "slide-left": { in: "Slide in from left", out: "Slide out to left" },
  "slide-right": { in: "Slide in from right", out: "Slide out to right" },
  "slide-up": { in: "Slide in from top", out: "Slide out to top" },
  "slide-down": { in: "Slide in from bottom", out: "Slide out to bottom" },
  zoom: { in: "Zoom in", out: "Zoom out" },
  pop: { in: "Pop in", out: "Pop out" },
};

export const ANIMATION_KINDS = Object.keys(ANIMATION_LABELS) as AnimationKind[];

/** What the animation does to an overlay at one moment. Offsets are fractions of the frame. */
export interface AnimationState {
  opacity: number;
  dx: number;
  dy: number;
  scale: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Fast at first, slow at the end. */
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);

/** Overshoots slightly, then settles. */
const backOut = (p: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
};

function phase(kind: AnimationKind, p: number): AnimationState {
  const state: AnimationState = { opacity: 1, dx: 0, dy: 0, scale: 1 };
  if (kind === "none") return state;

  state.opacity = p; // everything except "none" fades along the way
  const away = (1 - easeOut(p)) * SLIDE_DISTANCE;
  if (kind === "slide-left") state.dx = -away;
  else if (kind === "slide-right") state.dx = away;
  else if (kind === "slide-up") state.dy = -away;
  else if (kind === "slide-down") state.dy = away;
  else if (kind === "zoom") state.scale = 0.5 + 0.5 * easeOut(p);
  else if (kind === "pop") state.scale = backOut(p);
  return state;
}

/**
 * The animation at `localTime` seconds into an overlay clip that lasts `duration` seconds.
 * Returns an opacity multiplier (0 to 1), an offset (fractions of the frame) and a size multiplier.
 */
export function animationAt(anim: AnimationSettings, localTime: number, duration: number): AnimationState {
  const pIn = anim.inKind !== "none" && anim.inDuration > 0 ? clamp01(localTime / anim.inDuration) : 1;
  const pOut = anim.outKind !== "none" && anim.outDuration > 0 ? clamp01((duration - localTime) / anim.outDuration) : 1;
  const a = phase(anim.inKind, pIn);
  const b = phase(anim.outKind, pOut);
  return { opacity: a.opacity * b.opacity, dx: a.dx + b.dx, dy: a.dy + b.dy, scale: a.scale * b.scale };
}
