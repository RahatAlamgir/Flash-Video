import { getCurrentWebview } from "@tauri-apps/api/webview";
import { importPaths } from "./mediaImport";

/**
 * Lets the user drop files from Windows Explorer onto the window.
 * (Tauri handles file drops itself, so this uses its event instead of HTML drag and drop.)
 */
export async function initFileDrop(): Promise<void> {
  await getCurrentWebview().onDragDropEvent((event) => {
    const { type } = event.payload;
    if (type === "enter" || type === "over") {
      document.body.classList.add("is-dropping");
    } else if (type === "leave") {
      document.body.classList.remove("is-dropping");
    } else if (type === "drop") {
      document.body.classList.remove("is-dropping");
      void importPaths(event.payload.paths);
    }
  });
}
