/**
 * The eleven beats of Promo 01.
 *
 * Beats are self-contained: each one reads `useCurrentFrame()` relative to its
 * own `<Sequence>`, so re-timing a beat is a timeline edit and nothing else.
 *
 * The note is the hero. From the capture beat onward the same standup note is
 * on screen while the film adds a line to it, changes its keyword, pulls back
 * to show it in place, and only then brings in the consolidated list.
 */

import React from 'react';
import {
  AbsoluteFill,
  Img,
  OffthreadVideo,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { CAPTIONS, COPY } from '../lib/copy';
import type { EvidenceSource } from '../lib/evidence';
import { resolveEvidence } from '../lib/evidence';
import { COLORS, SAFE, SHADOW, WIDTH } from '../lib/tokens';
import { PROMO_EVIDENCE } from '../videos/promo-01/evidence';
import { PROMO_BEATS } from '../videos/promo-01/timeline';
import {
  CAPTURE_NOTE_ID,
  CAPTURE_TEXT,
  DATE_LINE,
  DATE_LINE_RELATIVE,
  FOCUS_TASK_ID,
  NOTE_COUNT,
  PROMO_TASKS,
  SEARCH_QUERY,
  noteById,
} from '../videos/promo-01/tasks';
import type { VideoTask } from '../videos/promo-01/tasks';
import { EVIDENCE_CLIP, EVIDENCE_STILL } from './assets.generated';
import {
  CLAMP,
  Caption,
  Column,
  FAMILY,
  NoteCard,
  Stage,
  Text,
  matchesQuery,
  textStyle,
} from './components';

/** The keywords the film steps through, in order. */
const TASK_STATES = ['TODO', 'DOING', 'DONE'] as const;

/* ------------------------------------------------------------------ hook -- */

/**
 * Frames the hook holds on the empty stage, caret blinking, before the first
 * keystroke. The film opens on stillness instead of starting mid-motion.
 */
const HOOK_HOLD_FRAMES = 24;

export function Hook() {
  const frame = useCurrentFrame();
  /** Beat-local frame for the typing choreography, held at zero during the open. */
  const typedFrame = frame - HOOK_HOLD_FRAMES;
  const typedCount = Math.round(
    interpolate(typedFrame, [6, 52], [0, COPY.hook.length], CLAMP),
  );
  const typed = COPY.hook.slice(0, typedCount);
  const keyword = typed.slice(0, Math.min(typed.length, 4));
  const rest = typed.slice(4);
  const typing = typedFrame >= 6 && typedFrame < 52;
  const caretVisible = typing || Math.floor(frame / 10) % 2 === 0;
  const underline = interpolate(typedFrame, [52, 68], [0, 1], CLAMP);
  const context = interpolate(typedFrame, [44, 64], [0, 1], CLAMP);
  const standup = noteById(CAPTURE_NOTE_ID);

  return (
    <Stage>
      <div
        style={{
          position: 'absolute',
          left: SAFE + 144,
          top: 400,
          opacity: context * 0.75,
          fontFamily: FAMILY.Mono,
          fontSize: 20,
          letterSpacing: '0.04em',
          color: COLORS.muted,
        }}
      >
        {standup.file}
      </div>
      <div
        style={{
          position: 'absolute',
          left: SAFE + 144,
          top: 438,
          opacity: context * 0.55,
          fontFamily: FAMILY.Mono,
          fontSize: 26,
          letterSpacing: '0.01em',
          color: COLORS.muted,
        }}
      >
        {standup.lines[0]}
      </div>
      <div
        style={{
          position: 'absolute',
          left: SAFE + 144,
          top: 500,
          display: 'flex',
          alignItems: 'center',
        }}
      >
        <span
          style={{
            fontFamily: FAMILY.Mono,
            fontSize: 44,
            fontWeight: 600,
            letterSpacing: '0.02em',
            color: COLORS.ink,
          }}
        >
          <span style={{ color: COLORS.accent }}>{keyword}</span>
          {rest}
        </span>
        <span
          style={{
            width: 3,
            height: 48,
            marginLeft: 6,
            backgroundColor: COLORS.accentBright,
            opacity: caretVisible ? 1 : 0,
          }}
        />
      </div>
      <div
        style={{
          position: 'absolute',
          left: SAFE + 144,
          top: 568,
          height: 2,
          width: 560 * underline,
          backgroundColor: COLORS.accent,
          opacity: 0.8,
        }}
      />
    </Stage>
  );
}

/* ----------------------------------------------------------------- vault -- */

const VAULT_ORDER = [
  'standup',
  'phoenix',
  'launch',
  'reading',
  'admin',
  'docs',
];
const VAULT_LEFT = 170;
const VAULT_TOP = 400;
const VAULT_CARD_WIDTH = 500;
const VAULT_COL_GAP = 540;
const VAULT_ROW_GAP = 240;
/** Cards show a fragment of each note; the full note gets its own beat. */
const VAULT_LINES = 3;

export function Vault() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const headline = spring({ frame: frame - 10, fps, config: { damping: 200 } });
  const drift = interpolate(frame, [0, 150], [0, -16], CLAMP);
  const highlight = interpolate(frame, [52, 74], [0, 1], CLAMP);

  return (
    <Stage>
      <div
        style={{
          position: 'absolute',
          left: SAFE,
          top: 132,
          width: 1040,
          opacity: headline,
          transform: `translateY(${(1 - headline) * 18}px)`,
        }}
      >
        <Text variant="headline">{COPY.vault}</Text>
      </div>
      {VAULT_ORDER.map((id, index) => {
        const note = noteById(id);
        const column = index % 3;
        const row = Math.floor(index / 3);
        const enter = spring({
          frame: frame - 8 - index * 6,
          fps,
          config: { damping: 200, mass: 0.6 },
        });
        const isFocus = id === 'standup';
        return (
          <div
            key={id}
            style={{
              position: 'absolute',
              left: VAULT_LEFT + column * VAULT_COL_GAP,
              top: VAULT_TOP + row * VAULT_ROW_GAP + drift,
              opacity: enter,
              transform: `translateY(${(1 - enter) * 16}px) scale(${
                isFocus ? 1 + highlight * 0.015 : 1
              })`,
            }}
          >
            <NoteCard
              file={note.file}
              lines={note.lines.slice(0, VAULT_LINES)}
              width={VAULT_CARD_WIDTH}
              fontSize={18}
              padding={22}
            />
          </div>
        );
      })}
      <Caption>{CAPTIONS.vault}</Caption>
    </Stage>
  );
}

/* --------------------------------------------------------------- capture -- */

const NOTE_LEFT = SAFE;
const NOTE_TOP = 300;
const NOTE_WIDTH = 860;
const HEADLINE_LEFT = 1040;
const HEADLINE_TOP = 360;

function Caret({ color }: { color: string }) {
  const frame = useCurrentFrame();
  const visible = Math.floor(frame / 9) % 2 === 0;
  return (
    <span
      style={{
        display: 'inline-block',
        width: 3,
        height: 26,
        marginLeft: 4,
        verticalAlign: 'text-bottom',
        backgroundColor: color,
        opacity: visible ? 1 : 0,
      }}
    />
  );
}

function SideHeadline({ children }: { children: React.ReactNode }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame: frame - 6, fps, config: { damping: 200 } });
  return (
    <div
      style={{
        position: 'absolute',
        left: HEADLINE_LEFT,
        top: HEADLINE_TOP,
        width: 760,
        opacity: enter,
        transform: `translateY(${(1 - enter) * 18}px)`,
      }}
    >
      <Text variant="headline">{children}</Text>
    </div>
  );
}

const typedMono = (size: number): React.CSSProperties => ({
  fontFamily: FAMILY.Mono,
  fontSize: size,
  fontWeight: 600,
  letterSpacing: '0.01em',
  lineHeight: 1.55,
  color: COLORS.ink,
});

export function Capture() {
  const frame = useCurrentFrame();
  const note = noteById(CAPTURE_NOTE_ID);
  const typedCount = Math.round(
    interpolate(frame, [24, 96], [0, CAPTURE_TEXT.length], CLAMP),
  );
  const typed = CAPTURE_TEXT.slice(0, typedCount);
  const keyword = typed.slice(0, Math.min(typed.length, 4));
  const rest = typed.slice(4);

  return (
    <Stage>
      <div style={{ position: 'absolute', left: NOTE_LEFT, top: NOTE_TOP }}>
        <NoteCard
          file={note.file}
          lines={note.lines}
          width={NOTE_WIDTH}
          fontSize={24}
          trailing={
            <div style={{ ...typedMono(24), whiteSpace: 'pre-wrap' }}>
              <span style={{ color: COLORS.accent }}>{keyword}</span>
              {rest}
              <Caret color={COLORS.accentBright} />
            </div>
          }
        />
      </div>
      <SideHeadline>{COPY.capture}</SideHeadline>
      <Caption>{CAPTIONS.capture}</Caption>
    </Stage>
  );
}

/* ----------------------------------------------------------------- token -- */

export function Token() {
  const frame = useCurrentFrame();
  const note = noteById(CAPTURE_NOTE_ID);
  const doing = frame >= 56;
  const activeIndex = doing ? 1 : 0;
  const tasksLine = doing
    ? CAPTURE_TEXT.replace(/^TODO/, 'DOING')
    : CAPTURE_TEXT;
  const lines = [...note.lines, tasksLine];

  return (
    <Stage>
      <div style={{ position: 'absolute', left: NOTE_LEFT, top: NOTE_TOP }}>
        <NoteCard
          file={note.file}
          lines={lines}
          width={NOTE_WIDTH}
          fontSize={24}
        />
      </div>
      <SideHeadline>{COPY.token}</SideHeadline>
      <div
        style={{
          position: 'absolute',
          left: HEADLINE_LEFT,
          top: HEADLINE_TOP + 168,
          display: 'flex',
          gap: 18,
        }}
      >
        {TASK_STATES.map((token, index) => (
          <span
            key={token}
            style={{
              fontFamily: FAMILY.Mono,
              fontSize: 24,
              fontWeight: 600,
              letterSpacing: '0.08em',
              color: index === activeIndex ? COLORS.accentBright : COLORS.muted,
              opacity: index === activeIndex ? 1 : 0.45,
            }}
          >
            {token}
            {index < TASK_STATES.length - 1 ? ' ·' : ''}
          </span>
        ))}
      </div>
      <Caption>{CAPTIONS.token}</Caption>
    </Stage>
  );
}

/* --------------------------------------------------------------- context -- */

export function Context() {
  const frame = useCurrentFrame();
  const note = noteById(CAPTURE_NOTE_ID);
  const lines = [...note.lines, CAPTURE_TEXT.replace(/^TODO/, 'DOING')];
  const { fps } = useVideoConfig();
  const settle = spring({ frame: frame - 6, fps, config: { damping: 200 } });
  const meta = interpolate(frame, [30, 50], [0, 1], CLAMP);

  return (
    <Stage>
      <div
        style={{
          position: 'absolute',
          left: NOTE_LEFT,
          top: NOTE_TOP,
          transform: `scale(${0.985 + settle * 0.015})`,
          transformOrigin: 'left top',
        }}
      >
        <NoteCard
          file={note.file}
          lines={lines}
          width={NOTE_WIDTH}
          fontSize={24}
        />
      </div>
      <div
        style={{
          position: 'absolute',
          left: NOTE_LEFT + 26,
          top: NOTE_TOP + 318,
          opacity: meta * 0.7,
          fontFamily: FAMILY.Mono,
          fontSize: 18,
          letterSpacing: '0.06em',
          color: COLORS.muted,
        }}
      >
        {note.file} · line 5
      </div>
      <SideHeadline>{COPY.context}</SideHeadline>
      <Caption>{CAPTIONS.context}</Caption>
    </Stage>
  );
}

/* ------------------------------------------------------------ collection -- */

export function Collection() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const headline = spring({ frame: frame - 10, fps, config: { damping: 200 } });

  return (
    <Stage>
      <div
        style={{
          position: 'absolute',
          left: SAFE,
          top: 360,
          width: 760,
          opacity: headline,
          transform: `translateY(${(1 - headline) * 18}px)`,
        }}
      >
        <Text variant="headline">{COPY.collection}</Text>
        <div
          style={{
            marginTop: 30,
            width: 64 * headline,
            height: 2,
            backgroundColor: COLORS.accent,
          }}
        />
        <div
          style={{
            marginTop: 34,
            fontFamily: FAMILY.Mono,
            fontSize: 20,
            letterSpacing: '0.06em',
            color: COLORS.muted,
            opacity: 0.8,
          }}
        >
          Every row keeps its file and line.
        </div>
      </div>
      <Column tasks={PROMO_TASKS} left={980} top={96} width={820} reveal={14} />
      <Caption>{CAPTIONS.collection}</Caption>
    </Stage>
  );
}

/* ----------------------------------------------------------------- dates -- */

export function Dates() {
  const frame = useCurrentFrame();
  const note = noteById(CAPTURE_NOTE_ID);
  const typedCount = Math.round(
    interpolate(frame, [26, 78], [0, DATE_LINE.length], CLAMP),
  );
  const typed = DATE_LINE.slice(0, typedCount);
  const label = typed.slice(0, Math.min(typed.length, 'SCHEDULED:'.length));
  const value = typed.slice('SCHEDULED:'.length).replace(/^\s+/, '');
  const complete = typedCount >= DATE_LINE.length;
  const lines = [...note.lines, CAPTURE_TEXT.replace(/^TODO/, 'DOING')];
  const tasks: readonly VideoTask[] = complete
    ? PROMO_TASKS.map((task) =>
        task.id === FOCUS_TASK_ID
          ? {
              ...task,
              meta: [{ label: 'Scheduled', value: DATE_LINE_RELATIVE }],
            }
          : task,
      )
    : PROMO_TASKS;

  return (
    <Stage>
      <div
        style={{
          position: 'absolute',
          left: SAFE,
          top: 150,
          width: 860,
        }}
      >
        <Text variant="headline">{COPY.dates}</Text>
      </div>
      <div style={{ position: 'absolute', left: NOTE_LEFT, top: 320 }}>
        <NoteCard
          file={note.file}
          lines={lines}
          width={NOTE_WIDTH}
          fontSize={23}
          trailing={
            <div style={{ ...typedMono(23), whiteSpace: 'pre-wrap' }}>
              <span style={{ color: COLORS.muted, opacity: 0.72 }}>
                {label}
              </span>
              {value ? (
                <span style={{ color: COLORS.ink, opacity: 0.9 }}>
                  {' '}
                  {value}
                </span>
              ) : null}
              <Caret color={COLORS.accentBright} />
            </div>
          }
        />
      </div>
      <Column tasks={tasks} left={980} top={96} width={820} reveal={4} />
      <Caption>{CAPTIONS.dates}</Caption>
    </Stage>
  );
}

/* ------------------------------------------------------------- narrowing -- */

export function Narrowing() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const headline = spring({ frame: frame - 4, fps, config: { damping: 200 } });
  const typedCount = Math.round(
    interpolate(frame, [18, 54], [0, SEARCH_QUERY.length], CLAMP),
  );
  const query = SEARCH_QUERY.slice(0, typedCount);
  const complete = typedCount >= SEARCH_QUERY.length;
  const collapse = interpolate(frame, [64, 94], [0, 1], CLAMP);
  const hits = complete
    ? PROMO_TASKS.filter((task) => matchesQuery(task, SEARCH_QUERY))
    : PROMO_TASKS;
  const hitNotes = new Set(hits.map((task) => task.file)).size;

  return (
    <Stage>
      <div
        style={{
          position: 'absolute',
          left: SAFE,
          top: 380,
          width: 720,
          opacity: headline,
          transform: `translateY(${(1 - headline) * 18}px)`,
        }}
      >
        <Text variant="headline">{COPY.search}</Text>
        <div
          style={{
            marginTop: 30,
            fontFamily: FAMILY.Mono,
            fontSize: 22,
            letterSpacing: '0.03em',
            color: COLORS.muted,
            opacity: complete ? 1 : 0.5,
          }}
        >
          {hits.length} tasks in {hitNotes} notes
        </div>
      </div>
      <Column
        tasks={PROMO_TASKS}
        left={980}
        top={120}
        width={820}
        query={query}
        term={complete ? SEARCH_QUERY : undefined}
        collapse={collapse}
        opacity={headline}
      />
      <Caption>{CAPTIONS.search}</Caption>
    </Stage>
  );
}

/* -------------------------------------------------------------- evidence -- */

function EvidenceMedia({ source }: { source: EvidenceSource }) {
  if (source.kind === 'still') {
    return (
      <Img
        src={EVIDENCE_STILL}
        style={{ width: source.width, height: source.height, display: 'block' }}
      />
    );
  }
  if (!EVIDENCE_CLIP) {
    throw new Error(
      'Evidence is a clip but no clip is embedded. Put the recording at ' +
        'video/assets/captures/promo-01/entry.mp4 and run `npm run video:assets`.',
    );
  }
  return (
    <OffthreadVideo
      src={EVIDENCE_CLIP}
      muted
      startFrom={Math.round(source.inSeconds * source.fps)}
      style={{ width: source.width, height: source.height, display: 'block' }}
    />
  );
}

export function Evidence() {
  const frame = useCurrentFrame();
  const source = PROMO_EVIDENCE;
  const resolved = resolveEvidence(source, 30);
  const enter = interpolate(frame, [8, 40], [0, 1], CLAMP);
  const scale = interpolate(frame, [8, 62], [1.04, 1], CLAMP);
  const connector = interpolate(frame, [24, 56], [0, 1], CLAMP);
  const columnFade = interpolate(frame, [10, 52], [1, 0.5], CLAMP);
  const cardLeft = 800;
  const cardWidth = source.width;
  const beat = PROMO_BEATS.find((entry) => entry.id === 'evidence');
  if (beat && resolved.durationInFrames !== beat.endFrame - beat.startFrame) {
    throw new Error(
      `Evidence resolves to ${resolved.durationInFrames} frames but the evidence beat is ${beat.endFrame - beat.startFrame}. Fix one or the other.`,
    );
  }

  return (
    <Stage>
      <div
        style={{
          position: 'absolute',
          left: SAFE,
          top: 300,
          width: 520,
          opacity: columnFade,
        }}
      >
        {PROMO_TASKS.slice(0, 3).map((task) => (
          <div
            key={task.id}
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 14,
              marginBottom: 22,
            }}
          >
            <span
              style={{
                fontFamily: FAMILY.Mono,
                fontSize: 22,
                fontWeight: 600,
                letterSpacing: '0.06em',
                color: task.state === 'DONE' ? COLORS.muted : COLORS.accent,
              }}
            >
              {task.state}
            </span>
            <span
              style={{ ...textStyle('body'), fontSize: 26, color: COLORS.ink }}
            >
              {task.text}
            </span>
          </div>
        ))}
        <div
          style={{
            marginTop: 18,
            fontFamily: FAMILY.Mono,
            fontSize: 16,
            letterSpacing: '0.06em',
            color: COLORS.muted,
            opacity: 0.6,
          }}
        >
          {NOTE_COUNT} notes in the vault
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          left: 620,
          top: 444,
          height: 1,
          width: (cardLeft - 620) * connector,
          backgroundColor: COLORS.line,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: cardLeft,
          top: 200,
          width: cardWidth,
          borderRadius: 10,
          border: `1px solid ${COLORS.line}`,
          overflow: 'hidden',
          boxShadow: `0 30px 80px ${SHADOW}`,
          opacity: enter,
          transform: `scale(${scale})`,
        }}
      >
        <EvidenceMedia source={source} />
      </div>
      {source.caption ? (
        <div
          style={{
            position: 'absolute',
            left: cardLeft,
            top: 200 + (source.kind === 'still' ? source.height : 640) + 22,
            opacity: enter,
          }}
        >
          <Text variant="caption" color={COLORS.muted}>
            {source.caption}
          </Text>
        </div>
      ) : null}
      <div
        style={{
          position: 'absolute',
          left: 664,
          top: 430,
          opacity: connector,
          fontFamily: FAMILY.Mono,
          fontSize: 28,
          color: COLORS.accent,
        }}
      >
        →
      </div>
    </Stage>
  );
}

/* -------------------------------------------------------------- wordmark -- */

export function Wordmark() {
  const frame = useCurrentFrame();
  const sweep = interpolate(frame, [0, 54], [1600, -700], CLAMP);
  const sweepOpacity = interpolate(
    frame,
    [0, 8, 42, 58],
    [0, 0.22, 0.22, 0],
    CLAMP,
  );
  const typedCount = Math.round(
    interpolate(frame, [54, 80], [0, COPY.wordmark.length], CLAMP),
  );
  const tagline = interpolate(frame, [80, 98], [0, 1], CLAMP);

  return (
    <Stage>
      <div
        style={{
          position: 'absolute',
          top: 250,
          left: 0,
          width: WIDTH,
          height: 520,
          opacity: sweepOpacity,
        }}
      >
        {TASK_STATES.map((token, index) => (
          <div
            key={token}
            style={{
              position: 'absolute',
              left: sweep + index * 80,
              top: index * 128,
              whiteSpace: 'nowrap',
              fontFamily: FAMILY.Mono,
              fontSize: 92,
              fontWeight: 600,
              letterSpacing: '0.06em',
              color: index === 2 ? COLORS.muted : COLORS.accent,
            }}
          >
            {token}
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', left: SAFE, top: 408 }}>
        <span
          style={{
            fontFamily: FAMILY.Inter,
            fontSize: 116,
            fontWeight: 700,
            letterSpacing: '-0.03em',
            color: COLORS.ink,
          }}
        >
          {COPY.wordmark.slice(0, typedCount)}
        </span>
      </div>
      <div
        style={{
          position: 'absolute',
          left: SAFE,
          top: 572,
          width: 128,
          height: 2,
          backgroundColor: COLORS.accent,
          opacity: tagline,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: SAFE,
          top: 604,
          opacity: tagline,
        }}
      >
        <Text variant="lead" color={COLORS.muted}>
          {COPY.tagline}
        </Text>
      </div>
      <div
        style={{
          position: 'absolute',
          right: SAFE,
          top: 420,
          opacity: tagline,
          textAlign: 'right',
        }}
      >
        {TASK_STATES.map((token, index) => (
          <div
            key={token}
            style={{
              marginBottom: 16,
              fontFamily: FAMILY.Mono,
              fontSize: 24,
              fontWeight: 600,
              letterSpacing: '0.14em',
              color: index === 2 ? COLORS.muted : COLORS.accent,
              opacity: index === 2 ? 0.5 : 1,
            }}
          >
            {token}
          </div>
        ))}
      </div>
    </Stage>
  );
}

/* --------------------------------------------------------------- endcard -- */

export function EndCard() {
  const frame = useCurrentFrame();
  /* The lockup holds for 48 frames (1.6 s) before the fade to stage begins. */
  const fade = interpolate(frame, [48, 72], [0, 1], CLAMP);

  return (
    <Stage grid={false}>
      <div style={{ position: 'absolute', left: SAFE, top: 360 }}>
        <span
          style={{
            fontFamily: FAMILY.Inter,
            fontSize: 92,
            fontWeight: 700,
            letterSpacing: '-0.03em',
            color: COLORS.ink,
          }}
        >
          {COPY.wordmark}
        </span>
        <div
          style={{
            marginTop: 24,
            width: 128,
            height: 2,
            backgroundColor: COLORS.accent,
          }}
        />
        <div style={{ marginTop: 26 }}>
          <Text variant="lead" color={COLORS.muted}>
            {COPY.tagline}
          </Text>
        </div>
        <div
          style={{
            marginTop: 20,
            fontFamily: FAMILY.Mono,
            fontSize: 20,
            letterSpacing: '0.1em',
            color: COLORS.muted,
            opacity: 0.7,
          }}
        >
          Community plugins · MIT
        </div>
      </div>
      <AbsoluteFill style={{ backgroundColor: COLORS.stage, opacity: fade }} />
    </Stage>
  );
}
