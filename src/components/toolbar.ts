import { addShapeClip, addTextClip } from "../services/overlayEditor";
import { getState, subscribe } from "../state/store";
import { icons } from "../ui/icons";
import { query } from "../utils/dom";
import { mountCanvasMenu } from "./canvasMenu";
import { openExportDialog } from "./exportDialog";

/**
 * The bar across the top. Importing lives in the Media panel, splitting in the Timeline (and the
 * S key), and deleting is the Delete key or the bin in the Timeline, so none of them are repeated here.
 */
export function mountToolbar(root: HTMLElement): void {
  root.innerHTML = `
    <div class="brand">${icons.logo}<span>Flash Video</span></div>
    <div class="toolbar-group">
      <div data-role="canvas-menu"></div>
      <span class="toolbar-divider"></span>
      <button class="btn" data-action="text" title="Add text to the video">${icons.text}<span>Text</span></button>
      <button class="btn" data-action="shape" title="Add a shape (rectangle, ellipse, star...)">${icons.shape}<span>Shape</span></button>
    </div>
    <div class="toolbar-spacer"></div>
    <button class="btn btn-primary" data-action="export" title="Export the timeline to a video file">${icons.export}<span>Export</span></button>
  `;

  mountCanvasMenu(query(root, '[data-role="canvas-menu"]'));

  const exportBtn = query<HTMLButtonElement>(root, '[data-action="export"]');
  exportBtn.addEventListener("click", () => void openExportDialog());
  query(root, '[data-action="text"]').addEventListener("click", addTextClip);
  query(root, '[data-action="shape"]').addEventListener("click", addShapeClip);

  const refresh = () => {
    exportBtn.disabled = getState().clips.length === 0;
  };
  subscribe(["clips"], refresh);
  refresh();
}
