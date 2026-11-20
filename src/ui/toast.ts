let container: HTMLElement | null = null;

/** Show a short message at the bottom of the window. */
export function showToast(message: string, kind: "info" | "error" = "info"): void {
  if (!container) {
    container = document.createElement("div");
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  const toast = document.createElement("div");
  toast.className = `toast toast-${kind}`;
  toast.textContent = message;
  container.appendChild(toast);
  window.setTimeout(() => toast.classList.add("toast-hide"), 3500);
  window.setTimeout(() => toast.remove(), 3900);
}
