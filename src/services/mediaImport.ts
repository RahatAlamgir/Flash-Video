import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { MAX_OVERLAY_SECONDS } from "../overlay/defaults";
import { getState } from "../state/store";
import { showToast } from "../ui/toast";
import type { MediaAsset } from "../types";
import { addAsset } from "./editor";
import { loadVisuals } from "./mediaVisuals";

/** Videos: only MP4 for now. Pictures: the common formats. */
const VIDEO_EXTENSIONS = ["mp4"];
const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "bmp", "gif"];
const SUPPORTED_EXTENSIONS = [...VIDEO_EXTENSIONS, ...IMAGE_EXTENSIONS];

interface FileInfo {
  size: number;
  /** Does the file have a sound track? */
  hasAudio: boolean;
}

/** Open the file picker and import whatever the user chooses. */
export async function pickAndImport(): Promise<void> {
  const selected = await open({
    multiple: true,
    filters: [
      { name: "Videos and pictures", extensions: SUPPORTED_EXTENSIONS },
      { name: "MP4 video", extensions: VIDEO_EXTENSIONS },
      { name: "Pictures", extensions: IMAGE_EXTENSIONS },
    ],
  });
  if (!selected) return;
  await importPaths(Array.isArray(selected) ? selected : [selected]);
}

/** Import files by path (from the picker or a drag and drop). */
export async function importPaths(paths: string[]): Promise<void> {
  const supported = paths.filter((p) => SUPPORTED_EXTENSIONS.includes(extensionOf(p)));
  const skipped = paths.length - supported.length;
  if (skipped > 0) showToast(`${skipped} file(s) skipped. Use MP4 videos or PNG/JPG/WEBP/BMP/GIF pictures.`, "error");

  for (const path of supported) {
    if (getState().assets.some((a) => a.path === path)) {
      showToast(`${fileNameOf(path)} is already imported.`);
      continue;
    }
    try {
      const asset = await buildAsset(path);
      addAsset(asset);
      loadVisuals(asset); // the film strip and waveform for the timeline are made in the background
    } catch (error) {
      showToast(`Could not import ${fileNameOf(path)}: ${errorMessage(error)}`, "error");
    }
  }
}

async function buildAsset(path: string): Promise<MediaAsset> {
  const url = convertFileSrc(path);
  const isImage = IMAGE_EXTENSIONS.includes(extensionOf(path));
  const [meta, info] = await Promise.all([
    isImage ? probeImage(url) : probeVideo(url),
    invoke<FileInfo>("file_info", { path }),
  ]);
  return {
    id: crypto.randomUUID(),
    kind: isImage ? "image" : "video",
    hasAudio: !isImage && info.hasAudio,
    name: fileNameOf(path),
    path,
    url,
    duration: meta.duration,
    width: meta.width,
    height: meta.height,
    size: info.size,
  };
}

/** Read a picture's size. Pictures have no length of their own, so they get a very long one. */
function probeImage(url: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () =>
      resolve({ duration: MAX_OVERLAY_SECONDS, width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("the file could not be read as a picture"));
    image.src = url;
  });
}

/** Read length and resolution by loading the file's header in a hidden player. */
function probeVideo(url: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.muted = true;

    const release = () => {
      probe.removeAttribute("src");
      probe.load();
    };
    probe.onloadedmetadata = () => {
      const result = { duration: probe.duration, width: probe.videoWidth, height: probe.videoHeight };
      release();
      if (!Number.isFinite(result.duration) || result.duration <= 0) reject(new Error("unknown length"));
      else resolve(result);
    };
    probe.onerror = () => {
      release();
      reject(new Error("the file could not be read as MP4 video"));
    };
    probe.src = url;
  });
}

function extensionOf(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot < 0 ? "" : path.slice(dot + 1).toLowerCase();
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
