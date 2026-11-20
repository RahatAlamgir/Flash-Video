/** Small inline SVG icons (stroke style). */
function icon(paths: string, size = 16): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export const icons = {
  import: icon('<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 19h16"/>'),
  plus: icon('<path d="M12 5v14"/><path d="M5 12h14"/>'),
  play: icon('<path d="M7 4v16l13-8z" fill="currentColor"/>', 18),
  pause: icon('<path d="M7 4h4v16H7z M13 4h4v16h-4z" fill="currentColor"/>', 18),
  skipBack: icon('<path d="M6 5v14"/><path d="M19 5 9 12l10 7z" fill="currentColor"/>', 18),
  skipForward: icon('<path d="M18 5v14"/><path d="m5 5 10 7-10 7z" fill="currentColor"/>', 18),
  scissors: icon(
    '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88"/><path d="M14.47 14.48 20 20"/><path d="M8.12 8.12 12 12"/>',
  ),
  trash: icon(
    '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m6 6 1 14h10l1-14"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  ),
  close: icon('<path d="M6 6l12 12"/><path d="M18 6 6 18"/>', 14),
  film: icon(
    '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18"/><path d="M17 3v18"/><path d="M3 8h4"/><path d="M3 16h4"/><path d="M17 8h4"/><path d="M17 16h4"/>',
    28,
  ),
  canvas: icon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h2"/><path d="M15 15h2"/>'),
  chevronDown: icon('<path d="m6 9 6 6 6-6"/>', 14),
  grid: icon(
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  ),
  list: icon('<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>'),
  alignLeft: icon('<path d="M4 6h16"/><path d="M4 12h10"/><path d="M4 18h13"/>'),
  alignCenter: icon('<path d="M4 6h16"/><path d="M7 12h10"/><path d="M5.5 18h13"/>'),
  alignRight: icon('<path d="M4 6h16"/><path d="M10 12h10"/><path d="M7 18h13"/>'),
  sound: icon('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>'),
  shape: icon('<rect x="3" y="11" width="9" height="9" rx="1"/><circle cx="16" cy="8" r="5"/>'),
  text: icon('<path d="M4 7V5h16v2"/><path d="M12 5v14"/><path d="M9 19h6"/>'),
  image: icon(
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/>',
  ),
  export: icon('<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M4 19h16"/>'),
  zoomIn: icon('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/><path d="M11 8v6"/><path d="M8 11h6"/>'),
  zoomOut: icon('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/><path d="M8 11h6"/>'),
};
