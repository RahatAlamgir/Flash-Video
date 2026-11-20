import { query } from "../utils/dom";

export interface LayoutSlots {
  toolbar: HTMLElement;
  media: HTMLElement;
  preview: HTMLElement;
  properties: HTMLElement;
  timeline: HTMLElement;
}

/** Builds the empty frame: toolbar on top, media | preview | properties in the middle, timeline at the bottom. */
export function buildLayout(root: HTMLElement): LayoutSlots {
  root.innerHTML = `
    <div class="app">
      <header class="toolbar" data-slot="toolbar"></header>
      <aside class="panel media-panel" data-slot="media"></aside>
      <main class="panel preview-panel" data-slot="preview"></main>
      <aside class="panel properties-panel" data-slot="properties"></aside>
      <section class="panel timeline-panel" data-slot="timeline"></section>
    </div>
    <div class="drop-overlay"><div class="drop-overlay-box">Drop MP4 files to import</div></div>
  `;
  return {
    toolbar: query(root, '[data-slot="toolbar"]'),
    media: query(root, '[data-slot="media"]'),
    preview: query(root, '[data-slot="preview"]'),
    properties: query(root, '[data-slot="properties"]'),
    timeline: query(root, '[data-slot="timeline"]'),
  };
}
