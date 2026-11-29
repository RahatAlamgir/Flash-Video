import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ensureCutoutEngine } from "../components/cutoutSetup";
import { ensureFfmpeg } from "../components/ffmpegSetup";
import { getState } from "../state/store";
import type { Clip, Cutout, CutoutTarget } from "../types";
import { showToast } from "../ui/toast";
import { updateOverlay } from "./overlayEditor";
import { updateVideoTransform } from "./videoEditor";

/**
 * AI background removal for the selected video or picture. The work is done by the Rust side
 * (src-tauri/src/commands/cutout): this asks for the download if needed, starts the job, shows its progress and, when
 * it is done, stores the result on the clip (`cutout`). The preview and the export then use it.
 */

/** What is running now (only one cut-out runs at a time). */
export interface CutoutJob {
  clipId: string;
  target: CutoutTarget;
  /** What it is doing: waiting for the download question, the model working, or making the preview copy. */
  stage: "starting" | "cut" | "preview";
  /** 0 to 1 */
  progress: number;
}

let job: CutoutJob | null = null;
const listeners: (() => void)[] = [];

export const currentJob = (): CutoutJob | null => job;

/** Be told when the running job changes (started, moved on, finished). */
export function onCutoutChange(listener: () => void): void {
  listeners.push(listener);
}
const changed = () => listeners.forEach((l) => l());

interface MadeVideo {
  maskPath: string;
  previewPath: string;
  from: number;
  to: number;
}

/** Cut out the background of a video clip's used part, or of a picture. */
export async function startCutout(clipId: string, target: CutoutTarget): Promise<void> {
  if (job) return;
  const { clips, assets } = getState();
  const clip = clips.find((c) => c.id === clipId);
  const asset = clip && assets.find((a) => a.id === clip.assetId);
  if (!clip || !asset || (clip.kind !== "video" && clip.kind !== "image")) return;
  if (!asset.path) {
    showToast("This file has no place on disk, so it can't be cut out.");
    return;
  }

  job = { clipId, target, stage: "starting", progress: 0 };
  changed();
  let unlisten = () => {};
  try {
    if (!(await ensureFfmpeg()) || !(await ensureCutoutEngine(target))) return;

    const id = crypto.randomUUID();
    job = { clipId, target, stage: "cut", progress: 0 };
    changed();
    let cutout: Cutout;

    if (clip.kind === "video") {
      unlisten = await listen<{ id: string; stage: "cut" | "preview"; done: number; total: number }>("cutout-progress", ({ payload }) => {
        if (payload.id !== id || !job) return;
        // the model's work is most of the time; making the see-through copy is the last bit
        const share = payload.total > 0 ? payload.done / payload.total : 0;
        job = { ...job, stage: payload.stage, progress: payload.stage === "cut" ? share * 0.85 : 0.85 + share * 0.15 };
        changed();
      });
      const made = await invoke<MadeVideo>("cutout_make", {
        request: { id, path: asset.path, from: clip.inPoint, to: clip.outPoint, target },
      });
      cutout = { id, target, from: made.from, to: made.to, path: made.maskPath, url: convertFileSrc(made.previewPath) };
      updateVideoTransform(clipId, { cutout });
    } else {
      const made = await invoke<{ path: string }>("cutout_image", { request: { id, path: asset.path, target } });
      cutout = { id, target, from: 0, to: 0, path: made.path, url: convertFileSrc(made.path) };
      updateOverlay(clipId, { cutout });
    }
    showToast("The background is cut out.");
  } catch (error) {
    const message = String(error);
    if (!message.includes("cancelled")) showToast(`Could not cut out the background. ${message}`);
  } finally {
    unlisten();
    job = null;
    changed();
  }
}

/** Stop the running job. */
export function cancelCutout(): void {
  void invoke("cutout_cancel");
}

/** Go back to the original picture. */
export function removeCutout(clip: Clip): void {
  if (clip.kind === "video") updateVideoTransform(clip.id, { cutout: null });
  else if (clip.kind === "image") updateOverlay(clip.id, { cutout: null });
}
