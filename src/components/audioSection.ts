import { updateClipAudio } from "../services/editor";
import { DENOISE_LEVELS } from "../state/audio";
import type { AudioSettings, Clip } from "../types";

/**
 * The "Audio" block of the Properties panel: noise removal, rumble cut, loudness, fades.
 * (Splitting a video's sound into its own clip is in the right-click menu on the timeline.)
 */

type AudioKey = keyof AudioSettings;

/** The sound clean-up controls only show when this clip is the one that actually plays the sound. */
export function audioSectionHtml(clip: Clip, hasAudio: boolean): string {
  const levels = DENOISE_LEVELS.map((name, i) => `<option value="${i}">${name}</option>`).join("");

  const playsSound = clip.kind === "audio" || (clip.kind === "video" && hasAudio && !clip.audioDetached);
  // No sound to edit here (the video has none, or it was split into its own clip): no Audio block at all.
  if (!playsSound) return "";

  return `
    <section class="prop-section">
      <h3>Audio</h3>
      <label class="field"><span>Noise</span>
        <select class="input" data-audio="denoise">${levels}</select></label>
      <label class="check"><input type="checkbox" data-audio="lowCut" />
        <span>Reduce rumble (low cut)</span></label>
      <label class="check"><input type="checkbox" data-audio="normalize" />
        <span>Even out loudness</span></label>
      <label class="field"><span>Fade in (s)</span>
        <input type="number" class="input" data-audio="fadeIn" min="0" step="0.1" /></label>
      <label class="field"><span>Fade out (s)</span>
        <input type="number" class="input" data-audio="fadeOut" min="0" step="0.1" /></label>
      <p class="field-note">Noise, rumble and loudness are applied when you export. Fades also play in the preview.</p>
    </section>`;
}

/** Make the audio controls edit the given clip. */
export function bindAudioSection(root: HTMLElement, clipId: string): void {
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-audio]").forEach((input) => {
    const key = input.dataset.audio as AudioKey;
    input.addEventListener("change", () => {
      if (input instanceof HTMLInputElement && input.type === "checkbox") {
        updateClipAudio(clipId, { [key]: input.checked });
      } else {
        const value = Number(input.value);
        if (Number.isFinite(value)) updateClipAudio(clipId, { [key]: value });
      }
    });
  });
}

/** Show the clip's current audio settings (skips a control the user is typing in). */
export function refreshAudioSection(root: HTMLElement, clip: Clip): void {
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-audio]").forEach((input) => {
    if (document.activeElement === input) return;
    const value = clip.audio[input.dataset.audio as AudioKey];
    if (input instanceof HTMLInputElement && input.type === "checkbox") input.checked = Boolean(value);
    else input.value = String(typeof value === "number" ? Number(value.toFixed(2)) : value);
  });
}
