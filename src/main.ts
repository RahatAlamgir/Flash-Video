import "./styles/index.css";
import { ensureFfmpeg } from "./components/ffmpegSetup";
import { mountMediaPanel } from "./components/mediaPanel";
import { mountPreview } from "./components/preview";
import { mountProperties } from "./components/properties";
import { mountTimeline } from "./components/timeline";
import { mountToolbar } from "./components/toolbar";
import { initFileDrop } from "./services/dragDrop";
import { listGpuEncoders } from "./services/exporter";
import { initKeyboard } from "./services/keyboard";
import { initHistory } from "./state/history";
import { buildLayout } from "./ui/layout";
import { showToast } from "./ui/toast";
import { query } from "./utils/dom";

const slots = buildLayout(query(document.body, "#app"));

mountToolbar(slots.toolbar);
mountMediaPanel(slots.media);
mountPreview(slots.preview);
mountProperties(slots.properties);
mountTimeline(slots.timeline);
initHistory(); // undo / redo (Ctrl+Z, Ctrl+Y), 20 steps
initKeyboard();
// Right-click opens this app's own menus, not the browser's (Reload, Inspect...). Text boxes keep
// the normal menu so copy and paste still work.
window.addEventListener("contextmenu", (event) => {
  if (!(event.target as HTMLElement).closest("input, textarea, [contenteditable]")) event.preventDefault();
});
// No FFmpeg on this PC? Offer to download it (into the app's own folder) right away.
void ensureFfmpeg();
// Test the graphics-card encoders in the background so the Export window opens instantly.
void listGpuEncoders();
initFileDrop().catch(() => showToast("Drag and drop is not available.", "error"));
