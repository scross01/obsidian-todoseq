/**
 * On-screen copy.
 *
 * The promo carries no voice-over, so every word on screen is product copy and
 * has to hold to the voice rules in `PRODUCT.md`: plain, direct, no hype. The
 * guards below turn those rules into failing tests instead of good intentions.
 *
 * The through-line is the product's actual position: capture inside the notes
 * you already write, keep the task in context, and consolidate the vault in one
 * list. Each beat advances one of those three claims.
 */

export const COPY = {
  hook: 'TODO Draft the launch post',
  vault: 'Your tasks are already in your notes.',
  capture: 'Capture as you type.',
  token: 'One word sets the state.',
  context: 'It stays in the note.',
  collection: 'One list across the vault.',
  dates: 'Dates stay with the task.',
  search: 'Filter the whole vault.',
  wordmark: 'TODOseq',
  tagline: 'Capture tasks where you write. One list across the vault.',
  evidence: 'Recorded in Obsidian',
} as const;

export const CAPTIONS = {
  vault: 'Notes you already keep',
  capture: 'A keyword typed where you are writing',
  token: 'TODO, DOING, DONE',
  context: 'Same note, same line, no separate inbox',
  collection: 'Every note, gathered in one place',
  dates: 'In the note, on the next line',
  search: 'Search as you type',
  wordmark: 'Free and open source',
  endcard: 'Obsidian community plugins',
} as const;

export const BANNED_WORDS: readonly string[] = [
  'seamless',
  'powerful',
  'comprehensive',
  'intuitive',
  'robust',
  'cutting-edge',
  'simply',
  'just',
  'effortless',
  'revolutionary',
  'supercharge',
  'unleash',
];

export function assertCopyFits(text: string, maxChars: number): void {
  if (text.length > maxChars) {
    throw new Error(
      `Copy is ${text.length} characters, limit is ${maxChars}: "${text}"`,
    );
  }
}

export function assertVoice(text: string): void {
  if (text.includes('!')) {
    throw new Error(`Copy must not use an exclamation mark: "${text}"`);
  }
  const lower = text.toLowerCase();
  for (const word of BANNED_WORDS) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`).test(lower)) {
      throw new Error(`Copy uses banned hype word "${word}": "${text}"`);
    }
  }
}
