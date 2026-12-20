# Contributing to TODOseq

## Development

**Requirements**: Node.js and npm

**Scripts**:

- `npm run dev` — Run esbuild bundler in watch mode for development
- `npm run build` — Type-check and build for production
- `npm run test` — Run unit tests (Jest)
- `npm run test:coverage:unit` — Run unit tests, then report coverage against the thresholds
- `npm run test:integration` — Run integration tests (Playwright + real Obsidian instance)
- `npm run test:integration:fast` — Run integration tests without rebuild
- `npm run lint` — Run ESLint to check code style
- `npm run format` — Format code using Prettier
- `npm run docs:dev` — Run dynamic docs site for development
- `npm run docs:build` — Run VitePress to build production docs
- `npm run docs:preview` — Preview static production docs
- `npm run docs:screenshots` — Recapture the docs screenshots (see below)

### Coverage

`npm run test:coverage:unit` runs the full unit suite and then
`scripts/coverage-floor.mjs`, which reports aggregate suite coverage and
enforces the per-file floor (60% statements and lines, 50% branches) with a
reason-documented exempt list and 75% goal tracking for files between 60% and
75%. `npm run test:coverage` adds the integration coverage merge on top.

Coverage thresholds are deliberately **not** part of CI: the CI workflow runs
`npm test` only. They are informational, for local testing, so a subset run such
as `npm test -- --testNamePattern="..."` is not expected to meet them. Keep the
thresholds out of `jest.config.json` for the same reason: Jest applies a global
`coverageThreshold` to every run, including single-file runs, and fails them on
coverage they were never meant to collect. Enforcing the floor remains a local
option (`node scripts/coverage-floor.mjs`) rather than a merge gate.

## Fixture Generation

Manual fixture vaults use the same deterministic corpus as the performance
harness:

```bash
npm run perf:fixture -- --size s --seed 4242 --today 2026-11-10 --out /tmp/todoseq-vault
```

`--size` must be `s`, `m` or `l`; `--out` (also `--output`/`-o`) is required.
See `scripts/perf/README.md` for presets, determinism and output behavior.
`npm run generate-content` is a deprecated alias; its arbitrary file/line/task
count flags are rejected because they cannot be mapped exactly to the presets.

## Integration Tests

Integration tests launch a real isolated Obsidian instance via Electron, connect over CDP (Chrome DevTools Protocol), and run Playwright tests against the actual plugin.

```bash
npm run test:integration       # build + run all tests
npm run test:integration:fast  # run without rebuild
npx playwright test --config=tests/integration/playwright.config.ts -g "test name"  # single test
```

Key details:

- Obsidian is launched with `--user-data-dir` pointing at an ephemeral fixtures directory for full isolation.
- A single Obsidian instance is shared across all test files via CDP (port 9334 by default, overridable via `OBSIDIAN_CDP_PORT`; chosen to avoid collisions with other local apps).
- A port conflict is an error: the harness never automatically terminates an existing application. Choose an unused `OBSIDIAN_CDP_PORT` or close the known test instance manually. Wrapper commands that leave a detached descendant holding the port fail closed.
- The runner owns lifecycle control. It holds `test-results/obsidian-owner.lock` and publishes the authenticated endpoint and paths in `test-results/obsidian-owner.json`; the descriptor token is not logged. If a shutdown cannot be confirmed, the lease and fixtures are left for manual recovery after verifying no owned Obsidian process remains.
- Each test starts from the complete baseline corpus and workspace. `resetVaultState` saves and detaches dirty markdown leaves, removes every nonbaseline file and empty folder through the Obsidian vault API while preserving `.obsidian/**` and the plugin install, recreates the shared baseline markdown map, restores baseline settings, waits for the rescan to publish the exact baseline task identities, resets Task List controls, and opens `inbox.md` in source mode. Tests must explicitly seed any extra content after this reset.
- The `obsidian-restart` project tests settings persistence across a real process restart. It deliberately preserves the current `data.json` between close and launch, so it must not run a full reset mid-restart.
- **No keyboard shortcuts** — all Obsidian commands are invoked via `page.evaluate(() => app.commands.executeCommandById(...))` to avoid triggering unintended actions.
- DOM selectors are version-specific (e.g. Obsidian 1.12+ uses `.vertical-tab-nav-item`, not `.vertical-tab-list-item`).

See `AGENTS.md` for the full list of critical gotchas and live debugging via CDP.

## Docs Screenshots

Every image in `docs/` is a real screenshot of a real Obsidian window, captured by
`npm run docs:screenshots`. The pipeline lives in `scripts/screenshots/`: a
scenario per docs feature (an `obsidian-demo-recorder` script), a driver that
stages a throwaway vault, and `manifest.json` recording what produced each file.

**If you change anything a screenshot shows** — a plugin view, the task list, the
dashboard, the settings UI, the editor or reading-mode rendering, or a colour in
`styles.css` — the images may no longer match. Run the [manual staleness
check](#checking-what-is-stale) below when you want to know which, read a stale
row as a heads-up rather than as work this change owes, and review every image
you do regenerate by hand. Leaving an image stale is a valid outcome.

### Prerequisites

```bash
npm run build                                  # stages main.js + styles.css
npm run docs:screenshots                       # capture everything
```

The driver needs:

- `obsidian-demo-recorder` on `PATH`, or `SCREENSHOT_RECORDER=/path/to/binary`.
- `ffmpeg` on `PATH` (only for the GIF scenario).
- A built plugin — the driver reads `main.js`, `styles.css` and `manifest.json`
  from the repo root and fails with a clear message if they are absent.

Each scenario launches Obsidian, so a full run takes several minutes. Scenarios
run sequentially and each gets a fresh vault.

### Commands

| Command                                              | Effect                                                                           |
| ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| `npm run docs:screenshots`                           | Capture every scenario, in both themes                                           |
| `npm run docs:screenshots -- --only=docs-dashboards` | Capture one scenario (comma-separate ids)                                        |
| `npm run docs:screenshots -- --dark-only`            | Skip the light twins (about half the time)                                       |
| `npm run docs:screenshots -- --check`                | Report staleness without capturing anything (exits non-zero if anything drifted) |
| `npm run docs:screenshots -- --explain`              | List the plugin sources each scenario hashes                                     |

Scenario ids are the keys of the `SCENARIOS` registry in
`scripts/screenshots/registry.ts`: `docs-editor`, `docs-task-list`,
`docs-embedded-reader`, `docs-search`, `docs-settings`, `docs-dashboards`,
`docs-auto-archive`, `docs-task-entry`.

### Checking what is stale

`--check` re-hashes every asset and prints one row per file. It needs no
`npm run build` — it reads plugin sources and the captured bytes, not the
bundle:

```bash
npm run docs:screenshots -- --check
```

| Status                                        | Meaning                                                             |
| --------------------------------------------- | ------------------------------------------------------------------- |
| `FRESH`                                       | Bytes, scenario and plugin sources all match the manifest           |
| `STALE (scenario changed)`                    | The scenario script (or shared helpers) was edited                  |
| `STALE (plugin build changed)`                | A plugin source this scenario renders has changed since the capture |
| `STALE (output changed)`                      | The file in `docs/assets/` was edited outside the pipeline          |
| `MISSING (no manifest entry)`                 | An asset on disk that the pipeline never recorded                   |
| `ORPHAN (scenario no longer in the registry)` | Manifest points at a deleted scenario                               |
| `UNREFERENCED`                                | Asset exists but no docs page embeds it                             |

#### What "plugin build changed" actually hashes

Not `main.js`. The bundle is one minified file, so hashing it marked all 52
assets stale after _any_ source change — including parser fixes and
vault-scanner work that change no pixel. A check that cries wolf on every commit
is a check nobody reads, which defeats the only failure it exists to catch: a
screenshot quietly documenting a plugin that no longer looks like that.

Instead, `scripts/screenshots/plugin-surfaces.ts` declares which sources each
scenario can actually render:

- The task formatting/sort/urgency core is hashed for **every** scenario,
  because it decides what a rendered task says everywhere.
- `src/view/**` is the rendering layer, so each scenario claims the components
  it shows. A scenario may also name a non-view module it depends on — the
  task-entry GIF lists the smart-date processor, because the demo shows
  `tomorrow` being rewritten.
- Parsers, vault scanning, state management and the plugin lifecycle are
  excluded. They can change behaviour without changing a pixel.
- `styles.css` is sliced rather than taken whole — see below.

`styles.css` is the exception that proves the rule. It is one 100KB file with
no imports, so hashing it whole would put it back where `main.js` was: any
style change invalidating all 52 assets. Instead it is **split per scenario**.
`scripts/screenshots/css-slices.ts` parses it into leaf rules, and each rule is
attributed to the scenarios whose class names appear in its selector — so the
dashboard stylesheet stops invalidating the task list screenshots. Slices run
from about 34 rules (Settings, which is mostly Obsidian's own UI) to 314
(Editor, which pulls in the embedded list and reader rules) out of 527.

A rule that names no known class goes to **every** scenario. That is the whole
safety argument: a missed marker can only cost a spurious stale row, never a
restyle that stopped being checked. Editing `.markdown-preview-view`, a bare
`body` rule or a class the plugin no longer creates therefore still invalidates
everything, which is correct — nobody can predict what those touch.

Observed effect on the check:

| Edit                                | Scenarios invalidated                   |
| ----------------------------------- | --------------------------------------- |
| A parser, scanner or lifecycle file | none                                    |
| A `.todoseq-dashboard-*` rule       | Dashboard (10 assets)                   |
| A `.todoseq-task-item` rule         | Task list, Editor, Embedded (34 assets) |
| A `.todoseq-some-unclaimed` rule    | all 52, because nothing claims it       |
| `styles.css` wholesale              | all 52                                  |

Markers are derived, not listed: a scenario's markers are the `todoseq-`/`todo-`
class names appearing in its own declared source files. A component claims its
CSS by existing, so there is no second registry to keep in sync — and adding a
class in a new view file widens that scenario's slice automatically.

The dependency is declared rather than derived, because scenario scripts reach
the plugin through Obsidian commands and DOM selectors, so the bundle contains
no edge to follow. To stop the declaration becoming a silent hole,
`tests/screenshot-plugin-surfaces.test.ts` **fails if any module under
`src/view` is claimed by no scenario**, so adding a view file always asks which
screenshots it can change. Run `--explain` to see the current mapping.

`--check` is **manual only** — no CI job runs it, so nothing reports staleness
unless you ask it to. That is deliberate, and it is the opposite of a hard gate
for the same reason: a contributor who fixed a parser is not going to recapture
52 screenshots. Per-scenario source hashing cut the noise considerably, but
staleness still fires on plenty of commits that change no rendered pixel, and a
report on every PR is noise rather than signal. Run it yourself when you touch
plugin sources, and read a stale row as "these images may need updating", not as
work this change owes.

#### Reviewing one feature at a time

When you know which feature a change touches, `--features` groups the report so
the stills most likely to show it come first:

```bash
npm run docs:screenshots -- --check --features=date-autocomplete
```

Tags live in `scripts/screenshots/asset-features.ts`, keyed by asset id and
shared with the generated light twin. The report lists matching plugin drift
first, then unmatched plugin drift (still stale), then everything else:
scenario drift, missing or unreferenced assets, and overview images marked
_broad review_, whose crop cannot prove which part of the frame a change
affects. Totals and the exit status are unchanged. The report reflects drift
accumulated since each capture, not only your change, so a matching row is a
review lead rather than proof that its pixels differ. A selected feature with no
captured asset says so — an empty match is not evidence of freshness. Tag the
feature a screenshot actually shows when adding one, and run the plain check
when a change spans several features or you are unsure.

### Workflow when you choose to regenerate

Nothing here is required after a visual change: the check is manual, and a stale
row is often the honest outcome (see [Checking what is stale](#checking-what-is-stale)).
When you decide the change is one the docs should show, this is the sequence:

1. `npm run build` — the capture stages the build output, not your sources.
2. `npm run docs:screenshots` — or `--only=<scenario>` for the one you touched,
   if you are confident nothing else renders that change.
3. `npm run docs:screenshots -- --check` — every asset you actually recaptured
   must report `FRESH`. An unrelated stale row is allowed: `--only` regenerates
   the images you picked and leaves the rest of the corpus alone, so the command
   exiting non-zero on those rows is expected as long as your own are fresh.
4. **Eyeball every changed image against its docs section.** The driver cannot
   tell a correct screenshot of a broken state from a correct screenshot of a
   working one; a stale capture is exactly what a passing run produces.
5. `npm run docs:build` and click through the affected pages in both light and
   dark appearance.

Do not skip to step 2 on every change. A capture run takes minutes and rewrites
50+ committed binaries, which buries the actual edit in a diff of images, so
regenerating is a deliberate act rather than the automatic response to a stale
row.

A `STALE` row is a heads-up, not an instruction. It means _this image may no
longer match the plugin_ — which is frequently fine, because many changes change
no pixel, and because the image is still an honest record of a build that
existed. The correct response is often to leave it stale and say so. When you do
regenerate, a human has to look at the result before it is committed; if you
have regenerated but cannot review, revert `docs/assets/` and
`scripts/screenshots/manifest.json` and let the check keep reporting the drift.

### Things that will waste your time otherwise

- **Shared helpers invalidate every scenario; a seed module invalidates its
  own.** `scenarios/helpers.ts` holds the wait predicates and date helpers every
  scenario imports, so editing it flags every scenario. Seed notes live in
  `scenarios/seeds/<name>.ts`, and each scenario hashes only the modules it
  declares in `registry.ts` — editing `seeds/dashboard.ts` flags the dashboards,
  not the settings shot. Both are facts about the dependency, not instructions:
  whether to recapture an image remains your deliberate choice, and `--only`
  still works for the ones you pick. A hash-input change — a new seed module, or
  an edited one — can flag every historical row at once; that is expected, and
  those images stay stale until a maintainer deliberately recaptures and
  reviews them.
- **Never hand-write a light-mode scenario.** The driver generates a light twin
  of each scenario (`lightVariantScriptPath()`) that imports the real one and
  only overrides the base theme and a `-light` suffix on each screenshot id. A
  second hand-maintained copy would guarantee the two drift. The generated
  wrappers land in the gitignored `.tmp-screenshots/theme-variants/`.
- **`--dark-only` leaves the light twins stale**, which `--check` reports like
  any other drift. It is for fast iteration, not for committing.
- **Demo content is linted, not just documented.** The rules in `AGENTS.md`
  (TODOseq syntax only — dates on their own `SCHEDULED:`/`DEADLINE:`/`CLOSED:`/
  `STARTED:` line, never inline `<…>`; no completion emoji; no `# H1` in seeded
  notes; dates relative to today) are enforced by
  `tests/screenshot-seed-lint.test.ts`, so `npm test` fails on a seed that would
  produce a misleading screenshot.

### Wiring a new screenshot into the docs

1. Add a `screenshot` action with a stable `id` to the relevant scenario in
   `scripts/screenshots/scenarios/`. The id becomes the filename in
   `docs/assets/`.
2. Register the scenario in `SCENARIOS` in `registry.ts` if it is new, and
   list the plugin sources it renders in `SCENARIO_PLUGIN_SOURCES` — the
   coverage test fails otherwise.
3. `npm run docs:screenshots -- --only=<scenario-id>`.
4. Embed it on the docs page. **Every image is a dark/light pair on two
   adjacent lines**, with the light asset suffixed `-light`:

   ```md
   ![Alt text](./assets/my-feature-dark.png){.ts-img-wide .ts-img-dark}
   ![Alt text](./assets/my-feature-dark-light.png){.ts-img-wide .ts-img-light}
   ```

   The two rules that swap between them live in
   `docs/.vitepress/theme/custom.css` and key off VitePress's `html.dark`
   appearance class. Two traps, both silent:

   - **A `{.…}` attribute block takes one class, not a list.**
     `{.ts-img-wide ts-img-dark}` emits `class="ts-img-wide" ts-img-dark=""` —
     the second class becomes a junk attribute and the theme swap never happens.
     Multiple classes need a leading dot on each: `{.ts-img-wide .ts-img-dark}`.
   - **The two lines must be adjacent** so VitePress renders them in a single
     `<p>`. The hidden one then takes up no flow box and the spacing is
     identical in both themes.

5. `npm run docs:screenshots -- --check` should report the new asset `FRESH` and
   no `UNREFERENCED` rows.

`docs/assets/` is committed and currently around 4 MB; the light/dark pairing
roughly doubled it. Keep new assets to what the page actually needs — prefer a
clipped detail over a full window, and drop an image the page no longer uses.

## GitHub Actions Workflow for VitePress

The workflow automates the entire process: installing dependencies, building the VitePress site, and deploying it to GitHub Pages.

## Contributing

Issues and pull requests are welcome. Please describe changes clearly and include steps to reproduce when filing bugs.

## AI

Multiple AI tools have been used with human guidance and oversight to assist in the development, documentation, and review of this plugin.

AI generated contributions are accepted, but should adhere to existing project structure and code style and must be fully tested and reviewed before submission.

## License

TODOseq is released under the [MIT License](LICENSE).

The build embeds [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) in the banner of `main.js`. When you add a runtime dependency that the bundle includes, add its licence text to that file.
