import { clamp } from "./dom";

/**
 * Mouse-wheel zooming, shared by the timeline and the preview.
 * One notch of a normal mouse is about 5% zoom: gentle, so it is easy to stop where you want.
 */

/** How strongly the wheel zooms: the zoom changes by exp(-delta * this). */
export const WHEEL_ZOOM_SPEED = 0.0005;
/** The most one wheel event may count for, so a fast spin or a free-spinning wheel can't jump far. */
const MAX_WHEEL_DELTA = 150;

/** The vertical wheel movement of an event in pixels, with a ceiling on how large it can be. */
export function wheelDelta(event: WheelEvent): number {
  const pixels = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaMode === 2 ? event.deltaY * 400 : event.deltaY;
  return clamp(pixels, -MAX_WHEEL_DELTA, MAX_WHEEL_DELTA);
}

/** The zoom multiplier for one wheel event (above 1 when scrolling up = zooming in). */
export function wheelZoomFactor(event: WheelEvent): number {
  return Math.exp(-wheelDelta(event) * WHEEL_ZOOM_SPEED);
}
