---
name: TODOseq
description: Obsidian plugin UI design system. Theme-native Operate surface; docs brand lives in docs/DESIGN.md.
---

# Design System: TODOseq (plugin UI)

<!-- impeccable:design-map -->
Name: TODOseq
North Star: "Theme-native Operate"
Rules:
- The Two-World Rule. Never port docs brand chrome into the plugin.
- The Theme-Variable Rule. Prefer an Obsidian variable over a literal; use safe fallbacks only where a variable may be absent.
- The No-Second-Accent Rule. Accent in plugin chrome is `--interactive-accent`.
- The No-Hardcoded-Brand Rule. No Journal Violet, no `#6D28D9` / `#7C3AED` brand pair, no `--ts-*` in plugin styles or view chrome.
- The Inherit-Type Rule. Never override theme font stacks.
Don't:
- Don't invent a brand-colored search pill or floating glass filter UI
- Don't hardcode Journal Violet or any `--ts-*` docs token in plugin CSS.
- Don't paint task UI with fixed marketing hexes for TODO/DOING/DONE.
- Don't invent non-Obsidian search/filter chrome or web-app card shells inside the panel.
- Don't break mobile: no hover-only affordances, no tiny targets, no desktop-only overlays without `.is-mobile` handling.
- Don't restyle native editor chrome beyond task keyword/date decorations.
- Don't apply docs-site composition rules (CTA hierarchy, media lift, Inter display type) to plugin UI.
Do:
- Do style everything with Obsidian theme variables and component classes first; add TODOseq-specific CSS only for task semantics the shell does not provide.
- Do keep search consistent with Obsidian search UX (input classes, clear, match case, suggestions, history, saved searches).
- Do keep context menus on the intentional `BaseDialog` shell, styled as Obsidian `.menu` (icons, keyboard nav, mobile long-press).
- Do preserve theme under custom themes and light/dark — including accent, tags, hover, and focus.
- Do prioritize scanability and performance in the Task List (density, virtualization-friendly rows, no heavy shadows).
- Do test desktop and mobile (`.is-mobile`) behaviors for any new interactive chrome.
Components (5): Search (Obsidian-consistent), Task list rows, Context menus, Embedded task lists, Settings & dialogs
Map: styles.css
Map: docs/DESIGN.md
Map: docs/
Full: DESIGN.full.md (read a section when you need its detail)

## Colors

Palette character: **theme-owned**. TODOseq defines no fixed brand palette inside Obsidian; colors resolve from the active theme. Frontmatter omits fixed color tokens on purpose because fixed values would contradict theme inheritance.

### Authority variables

| Role | Obsidian variable | TODOseq use |
| --- | --- | --- |
| Primary ink | `--text-normal` | Task text, titles, labels |
| Secondary and faint ink | `--text-muted`, `--text-faint` | Paths, dates, meta, quiet labels |
| Accent ink | `--text-accent` (fallback `--interactive-accent`) | Keywords, accent text |
| Interactive accent | `--interactive-accent` (fallback `#7f6df2`) | Focus rings, hover washes, checkbox tint, priority B |
| On-accent ink | `--text-on-accent` | Filled priority badges |
| Links | `--link-color` | In-text task links |
| Surfaces | `--background-primary`, `--background-secondary` | Panel, drag overlay, embedded well |
| State fills | `--background-modifier-hover`, `--background-modifier-active`, `--background-modifier-selection` | Hover, pressed, selection |
| Borders and focus | `--background-modifier-border`, `--background-modifier-border-focus` | Hairlines, focus outlines |
| Semantic | `--color-red`, `--color-orange`, `--color-green`, `--error-color`, `--text-warning` | Overdue, today and soon dates; priority A; validation |
| Tags | `--tag-background`, `--tag-color`, `--tag-radius`, `--tag-*` | Full native Obsidian tag chip styling |

### Task color mapping

- **State keywords:** bold accent mixed 80/20 toward `--text-normal` (`--text-accent`, fallback `--interactive-accent`), with hover underline and `--background-modifier-hover`. Completed keywords blend 55% accent into `--background-primary`; archived keywords blend 40%. Embedded-list keywords stay `--text-normal` (completed uses the completed ink) because that surface reports tasks instead of capturing them.
- **Priority badges:** A uses `--color-red`; B uses `--interactive-accent`; C uses `--background-modifier-border` with `--text-muted`. Completed rows replace the fill with a neutral muted chip; archived rows use `--background-primary` with `--text-faint` and an inset border.
- **Date rails:** 3px left border plus low-alpha `color-mix` fill. Overdue is red, today orange, soon green, and closed muted; `LATER` and default dates use accent-based fill. Only the date value carries status color.
- **Completion depth:** completed title ink is `--text-muted` blended 55% into `--background-primary` with line-through; archived title ink uses 40%. The strike and quieter ink carry the recede cue; do not use opacity on task text. Completed meta dims to 0.75 opacity.
- **Active checkbox tint:** `color-mix` of `--interactive-accent` at 33%.

### Named Rules

**The Two-World Rule.** Never port docs brand chrome into the plugin. Inside Obsidian, accent is always the user's theme (`--interactive-accent`).

**The Theme-Variable Rule.** Plugin CSS references Obsidian variables (with safe fallbacks only where a variable may be absent). Never inject Journal Violet or docs `--ts-*` tokens into `styles.css`.

**The No-Second-Accent Rule.** Accent in plugin chrome is `--interactive-accent`. Keyword color follows the theme; it is not a fixed TODO/DOING/DONE marketing palette.

**The No-Hardcoded-Brand Rule.** No Journal Violet, no `#6D28D9` / `#7C3AED` brand pair, no `--ts-*` in plugin styles or view chrome.

## Typography

**Font authority:** the active Obsidian theme supplies `--font-text`, `--font-text-size`, `--font-ui-small`, `--font-ui-smaller`, `--font-smallest`, `--font-monospace` (fallback `--font-mono`), and weights `--font-normal`, `--font-medium`, `--font-semibold`, `--font-bold`. Do not load Inter or another face in plugin UI.

**Character:** editor-adjacent list density. Task body uses editor text metrics; toolbar, meta, and settings use UI and small sizes; keywords stay bold and slightly smaller than body so they read as state tokens, not headings.

### Hierarchy

- **Task title:** `--font-text` / `--font-text-size`, line-height `--line-height-tight` (fallback 1.4). Panel rows use 0.9em; main-tab rows use 1em. Completed and archived titles recede with the ink washes and line-through.
- **State keyword:** `--font-bold`. Panel keywords track task text at 0.9em of theme text size; main-tab and editor live-preview keywords use 0.9em of their surrounding task or heading text; source mode keeps inherited size.
- **Date and task meta:** labels use `--font-normal` at 0.75 opacity; status values use `--font-medium`; file info and dates use `--font-ui-small` or `--font-ui-smaller`; subtask counts and source chips use `--font-monospace`.
- **Priority badge:** `--font-medium` at 0.7em, line-height 1.4.
- **Empty state:** title `--font-bold` at 1rem; subtitle 0.875rem, line-height 1.45, `--text-muted`.
- **Settings messages:** 0.7rem; error, warning, and info use theme semantic colors.

### Named Rules

**The Inherit-Type Rule.** Never override theme font stacks. Size and weight may be tuned; family does not change.

## Components

### Search (Obsidian-consistent)

**Character:** a first-class Operate surface that feels like Obsidian search, never a custom web filter bar.

- **Anatomy and color roles:** reuse Obsidian `search-input-container`, `global-search-input-container`, and `search-input-clear-button` classes so input, focus, and clear affordances follow the theme. Use a visible or `sr-only` label and `aria-label` on icon-only controls (clear, save search, match case, options).
- **Controls:** icon buttons sit inside or immediately next to the input; tooltips use Obsidian `setTooltip`.
- **Suggestions:** the dropdown sits under the field at `--layer-menu`; group options, history, and saved searches like Obsidian search suggest; hovered and selected rows use `--background-modifier-hover`; long titles truncate.
- **Saved searches and history:** bookmark affordance; apply, edit, and delete saved searches without leaving the panel; row actions reveal on hover or keyboard selection (`opacity 0.1s ease`).
- **Behavior and feedback:** debounced filter (~250ms); Enter applies immediately; mobile keyboard `search` event supported; results count (`N of M tasks`); invalid queries show a short inline error without restyling the panel.
- **States:** theme focus outline (`--background-modifier-border-focus` or accent); no brand-filled search pill, glass filter panel, or custom disabled shell.

### Task list rows

**Character:** dense, scanable, editor-adjacent rows with theme-native controls.

- **Shape and layout:** relative row with `--size-2-1` vertical padding and `--size-2-2` left inset; `--radius-s`; hover fill sits on an inset `::before` layer; a 1px `--background-modifier-border` separator is inset by `--radius-s`; `content-visibility: auto` keeps long lists performance-friendly.
- **Hover, focus, active:** hover `--background-modifier-hover` (100ms ease); controls use 2px `--background-modifier-border-focus`; keyword focus uses 2px `--interactive-accent` (fallback `#7f6df2`), 2px offset, and a 20% accent ring. Active checkbox tint is 33% accent.
- **Row contents:** checkbox, clickable keyword, priority badge, tags with full `--tag-*` styling, date rails, and muted path/source meta; source chip uses mono at 0.65 opacity.
- **Completed and archived:** title and keyword use the 55%/40% washes and line-through; priority badges become neutral on completed rows and hollow faint chips on archived rows; completed meta dims to 0.75 opacity.
- **Empty state:** dashed `--background-modifier-border` well with `--radius-l`, a subtle `--background-secondary` wash, 1rem bold title, and 0.875rem muted subtitle.

### Context menus

**Character:** intentional `BaseDialog` shell painted as an Obsidian `.menu`, not a web-app card. Keep the shell instead of migrating to Obsidian's `Menu` API.

- **Shell and elevation:** `BaseDialog` with `.menu` / `.menu-item` visual language, theme menu surface, 1px `--background-modifier-border`, `--radius-m`, and `--shadow-l`. Keep one menu open at a time; Escape closes, arrows and Enter select.
- **Rows:** icon plus label rows; priority and scheduled-date shortcut rows are icon-only by design and carry `aria-label`, tooltip, position, and label reinforcement so color is never the only carrier. Date shortcuts run Today, Tomorrow, Next week, weekend, clear, then a full date picker submenu or dialog.
- **Priority colors:** A `--color-red`, B `--interactive-accent`, C and none `--text-faint`; selected and active buttons use `--background-modifier-hover` with an inset 1.5px accent ring.
- **Keyboard and mobile:** hover uses `--background-modifier-hover`; `:focus-visible` rows use 2px `--interactive-accent` with -2px offset; `.is-focused` matches keyboard selection; mobile long-press opens the same menu with larger hit targets under `.is-mobile`.

### Embedded task lists

**Character:** a code-block sibling that reports tasks inside a note, never a floating brand card.

- **Container and header:** `--background-secondary` well with 1px `--background-modifier-border` and `--code-radius`; reading-view vertical margin `--size-4-4`; header chips use `--background-modifier-selection` and mono 0.68rem, with normal text for the query chip and muted text for sort/completed/future/limit.
- **Rows:** `--size-2-3` by `--size-4-2` padding and `--radius-s`; hover `--background-modifier-hover`, active `--background-modifier-active`; 16px checkbox with 33% accent tint; monospaced 0.9rem keyword stays `--text-normal` (completed uses the 55% muted wash); 0.95rem title truncates; completed rows strike and mute.
- **Date rails:** 3px left rail plus 5% low-alpha fill for overdue red, today orange, soon green, and later accent.
- **Feedback and states:** updated rows flash `--background-modifier-selection` with `task-update` 0.5s ease; collapse chevrons rotate 90deg over 0.15s ease-out; expanded content fades in with `todoseqFadeIn` 0.15s ease-out; error blocks use `--background-modifier-error` and `--text-error`; truncation footer is muted, italic, 0.8rem.
- **Responsive:** at `768px` and below hide file info; at `480px` and below dynamic mode switches to a wrap layout and stacks file and date rows; `.is-mobile` suppresses callouts and text selection and shows a pressed accent outline.

### Settings & dialogs

**Character:** native Obsidian Setting API rows and modal chrome; TODOseq adds validation language, not a second card system.

- **Rows and controls:** Setting API rows, toggles, textareas, and inputs stay native; names and descriptions use theme ink and UI sizes.
- **Validation:** invalid inputs get a 2px `--error-color` border; messages render at 0.7rem — `--error-color` for errors, `--text-warning` for warnings, `--text-muted` for info.
- **Dialogs:** saved-search, archive, and date-picker dialogs inherit theme modal chrome and use `--shadow-l`; never apply docs cards or marketing chrome.
- **Focus and narrow panes:** focus uses the theme focus border or accent outline; on narrow panes, controls keep Obsidian's native stacking and remain reachable on mobile.
