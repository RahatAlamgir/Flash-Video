import { cutoutOutdated } from "../overlay/cutout";
import { cancelCutout, currentJob, onCutoutChange, removeCutout, startCutout } from "../services/cutout";
import { getState } from "../state/store";
import type { Clip, CutoutTarget } from "../types";

/**
 * The "AI cut-out" part of the Remove background block: choose what to keep (a person or a product), press the button,
 * and the background is removed by an AI model. Shows its progress and, when it is done, lets the user take it off again.
 */

const TARGETS: { id: CutoutTarget; label: string; hint: string }[] = [
  { id: "person", label: "Person", hint: "People in video: soft hair edges, steady from frame to frame" },
  { id: "product", label: "Product", hint: "Products and objects: keeps the main object of the picture" },
];

/** The target chosen for each clip before it is cut out (pictures start on Product, videos on Person). */
const chosen = new Map<string, CutoutTarget>();
const targetOf = (clip: Clip): CutoutTarget => chosen.get(clip.id) ?? (clip.kind === "image" ? "product" : "person");

export function cutoutHtml(): string {
  return `
    <div class="cutout" data-role="cutout">
      <p class="cutout-title">AI cut-out</p>
      <div class="seg-row" data-role="cutout-targets">
        ${TARGETS.map((t) => `<button type="button" class="seg-btn" data-cutout-target="${t.id}" title="${t.hint}">${t.label}</button>`).join("")}
      </div>
      <button type="button" class="btn btn-small" data-role="cutout-run">Cut out the background</button>
      <div class="cutout-progress" data-role="cutout-progress" hidden>
        <div class="progress"><div class="progress-bar" data-role="cutout-bar"></div></div>
        <p class="field-note" data-role="cutout-stage"></p>
        <button type="button" class="btn btn-small" data-role="cutout-cancel">Cancel</button>
      </div>
      <p class="field-note" data-role="cutout-note"></p>
    </div>`;
}

/** Make the AI cut-out buttons work for the given clip. */
export function bindCutout(root: HTMLElement, clipId: string): void {
  const part = root.querySelector<HTMLElement>('[data-role="cutout"]');
  if (!part) return;
  const clip = () => getState().clips.find((c) => c.id === clipId);

  part.querySelectorAll<HTMLElement>("[data-cutout-target]").forEach((button) => {
    button.addEventListener("click", () => {
      chosen.set(clipId, button.dataset.cutoutTarget as CutoutTarget);
      const c = clip();
      if (c) refreshCutout(root, c);
    });
  });
  part.querySelector('[data-role="cutout-run"]')?.addEventListener("click", () => {
    const c = clip();
    if (!c) return;
    // With a cut-out already there, the button makes it again (for the chosen target).
    void startCutout(clipId, targetOf(c));
  });
  part.querySelector('[data-role="cutout-cancel"]')?.addEventListener("click", cancelCutout);
}

/** Show what the AI cut-out of this clip is doing: ready to start, running, or done. */
export function refreshCutout(root: HTMLElement, clip: Clip): void {
  const part = root.querySelector<HTMLElement>('[data-role="cutout"]');
  if (!part) return;
  const get = <T extends HTMLElement>(role: string) => part.querySelector<T>(`[data-role="${role}"]`)!;

  const cut = (clip.kind === "video" ? clip.transform?.cutout : clip.overlay?.cutout) ?? null;
  const job = currentJob();
  const mine = job?.clipId === clip.id ? job : null;
  const busy = !!job; // only one cut-out runs at a time

  const target = mine?.target ?? (cut && !chosen.has(clip.id) ? cut.target : targetOf(clip));
  part.querySelectorAll<HTMLElement>("[data-cutout-target]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.cutoutTarget === target);
    (button as HTMLButtonElement).disabled = !!mine;
  });

  const run = get<HTMLButtonElement>("cutout-run");
  run.disabled = busy;
  run.hidden = !!mine;
  run.textContent = cut ? "Cut out again" : "Cut out the background";

  const progress = get("cutout-progress");
  progress.hidden = !mine;
  if (mine) {
    get("cutout-bar").style.width = `${Math.round(mine.progress * 100)}%`;
    get("cutout-stage").textContent =
      mine.stage === "starting" ? "Getting ready..." : mine.stage === "cut" ? `Cutting out the background... ${Math.round(mine.progress * 100)}%` : "Making the preview...";
  }

  // A "Remove cut-out" button appears once there is one.
  let remove = part.querySelector<HTMLButtonElement>('[data-role="cutout-remove"]');
  if (cut && !remove) {
    remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn btn-small";
    remove.dataset.role = "cutout-remove";
    remove.textContent = "Remove cut-out";
    remove.addEventListener("click", () => removeCutout(getState().clips.find((c) => c.id === clip.id) ?? clip));
    run.after(remove);
  }
  if (remove) remove.hidden = !cut || !!mine;

  const note = get("cutout-note");
  note.textContent = mine
    ? ""
    : cutoutOutdated(clip)
      ? "This clip was lengthened after the cut-out was made, so the cut-out is not used. Press Cut out again."
      : cut
        ? `Done (${cut.target === "person" ? "person" : "product"}). ${clip.kind === "video" ? "It covers the part of the clip you had when you pressed the button; if you lengthen the clip, cut it out again." : ""}`
        : "The first time, the AI engine and a small model (about 30–40 MB) are downloaded. The picture is cut out on this PC; nothing is sent anywhere.";
}

/** Keep every open Properties panel in step with the running job (progress, done, cancelled). */
export function followCutoutJob(refresh: () => void): void {
  onCutoutChange(refresh);
}
