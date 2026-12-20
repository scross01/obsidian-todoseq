import type { Menu } from 'obsidian';

/**
 * Show a menu at a mouse event. Obsidian's `Menu` exposes `showAtMouseEvent`
 * on some platforms/versions only, so fall back to the event coordinates.
 */
export function showMenuAtMouseEvent(menu: Menu, evt: MouseEvent): void {
  const maybeShowAtMouseEvent = (
    menu as unknown as { showAtMouseEvent?: (e: MouseEvent) => void }
  ).showAtMouseEvent;
  if (typeof maybeShowAtMouseEvent === 'function') {
    maybeShowAtMouseEvent.call(menu, evt);
  } else {
    menu.showAtPosition({ x: evt.clientX, y: evt.clientY });
  }
}
