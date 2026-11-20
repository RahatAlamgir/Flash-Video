import { escapeHtml } from "../utils/dom";

/**
 * A right-click menu. Call `showContextMenu(x, y, items)` with the mouse position.
 * Items can be disabled, shown in red (danger), grouped with separators, and can open a submenu.
 * Closes when you click elsewhere, press Escape, scroll or resize. Arrow keys, Enter and Escape work too.
 */

export interface MenuItem {
  label?: string;
  /** Small text on the right, such as a shortcut ("Del"). */
  hint?: string;
  onSelect?: () => void;
  disabled?: boolean;
  /** Shown in red, for things like Delete. */
  danger?: boolean;
  separator?: boolean;
  /** Makes this item open a submenu. */
  children?: MenuItem[];
}

let openMenus: HTMLElement[] = [];
let cleanup: (() => void) | null = null;

export function closeContextMenu(): void {
  cleanup?.();
  cleanup = null;
  openMenus.forEach((menu) => menu.remove());
  openMenus = [];
}

export function isContextMenuOpen(): boolean {
  return openMenus.length > 0;
}

function buildMenu(items: MenuItem[], depth: number): HTMLElement {
  const menu = document.createElement("div");
  menu.className = "menu context-menu";
  menu.setAttribute("role", "menu");
  menu.dataset.depth = String(depth);

  items.forEach((item, index) => {
    if (item.separator) {
      const line = document.createElement("div");
      line.className = "menu-divider";
      menu.appendChild(line);
      return;
    }
    const row = document.createElement("button");
    row.type = "button";
    row.className = "menu-item";
    row.setAttribute("role", "menuitem");
    row.dataset.index = String(index);
    row.disabled = Boolean(item.disabled);
    if (item.danger) row.classList.add("is-danger");
    row.innerHTML = `
      <span class="menu-name">${escapeHtml(item.label ?? "")}</span>
      ${item.hint ? `<span class="menu-meta">${escapeHtml(item.hint)}</span>` : ""}
      ${item.children ? `<span class="menu-arrow">›</span>` : ""}`;
    menu.appendChild(row);
  });
  return menu;
}

/** Put `menu` at (x, y), moved if needed so it stays fully inside the window. */
function place(menu: HTMLElement, x: number, y: number, flipX?: number): void {
  document.body.appendChild(menu);
  const margin = 6;
  const rect = menu.getBoundingClientRect();
  let left = x;
  let top = y;
  if (left + rect.width > window.innerWidth - margin) {
    // a submenu flips to the other side of its parent; a main menu slides left
    left = flipX !== undefined ? flipX - rect.width : window.innerWidth - rect.width - margin;
  }
  if (top + rect.height > window.innerHeight - margin) top = window.innerHeight - rect.height - margin;
  menu.style.left = `${Math.max(margin, left)}px`;
  menu.style.top = `${Math.max(margin, top)}px`;
}

function enabledRows(menu: HTMLElement): HTMLButtonElement[] {
  return [...menu.querySelectorAll<HTMLButtonElement>(".menu-item:not(:disabled)")];
}

/** Open a right-click menu at the given screen position. */
export function showContextMenu(x: number, y: number, items: MenuItem[]): void {
  closeContextMenu();

  const closeFromDepth = (depth: number) => {
    openMenus.filter((m) => Number(m.dataset.depth) > depth).forEach((m) => m.remove());
    openMenus = openMenus.filter((m) => Number(m.dataset.depth) <= depth);
  };

  /** Wire up one menu level (and open its submenus on demand). */
  const attach = (menu: HTMLElement, level: MenuItem[], depth: number) => {
    menu.querySelectorAll<HTMLButtonElement>(".menu-item").forEach((row) => {
      const item = level[Number(row.dataset.index)];

      const openSubmenu = () => {
        closeFromDepth(depth);
        if (!item.children) return;
        const sub = buildMenu(item.children, depth + 1);
        const r = row.getBoundingClientRect();
        place(sub, r.right - 2, r.top - 6, r.left + 2);
        openMenus.push(sub);
        attach(sub, item.children, depth + 1);
      };

      row.addEventListener("pointerenter", () => {
        if (row.disabled) return;
        if (item.children) openSubmenu();
        else closeFromDepth(depth);
      });
      row.addEventListener("click", () => {
        if (row.disabled) return;
        if (item.children) {
          openSubmenu();
          return;
        }
        closeContextMenu();
        item.onSelect?.();
      });
      row.addEventListener("keydown", (event) => {
        if (event.key === "ArrowRight" && item.children) {
          event.preventDefault();
          openSubmenu();
          enabledRows(openMenus[openMenus.length - 1])[0]?.focus();
        } else if (event.key === "ArrowLeft" && depth > 0) {
          event.preventDefault();
          closeFromDepth(depth - 1);
          openMenus[depth - 1]?.querySelector<HTMLButtonElement>(".menu-item:focus, .menu-item")?.focus();
        }
      });
    });
  };

  const main = buildMenu(items, 0);
  place(main, x, y);
  openMenus.push(main);
  attach(main, items, 0);

  // Closing and keyboard handling for the whole menu stack.
  const onPointerDown = (event: PointerEvent) => {
    if (!openMenus.some((m) => m.contains(event.target as Node))) closeContextMenu();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeContextMenu();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const current = openMenus[openMenus.length - 1];
    const rows = enabledRows(current);
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (at + 1) % rows.length : (at <= 0 ? rows.length - 1 : at - 1);
    rows[next].focus();
  };
  const close = () => closeContextMenu();

  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("blur", close);
  window.addEventListener("resize", close);
  window.addEventListener("wheel", close, { passive: true });
  cleanup = () => {
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("blur", close);
    window.removeEventListener("resize", close);
    window.removeEventListener("wheel", close);
  };
}
