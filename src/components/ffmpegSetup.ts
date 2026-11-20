import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { checkFfmpeg } from "../services/exporter";
import { loadVisuals } from "../services/mediaVisuals";
import { getState, setState } from "../state/store";
import { showToast } from "../ui/toast";
import { escapeHtml, query } from "../utils/dom";
import { formatBytes } from "../utils/format";

/**
 * FFmpeg does the heavy lifting (reading video details, the timeline pictures, exporting). If this PC
 * has none, ask the user, then download it into the app's own folder (so uninstalling the app removes it).
 */

interface DownloadProgress {
  stage: "download" | "verify" | "unpack";
  done: number;
  total: number;
}

/** True when FFmpeg is available (found, or just downloaded). False if the user said no or it failed. */
export async function ensureFfmpeg(): Promise<boolean> {
  try {
    await checkFfmpeg();
    return true;
  } catch {
    return askAndDownload();
  }
}

/** Videos imported before FFmpeg was there have no sound info or timeline pictures yet: fill them in. */
async function refreshImportedVideos(): Promise<void> {
  const { assets } = getState();
  const updated = await Promise.all(
    assets.map(async (asset) => {
      if (asset.kind !== "video") return asset;
      try {
        const info = await invoke<{ hasAudio: boolean }>("file_info", { path: asset.path });
        return { ...asset, hasAudio: info.hasAudio };
      } catch {
        return asset;
      }
    }),
  );
  // (the list may have changed while we were asking: only touch the assets that are still there)
  setState({ assets: getState().assets.map((a) => updated.find((u) => u.id === a.id) ?? a) });
  updated.forEach(loadVisuals);
}

function askAndDownload(): Promise<boolean> {
  if (document.querySelector(".ffmpeg-setup")) return Promise.resolve(false);

  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop ffmpeg-setup";
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-label="FFmpeg is needed">
        <div class="modal-header"><h2>FFmpeg is needed</h2></div>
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
    const buttons = (html: string) => {
      footer.innerHTML = html;
    };

    const showAsk = (problem?: string) => {
      body.innerHTML = `
        ${problem ? `<p class="modal-error">${escapeHtml(problem)}</p>` : ""}
        <p class="modal-summary">Flash Video needs a free tool called FFmpeg to read videos and export them, and it isn't on this PC.</p>
        <p class="modal-note">Download it now? It is about 80 MB, comes from gyan.dev (the build most people use), and is checked before
          it is used. It is saved inside Flash Video's own folder, so uninstalling Flash Video removes it too.</p>`;
      buttons(`
        <button class="btn" data-action="later">Not now</button>
        <button class="btn btn-primary" data-action="download">${problem ? "Try again" : "Download"}</button>`);
      query(footer, '[data-action="later"]').addEventListener("click", () => finish(false));
      query(footer, '[data-action="download"]').addEventListener("click", () => void download());
    };

    const download = async () => {
      body.innerHTML = `
        <p class="modal-summary" data-role="stage">Starting...</p>
        <div class="progress"><div class="progress-bar" data-role="bar"></div></div>
        <p class="modal-note" data-role="detail"></p>`;
      buttons(`<button class="btn" data-action="cancel">Cancel</button>`);
      query(footer, '[data-action="cancel"]').addEventListener("click", () => {
        void invoke("ffmpeg_download_cancel");
        query<HTMLButtonElement>(footer, '[data-action="cancel"]').disabled = true;
      });

      const stage = query(body, '[data-role="stage"]');
      const bar = query(body, '[data-role="bar"]');
      const detail = query(body, '[data-role="detail"]');
      let unlisten = () => {};
      try {
        unlisten = await listen<DownloadProgress>("ffmpeg-download", ({ payload }) => {
          if (payload.stage === "download") {
            stage.textContent = "Downloading FFmpeg...";
            bar.style.width = payload.total > 0 ? `${(payload.done / payload.total) * 100}%` : "0";
            detail.textContent =
              payload.total > 0 ? `${formatBytes(payload.done)} of ${formatBytes(payload.total)}` : formatBytes(payload.done);
          } else if (payload.stage === "verify") {
            stage.textContent = "Checking the download...";
            bar.style.width = "100%";
          } else {
            stage.textContent = "Setting it up...";
          }
        });
        await invoke<string>("ffmpeg_download");
        unlisten();
        showToast("FFmpeg is ready.");
        finish(true);
        void refreshImportedVideos();
      } catch (error) {
        unlisten();
        const message = String(error);
        showAsk(
          message.includes("cancelled")
            ? undefined
            : `${message} You can also install it yourself with: winget install Gyan.FFmpeg`,
        );
      }
    };

    showAsk();
  });
}
