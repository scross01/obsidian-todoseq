import { Notice, setIcon, setTooltip } from 'obsidian';
import type { DependencyMarker } from '../components/dependency-marker';

/** The row class a marker kind owns. */
export function dependencyMarkerClass(marker: DependencyMarker): string {
  return marker.kind === 'blocked'
    ? 'todoseq-task-blocked-icon'
    : 'todoseq-dependency-issue-icon';
}

/**
 * Configure a marker glyph in place: a diagnostic triangle for an issue, or a
 * lock button that explains the blocking reasons. Reconfiguring an existing
 * node is supported (the Task List reuses its glyph between updates).
 */
export function configureDependencyMarkerIcon(
  icon: HTMLElement,
  marker: DependencyMarker,
): void {
  icon.onclick = null;
  icon.onkeydown = null;

  if (marker.kind === 'issue') {
    setIcon(icon, 'alert-triangle');
    icon.removeAttribute('tabindex');
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', marker.label);
    setTooltip(icon, marker.label);
    return;
  }

  setIcon(icon, 'lock');
  setTooltip(icon, marker.label);
  icon.setAttribute('aria-label', marker.label);
  icon.setAttribute('role', 'button');
  icon.setAttribute('tabindex', '0');
  const showDetails = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    new Notice(marker.details || marker.label, 8000);
  };
  icon.onclick = showDetails;
  icon.onkeydown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') showDetails(event);
  };
}

/** Create and configure a marker glyph. */
export function buildDependencyMarkerIcon(
  marker: DependencyMarker,
): HTMLElement {
  const icon = createSpan({ cls: dependencyMarkerClass(marker) });
  configureDependencyMarkerIcon(icon, marker);
  return icon;
}
