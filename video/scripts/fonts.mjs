/**
 * Fetch the brand fonts on demand.
 *
 * The three faces the film needs are pinned to exact @fontsource releases and
 * verified by sha256, so they never have to live in the repository. They land
 * in `video/assets/fonts/`, which is gitignored; a file that is already there
 * and matches its pin is reused without touching the network, so repeated
 * renders are offline.
 *
 *   node video/scripts/fonts.mjs        # or: npm run video:fonts
 *
 * Run from the repository root. Also called by `embed-assets.mjs`, so
 * `npm run video:assets` sets a fresh checkout up in one step.
 */

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Inter 400/700 for headlines and body, IBM Plex Mono 600 for anything that is
 * a note line or product vocabulary. Latin subsets only: every string on screen
 * is English.
 */
export const FONTS = [
  {
    family: 'Inter',
    weight: 400,
    file: 'video/assets/fonts/inter-400.woff2',
    url: 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.3.1/files/inter-latin-400-normal.woff2',
    sha256: '8909904ab6c872eb994093482a88a28eca2cd95912d7b6fecd72103b0dc07edc',
  },
  {
    family: 'Inter',
    weight: 700,
    file: 'video/assets/fonts/inter-700.woff2',
    url: 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.3.1/files/inter-latin-700-normal.woff2',
    sha256: '6f56409fd3d64bb85f7d070bce20749db2d66b6d63cec586cc22d1c761be2491',
  },
  {
    family: 'Plex Mono',
    weight: 600,
    file: 'video/assets/fonts/mono-600.woff2',
    url: 'https://cdn.jsdelivr.net/npm/@fontsource/ibm-plex-mono@5.3.2/files/ibm-plex-mono-latin-600-normal.woff2',
    sha256: 'cecb8f0bc58b996a828bc0a23e2814e4acec33f0f531adf565c0248e242061e1',
  },
];

const TIMEOUT_MS = 30_000;

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function download(font) {
  mkdirSync(dirname(font.file), { recursive: true });

  let response;
  try {
    response = await fetch(font.url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(
      `Could not download ${font.family} ${font.weight} from ${font.url}: ${
        error instanceof Error ? error.message : String(error)
      }\n` +
        `Place the file at ${font.file} yourself to work offline; it must have sha256 ${font.sha256}.`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `Downloading ${font.family} ${font.weight} failed with HTTP ${response.status} from ${font.url}.`,
    );
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = digest(bytes);
  if (actual !== font.sha256) {
    throw new Error(
      `Downloaded ${font.file} has sha256 ${actual}, expected ${font.sha256}. ` +
        'Refusing to embed an unexpected font.',
    );
  }

  /* Write beside the target, then rename, so an interrupted fetch cannot leave
     a truncated file that a later run would trust. */
  const temporary = `${font.file}.download`;
  writeFileSync(temporary, bytes);
  renameSync(temporary, font.file);
  return true;
}

/**
 * Make every pinned face present and verified. Files already on disk that match
 * their pin are left alone; anything else is fetched.
 */
export async function ensureFonts() {
  const fetched = [];
  for (const font of FONTS) {
    const present = existsSync(font.file)
      ? digest(readFileSync(font.file))
      : null;
    if (present === font.sha256) {
      continue;
    }
    await download(font);
    fetched.push(font.file);
  }
  return fetched;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  ensureFonts().then(
    (fetched) => {
      console.log(
        fetched.length === 0
          ? `fonts ready (${FONTS.length} faces, already present)`
          : `fetched ${fetched.join(', ')}`,
      );
    },
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}
