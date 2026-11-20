/**
 * Makes every block of the Properties panel (anything with a `.prop-section` and an <h3> title)
 * collapsible. Click the title (or press Enter / Space on it) to minimize or expand.
 * Which blocks are minimized is remembered, by title, even when you select another clip.
 * A block with `data-collapse="open"` or `"closed"` decides for itself each time it is shown (e.g. Animation
 * starts minimized when it is not in use) and is not remembered.
 */

const STORAGE_KEY = "flash-video.collapsed-sections";

function load(): Set<string> {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return new Set(saved ? (JSON.parse(saved) as string[]) : []);
  } catch {
    return new Set();
  }
}

function save(collapsed: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...collapsed]));
  } catch {
    // Remembering is only a convenience; ignore storage problems.
  }
}

const collapsed = load();

export function makeSectionsCollapsible(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>(".prop-section").forEach((section) => {
    const heading = section.querySelector<HTMLElement>(":scope > h3");
    if (!heading) return;
    const key = heading.textContent?.trim() ?? "";

    heading.setAttribute("role", "button");
    heading.tabIndex = 0;
    heading.title = "Click to minimize or expand";

    const auto = section.dataset.collapse;
    let autoCollapsed = auto === "closed";
    const apply = () => {
      const isCollapsed = auto ? autoCollapsed : collapsed.has(key);
      section.classList.toggle("is-collapsed", isCollapsed);
      heading.setAttribute("aria-expanded", String(!isCollapsed));
    };
    const toggle = () => {
      if (auto) autoCollapsed = !autoCollapsed;
      else if (collapsed.has(key)) collapsed.delete(key);
      else collapsed.add(key);
      if (!auto) save(collapsed);
      apply();
    };

    heading.addEventListener("click", toggle);
    heading.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggle();
      }
    });
    apply();
  });
}
