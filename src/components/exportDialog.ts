import { save } from "@tauri-apps/plugin-dialog";
import {
  cancelExport,
  listGpuEncoders,
  resolveSize,
  revealInFolder,
  startExport,
  type ExportFinished,
  type ExportFormat,
  type ExportProgress,
  type ExportSettings,
  type QualityChoice,
  type ResolutionChoice,
} from "../services/exporter";
import { ensureFfmpeg } from "./ffmpegSetup";
import { getState } from "../state/store";
import { totalDuration } from "../state/timelineMath";
import { icons } from "../ui/icons";
import { showToast } from "../ui/toast";
import { escapeHtml, query } from "../utils/dom";
import { formatTime } from "../utils/format";

/** The Export window: choose settings, pick a file, watch progress. */

const FORMAT_NAMES: Record<ExportFormat, string> = { mp4: "MP4 video", mkv: "Matroska video" };

export async function openExportDialog(): Promise<void> {
  if (document.querySelector(".modal-backdrop")) return;
  const { clips } = getState();
  if (clips.length === 0) return;

  // Exporting needs FFmpeg: if it's missing, offer to download it (and carry on once it's there).
  if (!(await ensureFfmpeg())) {
    showToast("Exporting needs FFmpeg.", "error");
    return;
  }
  const gpuEncoders = await listGpuEncoders();

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal" role="dialog" aria-label="Export video">
      <div class="modal-header">
        <h2>Export video</h2>
        <button class="icon-btn" data-action="close" title="Close">${icons.close}</button>
      </div>
      <div class="modal-body"></div>
      <div class="modal-footer"></div>
    </div>`;
  document.body.appendChild(backdrop);

  const body = query(backdrop, ".modal-body");
  const footer = query(backdrop, ".modal-footer");
  const closeBtn = query(backdrop, '[data-action="close"]');
  let busy = false;

  const close = () => {
    if (busy) return;
    window.removeEventListener("keydown", onKey);
    backdrop.remove();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") close();
  };
  window.addEventListener("keydown", onKey);
  closeBtn.addEventListener("click", close);

  const setBusy = (value: boolean) => {
    busy = value;
    closeBtn.toggleAttribute("disabled", value);
  };

  // ----- Step 1: choose settings -----
  // Graphics card first (faster) when this PC has a working one; the CPU is always available.
  const encoderOptions = [
    ...gpuEncoders.map((e, i) => `<option value="${escapeHtml(e.id)}"${i === 0 ? " selected" : ""}>GPU: ${escapeHtml(e.label)} (faster)</option>`),
    `<option value="cpu"${gpuEncoders.length === 0 ? " selected" : ""}>CPU: x264 (smaller files)</option>`,
  ].join("");

  const showForm = () => {
    const total = totalDuration(getState().clips);
    body.innerHTML = `
      <p class="modal-summary">${getState().clips.length} clip(s) · ${formatTime(total)} long</p>
      <label class="field"><span>Format</span>
        <select class="input" data-key="format">
          <option value="mp4">MP4 (H.264 + AAC)</option>
          <option value="mkv">MKV (H.264 + AAC)</option>
        </select></label>
      <label class="field"><span>Size</span>
        <select class="input" data-key="resolution">
          <option value="match">Same as the canvas</option>
          <option value="1080">Full HD (1080p)</option>
          <option value="720">HD (720p)</option>
          <option value="480">SD (480p)</option>
        </select></label>
      <label class="field"><span>Frame rate</span>
        <select class="input" data-key="fps">
          <option value="0">Same as the first video</option>
          <option value="24">24 fps</option>
          <option value="25">25 fps</option>
          <option value="30" selected>30 fps</option>
          <option value="50">50 fps</option>
          <option value="60">60 fps</option>
          <option value="120">120 fps</option>
        </select></label>
      <label class="field"><span>Quality</span>
        <select class="input" data-key="quality">
          <option value="high">High (large file)</option>
          <option value="balanced" selected>Balanced</option>
          <option value="small">Small file</option>
        </select></label>
      <label class="field"><span>Encoder</span>
        <select class="input" data-key="encoder">${encoderOptions}</select></label>
      <p class="modal-note" data-role="size-note"></p>`;
    footer.innerHTML = `
      <button class="btn" data-action="cancel">Cancel</button>
      <button class="btn btn-primary" data-action="export">${icons.export}<span>Export…</span></button>`;

    const read = (): ExportSettings => ({
      format: query<HTMLSelectElement>(body, '[data-key="format"]').value as ExportFormat,
      resolution: query<HTMLSelectElement>(body, '[data-key="resolution"]').value as ResolutionChoice,
      fps: Number(query<HTMLSelectElement>(body, '[data-key="fps"]').value),
      quality: query<HTMLSelectElement>(body, '[data-key="quality"]').value as QualityChoice,
      encoder: query<HTMLSelectElement>(body, '[data-key="encoder"]').value,
    });
    const updateNote = () => {
      const { width, height } = resolveSize(read().resolution);
      query(body, '[data-role="size-note"]').textContent = `Output: ${width} × ${height}. Clips are fitted inside the frame with black bars.`;
    };
    body.querySelectorAll("select").forEach((s) => s.addEventListener("change", updateNote));
    updateNote();

    query(footer, '[data-action="cancel"]').addEventListener("click", close);
    query(footer, '[data-action="export"]').addEventListener("click", () => void chooseFileAndStart(read()));
  };

  // ----- Step 2: pick the output file, then export -----
  const chooseFileAndStart = async (settings: ExportSettings) => {
    let path = await save({
      defaultPath: `Flash Video export.${settings.format}`,
      filters: [{ name: FORMAT_NAMES[settings.format], extensions: [settings.format] }],
    });
    if (!path) return;
    if (!path.toLowerCase().endsWith(`.${settings.format}`)) path += `.${settings.format}`;

    showProgress(path);
    setBusy(true);
    try {
      await startExport(settings, path, {
        onProgress: updateProgress,
        onFinished: (result) => {
          setBusy(false);
          showResult(result);
        },
      });
    } catch (error) {
      setBusy(false);
      showResult({ ok: false, cancelled: false, error: String(error), path });
    }
  };

  // ----- Step 3: progress -----
  const showProgress = (path: string) => {
    body.innerHTML = `
      <p class="modal-summary" title="${escapeHtml(path)}">Rendering to ${escapeHtml(path.split(/[\\/]/).pop() ?? path)}</p>
      <div class="progress"><div class="progress-bar" data-role="bar"></div></div>
      <p class="modal-note" data-role="progress-text">Starting…</p>`;
    footer.innerHTML = `<button class="btn" data-action="stop">Cancel export</button>`;
    query(footer, '[data-action="stop"]').addEventListener("click", () => {
      query<HTMLButtonElement>(footer, '[data-action="stop"]').disabled = true;
      void cancelExport();
    });
  };

  const updateProgress = (progress: ExportProgress) => {
    const bar = body.querySelector<HTMLElement>('[data-role="bar"]');
    const text = body.querySelector('[data-role="progress-text"]');
    if (bar) bar.style.width = `${progress.percent}%`;
    if (text) {
      const total = totalDuration(getState().clips);
      text.textContent = `${Math.round(progress.percent)}% · ${formatTime(progress.seconds)} of ${formatTime(total)}`;
    }
  };

  // ----- Step 4: result -----
  const showResult = (result: ExportFinished) => {
    if (result.ok) {
      body.innerHTML = `
        <p class="modal-summary modal-success">Export finished</p>
        <p class="modal-note modal-path">${escapeHtml(result.path)}</p>`;
      footer.innerHTML = `
        <button class="btn" data-action="close">Close</button>
        <button class="btn btn-primary" data-action="reveal">Show in folder</button>`;
      query(footer, '[data-action="reveal"]').addEventListener("click", () => void revealInFolder(result.path));
    } else if (result.cancelled) {
      body.innerHTML = `<p class="modal-summary">Export cancelled</p><p class="modal-note">The partial file was removed.</p>`;
      footer.innerHTML = `<button class="btn" data-action="close">Close</button>`;
    } else {
      body.innerHTML = `
        <p class="modal-summary modal-error">Export failed</p>
        <pre class="modal-log">${escapeHtml(result.error ?? "Unknown error")}</pre>`;
      footer.innerHTML = `
        <button class="btn" data-action="close">Close</button>
        <button class="btn" data-action="back">Back to settings</button>`;
      query(footer, '[data-action="back"]').addEventListener("click", showForm);
    }
    footer.querySelector('[data-action="close"]')?.addEventListener("click", close);
  };

  showForm();
}
