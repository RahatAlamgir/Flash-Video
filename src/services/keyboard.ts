import { redo, undo } from "../state/history";
import { getState } from "../state/store";
import { totalDuration } from "../state/timelineMath";
import { deleteSelectedClip, splitAtPlayhead } from "./editor";
import { toggleKeyframeAtPlayhead } from "./keyframes";
import { seek, togglePlay } from "./playback";

/**
 * Keyboard shortcuts: Space play/pause, S split, K add/remove a keyframe at the playhead, Delete remove clip, Home/End jump,
 * Ctrl+Z undo, Ctrl+Y (or Ctrl+Shift+Z) redo.
 * Inside a text box the keys keep their normal meaning (Ctrl+Z undoes your typing there).
 */
export function initKeyboard(): void {
  window.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement | null;
    const typing = target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
    if (typing || document.querySelector(".modal-backdrop")) return;

    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if (key === "y" || (key === "z" && event.shiftKey)) {
        event.preventDefault();
        redo();
      }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    switch (event.key) {
      case " ":
        event.preventDefault();
        togglePlay();
        break;
      case "s":
      case "S":
        splitAtPlayhead();
        break;
      case "k":
      case "K":
        toggleKeyframeAtPlayhead();
        break;
      case "Delete":
      case "Backspace":
        deleteSelectedClip();
        break;
      case "Home":
        seek(0);
        break;
      case "End":
        seek(totalDuration(getState().clips));
        break;
    }
  });
}
