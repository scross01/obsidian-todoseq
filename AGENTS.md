# AGENTS.md

This file provides guidance to agents when working with code in this repository.

## IMPORTANT

- **ALWAYS** consider the performance impact of any changes and prioritise performance without sacrificing functionality
- **REMEMBER** this is an Obsidian plugin and should be treated as such, it is not a generic web app.
- **DO NOT** use Unsafe assignment of an `any` value.
- **TEST DRIVEN DEVELOPMENT** write or update unit tests before making changes to the codebase where unit test are appropriate (without significant mocking).
- **DO NOT** use `console.log` for debugging, use `console.debug` instead.
- **ALWAYS** use obsidian editor and vault APIs for file operations, do not use node.js file APIs for direct file manipulation.
- **ALWAYS** use the `TaskWriter` to write task content to files; do not use the editor or vault APIs directly. The only exceptions are inline editor-command edits in `EditorController`, block-anchor relocation (`task-block-anchor.ts`) and reference repair (`task-reference-service.ts`).

## Guidelines

- Think holistically about the problem, how do the changes fit with the rest of the plugin architecture.
- Never use hard coded keyword checks, always use the KeywordManager.
- **CHANGELOG entries are user-facing**: concise (one or two sentences) and written from the user's perspective — describe the fixed behaviour or the new capability, never the implementation (no internals like timers, frames, parsers, or refactors).
- **Detailed behaviour descriptions belong in `docs/`, not `CHANGELOG.md`**: the CHANGELOG is a summary; the full, precise description of how something behaves (edge cases, modes, settings interactions, examples) goes in the relevant `docs/` page. Every change to user-visible behaviour must update `docs/` in the same PR — and implementation plans (improve skill) must include that docs update as an explicit step.

## Notifications

- Use an Obsidian `Notice` for a user-initiated action outcome, a blocking
  failure, or a one-time run summary with an action.
- Do not use a `Notice` for typing, scanning, background validation, progress,
  or repeated refresh failures. Use an inline marker, tooltip or quiet summary
  surface instead; log recoverable failures with `console.debug`.
- Persistent state belongs in the UI, not in a toast. If a new diagnostic needs
  attention, give it a stable control or panel and keep the default quiet.

## Commit Hygiene

Never stage or commit these local-only working files:

- `plans/` — planning notes for work in progress
- `.freebuff/` — agent workspace metadata
- `.obsidian/plugins/todoseq/data.json` — local plugin state

**Markdown is not excluded by name.** `git ls-files` is the authority: a tracked
file is repo content and belongs in the commit even when its name looks like
scratch. The whole `examples/` collection is tracked and committed normally —
`examples/Test Dashboards.md`, `examples/Test Checkboxes.md` and
`examples/Task Entry Examples.md` are all shipped example content. Write a
never-commit rule about a _directory_ you can see is untracked, never about a
filename that happens to sound provisional.

Write the message to a temp file and delete it afterwards:

```bash
git add <paths>
git commit -F .git-commit-msg-tmp.txt
rm .git-commit-msg-tmp.txt
```

Do not `git push` unless the user asks.

## Build & Test

- **Build**: `npm run build`
- **Test**: `npm test`
- **Perf (node benches)**: `npm run perf:node` — report-only; artifacts in `output/perf/`
- **Perf (real Obsidian)**: `npm run perf:obsidian` — report-only, needs an Obsidian binary; `scripts/perf/README.md`
- **Format**: `npm run format` - runs prettier on all files.
- **Lint**: `npm run lint` - run format first to reduce lint errors.
- **Single test**: `npm test -- --testNamePattern="pattern"` (Jest with regex match)
- **Coverage excludes**: `src/main.ts` excluded from coverage (line 9 in jest.config.json)
- **Test console**: Tests mock console methods to reduce noise (lines 10-21 in tests/test-setup.ts)
- **Test window mock**: `tests/test-setup.ts` provides a mock `window` global (with timers) for tests running in Node.js environment; does not override jsdom's window
- **Test DOM mocks**: Use `installObsidianDomMocks()` from `tests/helpers/obsidian-dom-mock.ts` in jsdom tests — adds `createEl`, `createDiv`, `createSpan`, `instanceOf()`, and `activeDocument` to DOM prototypes
- **Test environments**: Jest config defaults to `node`; jsdom tests use `@jest-environment jsdom` pragma
- **Eslint for tests**: Some Obsidian-specific rules are disabled for tests — see `tests/**/*.ts` block in `eslint.config.js`
- **Timezone independence**: Always use local time methods (`getFullYear()`, `getMonth()`, `getDate()`) when working with dates in tests. Never use `Date.now()` or UTC dates in tests to avoid test failures in timezones ahead of UTC.

## Architecture

- **REVIEW `ARCHITECTURE.md`** to understand the architecture of this Obsidian plugin.
- **Single source of truth**: `TaskStateManager` maintains tasks; all views subscribe to changes
- **Parser lifecycle**: All parsers created in `PluginLifecycleManager` and registered with `ParserRegistry`; `VaultScanner` receives fully configured `ParserRegistry` via constructor
- **Event-driven**: `VaultScannerEvents` interface defines events; listeners stored in Map
- **Embedded lists**: `TodoseqCodeBlockProcessor` registers as markdown processor; separate from main plugin lifecycle
- **Update coordination**: `TaskUpdateCoordinator` provides single entry point for all state updates with optimistic UI updates
- **Recurrence management**: `RecurrenceCoordinator` coordinates delayed recurrence updates (50ms delay); `RecurrenceManager` handles recurrence date calculations
- **State transitions**: `TransitionParser` parses declarative state transition syntax; `TaskStateTransitionManager` manages state cycling
- **Context menus**: `TaskContextMenu` provides right-click task actions (priority, scheduled date, deadline, copy/move to today)
- **Smart dates**: `SmartDateProcessor` and `NaturalDateParser` handle auto-conversion of natural language dates (see ARCHITECTURE.md)
- **Code scanning**: `CodeCommentTaskParser` conditionally scans code files for TODO comments (see ARCHITECTURE.md)

## Critical Patterns

- **Yield to event loop**: `yieldToEventLoop()` called during vault scans to prevent UI freezing
- **Task ordering**: `taskComparator` sorts by path then line; used consistently across all views
- **Editor refresh**: `refreshVisibleEditorDecorations()` uses `requestMeasure()` + `dispatch()` + `setTimeout` sequence to force decoration updates
- **Reader view refresh**: `refreshReaderViewFormatter()` iterates leaves and calls `previewMode.rerender(true)`
- **Regex caching**: `RegexCache` utility caches compiled regex patterns to avoid repeated compilation during vault scans and searches
- **Native `instanceof` and windows**: Obsidian 1.16 makes `instanceof` match across windows only for `Node`/`UIEvent` derivatives. `File`, `Blob`, `DOMRect` and `URL` still do not, so check those against the owning window (`doc.defaultView!.File`) or duck-type. `.instanceOf()` is deprecated and lint-banned; native checks on those four classes are lint-banned too.

## Demo Content Guidelines

Applies to every demo, screenshot, GIF, and doc example — anything staged into a throwaway vault to illustrate the plugin.

These rules are enforced, not just documented: `tests/screenshot-seed-lint.test.ts` runs the linter in `scripts/screenshots/seed-lint.ts` over every seed the screenshot pipeline stages, and fails with the note name, line and fix.

- **TODOseq syntax only.** Dates belong on their own `SCHEDULED:` / `DEADLINE:` / `CLOSED:` / `STARTED:` line immediately below the task. An inline `<2026-10-01>` in the task text is _Tasks_ plugin syntax that TODOseq never parses: it renders as dead literal text that looks like a working date, so the demo appears to prove something it does not. No completion emoji either — state is carried by the keyword and the checkbox. Priorities are `[#A]`/`[#B]`/`[#C]`; checkboxes are `- [ ]` / `- [x]`.
- **Keep demos focused.** A demo should make its point in one glance, so seed only the tasks the scene is actually about. Filler rows shrink every row until the feature is unreadable and bury what the shot is for. Long lists are the exception, not the default: use volume only in search and filter demos, where having something to narrow is the whole point.
- **No H1 in example vault content.** Obsidian already renders the file name at H1 size, so an `# Title` at the top of the note just repeats it — two titles, one of them redundant, and it reads as a mistake. Start with a line or two of intro content, then use `##` sub-headings for structure.
- **Dates in seeds are relative to today** so buckets stay meaningful over time. Never hardcode a capture-day date.

## Docs Screenshot Guidelines

Applies to `docs/assets/`, which is committed, and to anyone (human or agent) touching the capture pipeline.

- **Never regenerate images as a side effect of another change.** A capture run takes minutes, rewrites 50+ committed binaries, and makes the real edit impossible to review in the diff. It is a deliberate act, never an automatic response to a stale row.
- **The staleness check is manual and informational.** `npm run docs:screenshots -- --check` reporting `STALE (plugin build changed)` means _these images may need updating_ — not _regenerate now_. Nothing runs it for you; run it yourself when you touch plugin sources, and leave the rows stale — say so in the summary rather than regenerating.
- **Never commit regenerated images without manual review.** The pipeline cannot tell a correct screenshot of a broken state from a correct screenshot of a working one — a stale capture is exactly what a passing run produces. A human must look at each changed image against its docs section before it is committed. If you have regenerated but cannot review, revert `docs/assets/` and `scripts/screenshots/manifest.json` and leave the check reporting the drift.
- **Screenshot changes are content changes.** Treat a commit that alters `docs/assets/*.png|gif` with the same care as one that alters a docs page, and say in the commit message which images changed and why.

No CI job runs `--check`. That was tried and removed: staleness still fires on
commits that change no rendered pixel, and a report on every PR trains people to
scroll past the one signal the check exists to carry. Re-adding it should mean
quieting it first — the bar is a check that stays silent unless an image is
actually wrong.

## Mobile Compatibility

- **Support desktop and mobile**: Obsidian mobile has some differnences that need to be handled correctly, and misses some node.js apis.

## Code Style

- **Obsidian Plugins Code**: Follow Obsidian Plugins Code Review guidelines.

## Integration Tests

Playwright-based E2E tests that launch a real isolated Obsidian instance via Electron, connect over CDP, and run against the actual plugin.

### Commands

- **Run all**: `npm run test:integration` (builds plugin first)
- **Skip build**: `npm run test:integration:fast`
- **Single test**: `npx playwright test --config=tests/integration/playwright.config.ts -g "test name"`
- **Linux**: set `OBSIDIAN_COMMAND` to the launch command for wrapper/sandbox installs (e.g. `OBSIDIAN_COMMAND='flatpak run md.obsidian.Obsidian' npm run test:integration`, or `OBSIDIAN_COMMAND='snap run obsidian'`); for a native binary, `OBSIDIAN_PATH=/usr/bin/obsidian` works too. On headless CI wrap with `xvfb-run -a`.

### Architecture

- **Isolation**: `--user-data-dir` points at an ephemeral `fixtures/obsidian-user-data/` directory. Vault registry (`obsidian.json`) points ONLY at the test vault.
- **Trust bypass**: `vaultTrust` is set in `obsidian.json` registry, but Obsidian 1.12+ still shows the trust dialog. The launcher (`obsidian-launcher.ts`) clicks the "Trust author and enable plugins" button.
- **Plugin loading**: Plugin is pre-enabled via `community-plugins.json` in the test vault. After trust is accepted, the plugin loads automatically.
- **Shared instance**: `globalSetup` launches one Obsidian instance; all test files reconnect via CDP (`session.ts`). `obsidian-restart` project manages its own lifecycle.
- **Between-test reset**: `test-reset.ts` closes lingering modals, restores baseline `data.json`, and triggers a vault rescan.
- **Process stdio capture**: the launcher pipes Obsidian's stdout/stderr into `test-results/obsidian-process.log` (labelled `[stdout]`/`[stderr]`) and records how the process ended — exit code, signal, or spawn failure — as a `--- ... ---` line. Consult it when Obsidian itself misbehaves: a launch that fails, a process that exits unexpectedly, or a bad `OBSIDIAN_PATH` (now ~1s with the spawn error, instead of waiting out the 60s CDP timeout). The log is truncated per launch, and lives outside the fixture dirs so `globalTeardown`'s cleanup does not delete the evidence. **It will not explain a renderer crash.** "Target page, context or browser has been closed" means the renderer died, but a killed renderer writes nothing to either stream (verified by killing one), so the log is empty for that case — the `--- ... ---` records cover the main process only.

### Critical Gotchas

- **NO keyboard shortcuts**: Never use `page.keyboard.press('Meta+...')` or `page.keyboard.type()`. All Obsidian commands must be invoked via `page.evaluate(() => app.commands.executeCommandById(...))`. Keyboard events go to the focused element and can trigger unintended Obsidian actions (e.g. theme toggle via `theme:toggle-light-dark`).
- **DOM selectors are version-specific**: Obsidian 1.12+ uses `.vertical-tab-nav-item` (NOT `.vertical-tab-list-item`) for settings sidebar tabs, with a `.vertical-tab-nav-item-title` child for the label text.
- **Editor live preview**: Task items in the editor render as native `<input type="checkbox">` inside `<div>` containers — NOT with `.task-list-item` class. Use `div:has-text('task text')` + `input[type="checkbox"]` to find them.
- **Reading mode toggle**: `leaf.openFile(file, { mode: 'preview' })` doesn't reliably open in reading mode. Use the view mode toggle button (`button[aria-label*="read"]`) or `editor:toggle-preview` command.
- **Editor content reads stale data**: `app.vault.read(file)` may return pre-edit content. Use `app.workspace.activeLeaf.view.editor.getValue()` to read the live editor buffer.
- **Theme locking**: Write `appearance.json` with `{"theme": "obsidian"}` in the test vault's `.obsidian/` to prevent light/dark toggling during tests.
- **Window resize**: Use `page.evaluate(() => require('electron').remote.getCurrentWindow().setSize(1400, 900))` to resize the actual Electron window. `page.setViewportSize()` only changes the web content area.
- **Strict mode violations**: Multiple `.markdown-source-view` or `.markdown-preview-section` elements may exist from previous file opens. Scope to `.workspace-leaf.mod-active` or use `.first()`.
- **Modal interception**: Lingering modals and dropdowns (e.g. `.todoseq-dropdown.show`) can intercept pointer events. Close them in `resetVaultState` or before clicking.

### Live Debugging via CDP

Connect Playwright to a running test Obsidian instance:

```typescript
const browser = await chromium.connectOverCDP('http://127.0.0.1:9334');
const page = browser.contexts()[0].pages()[0];

// Inspect DOM
const info = await page.evaluate(() => {
  const modal = document.querySelector('.modal');
  const tabs = modal?.querySelectorAll('.vertical-tab-nav-item');
  return Array.from(tabs ?? []).map((t) => t.textContent?.trim());
});

// Run Obsidian commands
await page.evaluate(() => {
  app.commands.executeCommandById('app:open-settings');
});

// Check plugin state
await page.evaluate(() => {
  return Object.keys(app.plugins.plugins);
});
```

Or use the inspection script pattern: bootstrap fixtures, launch Obsidian via the test harness, connect via CDP, then `closeObsidian(browser)` when done. See `obsidian-launcher.ts` for the full setup sequence.

### Validating the installed Obsidian version

The installer's `Info.plist` and `Resources/obsidian.asar` describe the bundle,
not necessarily the running app: the in-app updater stages newer builds at
`~/Library/Application Support/obsidian/obsidian-<version>.asar` and the app
loads that file.

- See which version is actually running by checking the asar the live process
  has open: `lsof -p $(pgrep -f "/Obsidian") | grep .asar` — look for
  `obsidian-<version>.asar` under `~/Library/Application Support/obsidian/`.
- The isolated test harness stages the newest asar the standard profile's
  updater has downloaded
  (`~/Library/Application Support/obsidian/obsidian-<version>.asar`) into the
  fixture `USER_DATA_DIR`, so the tests run the build the desktop app loaded.
  It uses the installed bundle when the staged file is older, refuses to run
  when the chosen runtime is below `manifest.json`'s `minAppVersion` (set
  `OBSIDIAN_ALLOW_UNSUPPORTED_RUNTIME=1` to override), and stages from
  `OBSIDIAN_RUNTIME_DIR` instead of the macOS profile path when that is set.
- The launch log prints the staged choice before launch and the renderer's
  `document.title` / `navigator.userAgent` after connecting.
- In a renderer session `document.title` reflects the loaded asar, while
  `navigator.userAgent`'s `obsidian/<ver>` can be stale shell metadata — trust
  the title/asar, not the UA.
