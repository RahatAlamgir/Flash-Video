import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { CutoutTarget } from "../types";
import { showToast } from "../ui/toast";
import { escapeHtml, query } from "../utils/dom";
import { formatBytes } from "../utils/format";

/**
 * The AI cut-out needs a program (ONNX Runtime) and a model, neither of which comes with Flash Video. Before the first
 * use, ask, then download them into the app's own folder (so uninstalling the app removes them too).
 */

const NAMES: Record<CutoutTarget, string> = { person: "people", product: "products" };

/** True when everything the target needs is there (already, or just downloaded). False if the user said no or it failed. */
export async function ensureCutoutEngine(target: CutoutTarget): Promise<boolean> {
  let megabytes = 0;
  try {
    megabytes = await invoke<number>("cutout_download_size", { target });
  } catch {
    return true; // (not running inside the app: nothing to ask)
  }
  if (megabytes === 0) return true;
  return askAndDownload(target, megabytes);
}

function askAndDownload(target: CutoutTarget, megabytes: number): Promise<boolean> {
  if (document.querySelector(".cutout-setup")) return Promise.resolve(false);

  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop cutout-setup";
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-label="Download for AI cut-out">
        <div class="modal-header"><h2>AI cut-out needs a download</h2></div>
        <div class="modal-body"></div>
        <div class="modal-footer"></div>
      </div>`;
    document.body.appendChild(backdrop);
    const body = query(backdrop, ".modal-body");
    const footer = query(backdrop, ".modal-footer");

    const finish = (ok: boolean) => {
      backdrop.remove();
      resolve(ok);
    };

    const showAsk = (problem?: string) => {
      body.innerHTML = `
        ${problem ? `<p class="modal-error">${escapeHtml(problem)}</p>` : ""}
        <p class="modal-summary">Cutting out the background of ${NAMES[target]} uses a small AI model that runs on this PC. It isn't part of Flash Video yet.</p>
        <p class="modal-note">Download it now? It is about ${megabytes} MB (the model, and ONNX Runtime, the free program from Microsoft that runs it), is checked
          before it is used, and is saved inside Flash Video's own folder, so uninstalling Flash Video removes it too. Nothing you edit is sent anywhere.</p>`;
      footer.innerHTML = `
        <button class="btn" data-action="later">Not now</button>
        <button class="btn btn-primary" data-action="download">${problem ? "Try again" : "Download"}</button>`;
      query(footer, '[data-action="later"]').addEventListener("click", () => finish(false));
      query(footer, '[data-action="download"]').addEventListener("click", () => void download());
    };

    const download = async () => {
      body.innerHTML = `
        <p class="modal-summary" data-role="stage">Starting...</p>
        <div class="progress"><div class="progress-bar" data-role="bar"></div></div>
        <p class="modal-note" data-role="detail"></p>`;
      footer.innerHTML = `<button class="btn" data-action="cancel">Cancel</button>`;
      query(footer, '[data-action="cancel"]').addEventListener("click", () => {
        void invoke("cutout_install_cancel");
        query<HTMLButtonElement>(footer, '[data-action="cancel"]').disabled = true;
      });

      const stage = query(body, '[data-role="stage"]');
      const bar = query(body, '[data-role="bar"]');
      const detail = query(body, '[data-role="detail"]');
      let unlisten = () => {};
      try {
        unlisten = await listen<{ what: string; done: number; total: number }>("cutout-install", ({ payload }) => {
          stage.textContent = `Downloading ${payload.what}...`;
          bar.style.width = payload.total > 0 ? `${(payload.done / payload.total) * 100}%` : "0";
          detail.textContent = payload.total > 0 ? `${formatBytes(payload.done)} of ${formatBytes(payload.total)}` : formatBytes(payload.done);
        });
        await invoke("cutout_install", { target });
        unlisten();
        showToast("The AI files are ready.");
        finish(true);
      } catch (error) {
        unlisten();
        const message = String(error);
        showAsk(message.includes("cancelled") ? undefined : message);
      }
    };

    showAsk();
  });
}
