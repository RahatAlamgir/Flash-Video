import type { AudioSettings } from "../types";

export const DEFAULT_AUDIO: AudioSettings = {
  denoise: 0,
  lowCut: false,
  normalize: false,
  fadeIn: 0,
  fadeOut: 0,
};

export const DENOISE_LEVELS = ["Off", "Light", "Medium", "Strong"] as const;

/**
 * Volume multiplier (0 to 1) caused by the fades, `time` seconds into a clip
 * that lasts `duration` seconds. Used by the preview; export uses FFmpeg's own fades.
 */
export function fadeGain(audio: AudioSettings, time: number, duration: number): number {
  let gain = 1;
  if (audio.fadeIn > 0 && time < audio.fadeIn) gain = Math.min(gain, Math.max(0, time / audio.fadeIn));
  const remaining = duration - time;
  if (audio.fadeOut > 0 && remaining < audio.fadeOut) gain = Math.min(gain, Math.max(0, remaining / audio.fadeOut));
  return gain;
}
