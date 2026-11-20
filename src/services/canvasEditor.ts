import { makeEven } from "../overlay/frame";
import { setState } from "../state/store";
import { clamp } from "../utils/dom";

/** Changing the canvas: the picture size of the finished video. */

export const MIN_CANVAS = 64;
export const MAX_CANVAS = 7680;

/** Set the canvas to an exact size (kept even, within limits). */
export function setCanvasSize(width: number, height: number): void {
  const w = makeEven(Math.round(clamp(width, MIN_CANVAS, MAX_CANVAS)));
  const h = makeEven(Math.round(clamp(height, MIN_CANVAS, MAX_CANVAS)));
  setState({ canvas: { width: w, height: h } });
}

/** Go back to following the first video clip. */
export function useAutomaticCanvas(): void {
  setState({ canvas: null });
}
