import { addClipFromAsset, removeAsset, selectAsset } from "../services/editor";
import { pickAndImport } from "../services/mediaImport";
import { beginAssetDrag } from "../services/timelineDrag";
import { getState, subscribe } from "../state/store";
import type { MediaAsset } from "../types";
import { icons } from "../ui/icons";
import { clamp, escapeHtml, query } from "../utils/dom";
import { formatTime } from "../utils/format";

/** The media library: small thumbnails in a grid (default) or a compact list. */

type ViewMode = "grid" | "list";
interface ViewSettings {
  mode: ViewMode;
  /** Width of a thumbnail in the grid, in pixels. */
  size: number;
}

const STORAGE_KEY = "flash-video.media-view";
const MIN_SIZE = 56;
const MAX_SIZE = 130; // two columns at most; the list view is for one-per-row
const DEFAULT_VIEW: ViewSettings = { mode: "grid", size: 84 };

function loadView(): ViewSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<ViewSettings> | null;
    if (saved && (saved.mode === "grid" || saved.mode === "list") && typeof saved.size === "number") {
      return { mode: saved.mode, size: clamp(saved.size, MIN_SIZE, MAX_SIZE) };
    }
  } catch {
    // Remembering the view is only a convenience.
  }
  return { ...DEFAULT_VIEW };
}

function saveView(view: ViewSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(view));
  } catch {
    // ignore
  }
}

export function mountMediaPanel(root: HTMLElement): void {
  const view = loadView();

  root.innerHTML = `
    <div class="panel-header">
      <h2>Media</h2>
      <input type="range" class="slider media-size" min="${MIN_SIZE}" max="${MAX_SIZE}" step="2"
        title="Thumbnail size" aria-label="Thumbnail size" />
      <button class="icon-btn" data-action="view" title="Switch between grid and list"></button>
      <button class="icon-btn" data-action="import" title="Import videos and pictures">${icons.plus}</button>
    </div>
    <div class="panel-body media-list"></div>
  `;
  const list = query(root, ".media-list");
  const sizeSlider = query<HTMLInputElement>(root, ".media-size");
  const viewButton = query(root, '[data-action="view"]');
  query(root, '[data-action="import"]').addEventListener("click", () => void pickAndImport());

  /** Apply the view choice (grid or list, thumbnail size) without rebuilding the cards. */
  const applyView = () => {
    list.classList.toggle("is-grid", view.mode === "grid");
    list.classList.toggle("is-list", view.mode === "list");
    list.style.setProperty("--thumb", `${view.size}px`);
    sizeSlider.value = String(view.size);
    sizeSlider.hidden = view.mode === "list";
    // The button shows the view you would switch TO.
    viewButton.innerHTML = view.mode === "grid" ? icons.list : icons.grid;
    saveView(view);
  };
  viewButton.addEventListener("click", () => {
    view.mode = view.mode === "grid" ? "list" : "grid";
    applyView();
  });
  sizeSlider.addEventListener("input", () => {
    view.size = Number(sizeSlider.value);
    applyView();
  });

  // Drag a card onto the timeline to add it there.
  list.addEventListener("pointerdown", (event) => {
    const target = event.target as HTMLElement;
    const card = target.closest<HTMLElement>(".media-card");
    if (!card || target.closest("[data-action]")) return;
    const asset = getState().assets.find((a) => a.id === card.dataset.id);
    if (asset) beginAssetDrag(asset.id, asset.name, event);
  });

  list.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const card = target.closest<HTMLElement>(".media-card");
    if (!card) return;
    const id = card.dataset.id!;
    const action = target.closest<HTMLElement>("[data-action]")?.dataset.action;
    if (action === "add") addClipFromAsset(id);
    else if (action === "remove") removeAsset(id);
    else selectAsset(id);
  });
  list.addEventListener("dblclick", (event) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>(".media-card");
    if (card) addClipFromAsset(card.dataset.id!);
  });

  let renderedKey = "";
  /** What a card says while its preview copy is being made (the player can't play every format). */
  const progressText = (a: MediaAsset) =>
    a.preview === "failed" ? "Preview failed" : `Preparing preview ${Math.round(a.previewProgress * 100)}%`;

  const render = () => {
    const { assets, selectedAssetId } = getState();
    if (assets.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          ${icons.film}
          <p>No media yet</p>
          <span>Click + or drop videos, sounds and pictures anywhere in the window.</span>
        </div>`;
      return;
    }
    // Rebuild the cards only when something other than the preview's progress changed (progress ticks often).
    const key = JSON.stringify([selectedAssetId, assets.map((a) => [a.id, a.url, a.kind, a.name, a.width, a.height, a.preview])]);
    if (key === renderedKey) {
      assets.forEach((a) => {
        const badge = list.querySelector<HTMLElement>(`[data-progress-for="${a.id}"]`);
        if (badge) badge.textContent = progressText(a);
      });
      return;
    }
    renderedKey = key;
    list.innerHTML = assets
      .map((a) => {
        const length = a.kind === "image" ? "Picture" : formatTime(a.duration);
        const size = a.kind === "audio" ? "Sound" : `${a.width}×${a.height}`;
        const details = `${a.name}\n${size} · ${length}`;
        // Pictures and playable videos show a thumbnail; sounds and videos still being prepared show an icon.
        const thumb =
          a.kind === "image"
            ? `<img src="${a.url}" alt="" />`
            : a.kind === "video" && a.url
              ? `<video src="${a.url}#t=0.1" preload="metadata" muted></video>`
              : `<div class="media-thumb-icon">${a.kind === "audio" ? icons.sound : icons.film}</div>`;
        const status =
          a.preview === "ready" ? "" : `<span class="media-status${a.preview === "failed" ? " is-failed" : ""}" data-progress-for="${a.id}">${progressText(a)}</span>`;
        return `
        <div class="media-card ${a.id === selectedAssetId ? "is-selected" : ""}" data-id="${a.id}" title="${escapeHtml(details)}">
          <div class="media-thumb">
            ${thumb}
            <span class="media-duration">${length}</span>
            ${status}
          </div>
          <div class="media-info">
            <span class="media-name">${escapeHtml(a.name)}</span>
            <span class="media-meta">${size}</span>
          </div>
          <div class="media-actions">
            <button class="icon-btn" data-action="add" title="Add to timeline">${icons.plus}</button>
            <button class="icon-btn" data-action="remove" title="Remove from library">${icons.close}</button>
          </div>
        </div>`;
      })
      .join("");
  };
  subscribe(["assets", "selectedAssetId"], render);
  applyView();
  render();
}
