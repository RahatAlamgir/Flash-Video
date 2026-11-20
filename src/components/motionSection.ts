import { removeKeyframe, keyframeIndexAt, localTimeOf, toggleKeyframeAtPlayhead } from "../services/keyframes";
import { seek } from "../services/playback";
import { getState } from "../state/store";
import type { Clip } from "../types";
import { icons } from "../ui/icons";

/**
 * The "Motion" block of the Properties panel: keyframes. Add one at the playhead, move the playhead,
 * drag the object somewhere else in the preview, and it glides between the two when played.
 */

/** The keyframes block of Properties (shown when the user adds it, or the clip has keyframes). */
export function motionSectionHtml(_clip: Clip): string {
  return `
    <section class="prop-section">
      <h3>Keyframes</h3>
      <p class="field-note" data-role="kf-note"></p>
      <button class="btn btn-small kf-toggle" data-role="kf-toggle"></button>
      <div class="kf-list" data-role="kf-list"></div>
    </section>`;
}

/** Make the Motion buttons work for the given clip. */
export function bindMotionSection(root: HTMLElement, clipId: string): void {
  const section = root.querySelector<HTMLElement>('[data-role="kf-toggle"]')?.closest("section");
  section?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const clip = getState().clips.find((c) => c.id === clipId);
    if (!clip) return;
    if (target.closest('[data-role="kf-toggle"]')) return toggleKeyframeAtPlayhead(clipId);
    const go = target.closest<HTMLElement>("[data-kf-go]");
    if (go) return seek(clip.start + clip.keyframes[Number(go.dataset.kfGo)].time);
    const del = target.closest<HTMLElement>("[data-kf-del]");
    if (del) removeKeyframe(clipId, Number(del.dataset.kfDel));
  });
}

/** Show the clip's keyframes and what the button would do right now. */
export function refreshMotionSection(root: HTMLElement, clip: Clip): void {
  const toggle = root.querySelector<HTMLButtonElement>('[data-role="kf-toggle"]');
  const note = root.querySelector<HTMLElement>('[data-role="kf-note"]');
  const list = root.querySelector<HTMLElement>('[data-role="kf-list"]');
  if (!toggle || !note || !list) return;

  const local = localTimeOf(clip);
  const onKey = local !== null && keyframeIndexAt(clip, local) >= 0;
  toggle.disabled = local === null;
  toggle.textContent = onKey ? "Remove keyframe here" : "Add keyframe here";
  note.textContent =
    local === null
      ? "Move the playhead onto this clip to add a keyframe."
      : clip.keyframes.length === 0
        ? clip.kind === "audio"
          ? "A keyframe records the volume at this moment. Add one, move the playhead, change the volume, and it glides."
          : "A keyframe records everything at this moment: position, size, turn, opacity, crop and volume. Add one, move the playhead, change any of them, and they glide."
        : "Move the playhead and change anything (drag it, turn it, move a slider): a keyframe is made at the playhead.";

  // Only rebuild the list when the moments change, so clicks and drags are never interrupted.
  const key = clip.keyframes.map((k) => k.time.toFixed(3)).join("|");
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.innerHTML = clip.keyframes
    .map(
      (k, i) => `<div class="kf-row">
        <button class="kf-go" data-kf-go="${i}" title="Go to this keyframe">${k.time.toFixed(2)} s</button>
        <button class="icon-btn" data-kf-del="${i}" title="Remove this keyframe">${icons.close}</button>
      </div>`,
    )
    .join("");
}
