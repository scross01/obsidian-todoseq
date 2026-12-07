# Video pipeline

Promo videos for TODOseq, rendered with [Remotion](https://remotion.dev). This is
the repeatable pipeline for the whole series — demos, tutorials, release
announcements — not a one-off project for the first cut.

The first video is `Promo01`: 52 seconds, 1554 frames at 30 fps, 1920×1080
h264. It argues one position — capture inside the notes you already write,
keep the task in context, consolidate the vault in one list — and the
shot-by-shot script, with timecodes, copy and the demo vault, is
`video/videos/promo-01/script.md`. It has two registers on one stage:

- **Instrument** — dark stage, kinetic type, no app chrome. ~85% of the film.
- **Evidence** — one beat of real capture, the proof. Today a committed docs
  still, later a recorded clip.

The rule across both registers is **content parity, chrome removed**: the
stylized stage shows real TODOseq content (keywords, `SCHEDULED:` lines,
priority, tags, panel language like `Scheduled: Today`) with no Obsidian shell
around it — no ribbon, tabs or status bar. Nothing on screen should claim a
behaviour the plugin does not have.

The same rule forbids invented emphasis: no task line gets a background tint,
and no row or card gets a focus ring, because the plugin's editor leaves a task
line unmarked. The keyword's own colour is the only thing that picks a line out.

Date lines are the sharpest case of that rule. A note shows real dates —
`SCHEDULED: <2026-12-07>`, `DEADLINE: <2026-12-09>`, `CLOSED: [2026-12-05]` —
because `<…>` / `[…]` on its own line is the only date form TODOseq parses;
`SCHEDULED: Tomorrow` there would be dead text that looks like a date.
`dateLine()` in `tasks.ts` computes them from the render day, so the syntax
stays valid and no render ships a date in the past. Relative wording (`Today`,
`Tomorrow`, `2 days ago`) appears only where the plugin prints it: the Task
List panel.

## Layout

```
video/
  lib/                 pure, tested logic (no React)
    tokens.ts            colours, type scale, layout grid, fps/size
    copy.ts              on-screen copy + captions, length-checked
    format.ts, srt.ts    formatting and SRT serialisation
    timeline.ts          beat model + validation
    evidence.ts          the still | clip contract
  src/                 composition
    components.tsx       Stage, Text, Caption, NoteCard, Row, Column
    beats.tsx            one component per beat
    Promo01.tsx          the film: beat → component at frame
    index.tsx            Remotion root, single `Promo01` composition
    assets.generated.ts  GENERATED fonts + capture (do not edit; not
                         committed — run `npm run video:assets`)
  videos/promo-01/     this video's content
    script.md            the shot list: timecodes, copy, demo vault
    tasks.ts             8 demo tasks across 6 notes, plus the notes
    timeline.ts          beat sheet — the single source of frame numbers
    evidence.ts          evidence source (still today, clip later)
  scripts/
    embed-assets.mjs     bundles fonts + capture into assets.generated.ts
    fonts.mjs            fetches the pinned fonts on demand (not committed)
  assets/fonts/        fetched by scripts/fonts.mjs (gitignored)
  out/                 renders (gitignored)
```

`video/videos/promo-01/timeline.ts` is the only place frame numbers live: the
composition, the review stills and the captions all read from it, so a re-time
is one edit there.

## Prerequisites

- Node `>=20.14.0` (this pipeline was built and rendered on Node 24.22.1,
  npm 11.19.1). The repo's own `engines` field is the floor.
- `npm ci` at the repository root. Remotion and React are ordinary dev
  dependencies (`remotion`, `@remotion/cli`, `react`, `react-dom`), so a clean
  install is all the pipeline needs — there is no separate manifest.
- Network on the first `npm run video:assets`: the three fonts are downloaded
  once into `video/assets/fonts/` and verified against pinned checksums. Later
  runs reuse those files offline.
- On Linux without a desktop, the Chrome shared libraries described below.
- Disk: about 600 MB. Remotion downloads its own Chrome Headless Shell
  (~250 MB binary) into `node_modules/.remotion/` on first render, and the
  library bundle is ~25 MB.
- CPU: 2 cores is enough. The full 52 s master renders in ~70 s at
  `--concurrency=2` (68 s on a 2-core machine, and the output is deterministic:
  a re-render of the same sources is byte-identical).

There is no public directory. The evidence capture and the fonts are base64
embedded into `video/src/assets.generated.ts` by `video/scripts/embed-assets.mjs`
instead of going through `staticFile()`, so rendering does not depend on cwd or
bundler asset rules.

The fonts are not committed. Three woff2 binaries in every clone is bloat for
assets that never change independently of their pins, so `video/scripts/fonts.mjs`
pins exact @fontsource releases by URL and sha256 and fetches them into the
gitignored `video/assets/fonts/`. A file already on disk that matches its pin is
reused without touching the network; a mismatch fails rather than embedding a
font nobody has reviewed.

## Commands

Run everything from the repository root.

```bash
npm ci                        # once per machine

npm run video:fonts           # fetch the pinned fonts into video/assets/fonts/
                              # (also run automatically by video:assets)
npm run video:assets          # regenerate assets.generated.ts after changing a
                              # font or capture (required on a fresh checkout)
npm run video:render -- --crf=18 --concurrency=2 --log=error
                              # -> video/out/promo-01.mp4

npm run video:still -- --frame=150 --log=error /tmp/field.png
                              # single frame, for review

npm run video:check           # jest tests for video/lib (no Remotion render)
```

Equivalent explicit invocations, if you would rather not go through the npm
scripts:

```bash
node video/scripts/embed-assets.mjs

npx remotion still video/src/index.tsx Promo01 /tmp/field.png --frame=150 --log=error

npx remotion render video/src/index.tsx Promo01 video/out/promo-01.mp4 \
  --codec=h264 --crf=18 --concurrency=2 --log=error
```

`--concurrency` must not exceed the machine's CPU core count — Remotion fails
hard rather than clamping ("concurrency is set higher than the amount of CPU
cores available").

Review frames for this cut: 180 (vault), 330 (capture), 760 (collection),
1200 (evidence).

## Rendering on a fresh Linux box

Remotion renders by driving its own **Chrome Headless Shell**, which it
downloads on first use. It is a full Chromium build and needs the usual
Chromium shared libraries; a minimal CI/container image does not have them, so
the first render dies before producing a frame:

```
chrome-headless-shell: error while loading shared libraries:
libnspr4.so: cannot open shared object file: No such file or directory
```

Check exactly what is missing for the binary you have:

```bash
CHROME=node_modules/.remotion/chrome-headless-shell/*/linux64/chrome-headless-shell-linux64/chrome-headless-shell
ldd $CHROME | grep 'not found'
```

On Ubuntu 24.04 (noble) with Chromium 158.0.8127.2 that reports three entries:

```
libnspr4.so => not found
libnss3.so => not found
libnssutil3.so => not found
```

`libnss3.so` in turn needs `libnspr4`, `libnssutil3`, `libplc4` and `libplds4`
from the same packages, and the rest of the closure (glib, fontconfig, X11,
GBM, ALSA, …) is loaded at runtime rather than listed by `ldd`, so install the
whole set below rather than only the three names.

### With root

```bash
sudo apt-get install -y \
  libasound2-data libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 \
  libatspi2.0-0t64 libblkid1 libbrotli1 libbz2-1.0 libcap2 libcups2t64 \
  libdbus-1-3 libdrm2 libexpat1 libfontconfig1 libfreetype6 libgbm1 \
  libgcrypt20 libglib2.0-0t64 libgpg-error0 libice6 liblzma5 liblzo2-2 \
  libmount1 libnspr4 libnss3 libpcre2-8-0 libpixman-1-0 libpng16-16t64 \
  libselinux1 libsm6 libsqlite3-0 libsystemd0 libuuid1 libx11-6 \
  libxcb-render0 libxcb-shm0 libxcb1 libxcomposite1 libxdamage1 libxext6 \
  libxfixes3 libxi6 libxkbcommon0 libxrandr2 libxrender1 libxtst6 libzstd1
```

### Without root (the sandbox case)

`apt-get download` needs no privileges; `dpkg-deb -x` unpacks without touching
the system. The debs are fetched into the current directory and unpacked into
a private prefix, which is then put on the loader path.

```bash
# 1. fetch the debs
mkdir -p /tmp/video-deps/apt/lists /tmp/video-deps/apt/cache /tmp/video-deps/debs
cd /tmp/video-deps/debs
apt-get -o Dir::State::lists=/tmp/video-deps/apt/lists \
        -o Dir::Cache=/tmp/video-deps/apt/cache \
        -o APT::Get::AllowUnauthenticated=true \
        download \
  libasound2-data libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 \
  libatspi2.0-0t64 libblkid1 libbrotli1 libbz2-1.0 libcap2 libcups2t64 \
  libdbus-1-3 libdrm2 libexpat1 libfontconfig1 libfreetype6 libgbm1 \
  libgcrypt20 libglib2.0-0t64 libgpg-error0 libice6 liblzma5 liblzo2-2 \
  libmount1 libnspr4 libnss3 libpcre2-8-0 libpixman-1-0 libpng16-16t64 \
  libselinux1 libsm6 libsqlite3-0 libsystemd0 libuuid1 libx11-6 \
  libxcb-render0 libxcb-shm0 libxcb1 libxcomposite1 libxdamage1 libxext6 \
  libxfixes3 libxi6 libxkbcommon0 libxrandr2 libxrender1 libxtst6 libzstd1
# ~9.7 MB, 47 .deb files, a couple of seconds

# 2. unpack into a private prefix
mkdir -p /tmp/chromedeps
for d in *.deb; do dpkg-deb -x "$d" /tmp/chromedeps; done
# ~25 MB installed

# 3. put the libraries on the loader path for every command that starts Chrome
export LD_LIBRARY_PATH=/tmp/chromedeps/usr/lib/x86_64-linux-gnu:/tmp/chromedeps/usr/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}

# 4. verify the browser starts before spending a render on it
cd <repo>
node_modules/.remotion/chrome-headless-shell/*/linux64/chrome-headless-shell-linux64/chrome-headless-shell --version
# Chromium 158.0.8127.2
```

Then run the render in the same shell. `LD_LIBRARY_PATH` applies to the current
shell and its children only: a new shell, a new session or a restored workspace
must export it again (`/tmp` does not survive), even though `node_modules` and
`video/out` may still be there.

Notes:

- Chrome finds the nss libraries on the flat `usr/lib/x86_64-linux-gnu` path
  after `dpkg-deb -x`; no `nss/` subdirectory needs to be added.
- Keep the extracted tree out of the repository. Nothing here is committed, and
  none of it belongs in a build artefact.
- The above was verified from scratch on this machine: 47 debs downloaded,
  unpacked into an empty prefix, and Chrome started and rendered a still using
  only that prefix on `LD_LIBRARY_PATH`.

## Checking the render

Remotion ships its own ffmpeg/ffprobe, so the host does not need one:

```bash
FF=node_modules/@remotion/compositor-linux-x64-gnu

$FF/ffprobe -v error -show_entries \
  stream=codec_name,width,height,r_frame_rate,nb_frames -of default=nw=1 \
  video/out/promo-01.mp4
# codec_name=h264 / width=1920 / height=1080
# r_frame_rate=30/1 / nb_frames=1554

$FF/ffmpeg -ss 32 -i video/out/promo-01.mp4 -frames:v 1 /tmp/f960.png
```

The `select=eq(n\,N)` filter does not survive every shell quoting path; `-ss`
before `-i` is the reliable way to pull a specific moment.

## Swapping in real footage

The evidence beat is behind one union type (`video/lib/evidence.ts`) and one
object (`video/videos/promo-01/evidence.ts`), so adding the recording is data,
not surgery:

1. Put the capture at `video/assets/captures/promo-01/entry.mp4`
   (1920×1080, 30 fps).
2. `npm run video:assets` — the script embeds it as `EVIDENCE_CLIP` when the
   file exists, and leaves the field `null` when it does not.
3. Change `PROMO_EVIDENCE` to `kind: 'clip'` with `fps`, `inSeconds`,
   `durationSeconds` and `posterFrame` (the shape is in that file's header).
4. Re-render. No component changes.

## Current state

- The master is silent. There is no audio track and no music bed yet.
- The evidence beat holds the committed docs still
  (`docs/assets/todoseq-screenshot-dark.png`, 1024×640, shown 1:1 rather than
  upscaled) for its five seconds, captioned "Recorded in Obsidian".
- Every number the film shows (task counts, note counts, per-row provenance)
  is generated from `video/videos/promo-01/tasks.ts`; `tests/video/
promo-data.test.ts` fails if a note line drifts from TODOseq syntax — relative
  date words, an inline date, a tag the list row does not carry, a date line
  that disagrees with the list row it produces.
- Renders are `video/out/` and gitignored; grading, thumbnails, a 9:16 cut and
  the SRT sidecar are not wired up yet (`video/lib/srt.ts` can already
  serialise the captions).
