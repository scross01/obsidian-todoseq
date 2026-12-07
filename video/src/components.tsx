/**
 * Instrument-mode components.
 *
 * These are the stylized surface: note lines, keyword tokens, a task column and
 * a stage. No Obsidian chrome is drawn anywhere here — the real app appears only
 * as an embedded capture — which is what keeps the look honest.
 */

import React from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  COLORS,
  GRID_STEP,
  HEIGHT,
  SAFE,
  SHADOW,
  TYPE,
  WIDTH,
  withAlpha,
} from '../lib/tokens';
import type { VideoTask } from '../videos/promo-01/tasks';

export const CLAMP = {
  extrapolateLeft: 'clamp',
  extrapolateRight: 'clamp',
} as const;

export const FAMILY = {
  Inter: 'Inter, ui-sans-serif, system-ui, sans-serif',
  Mono: '"Plex Mono", ui-monospace, SFMono-Regular, monospace',
} as const;

export type Variant = keyof typeof TYPE;

export function textStyle(
  variant: Variant,
  color: string = COLORS.ink,
  extra?: CSSProperties,
): CSSProperties {
  const style = TYPE[variant];
  return {
    fontFamily: FAMILY[style.family],
    fontSize: style.size,
    fontWeight: style.weight,
    lineHeight: style.lineHeight,
    letterSpacing: style.tracking,
    color,
    margin: 0,
    fontVariantNumeric: 'tabular-nums',
    ...extra,
  };
}

export function Text({
  variant = 'body',
  color,
  style,
  children,
}: {
  variant?: Variant;
  color?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return <div style={textStyle(variant, color, style)}>{children}</div>;
}

export function Stage({
  children,
  grid = true,
}: {
  children: ReactNode;
  grid?: boolean;
}) {
  const columns = Math.floor(WIDTH / GRID_STEP);
  const rows = Math.floor(HEIGHT / GRID_STEP);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.stage }}>
      {grid ? (
        <AbsoluteFill>
          {Array.from({ length: columns }, (_, index) => (
            <div
              key={`column-${index}`}
              style={{
                position: 'absolute',
                left: GRID_STEP * (index + 1),
                top: 0,
                width: 1,
                height: HEIGHT,
                backgroundColor: COLORS.line,
                opacity: index % 4 === 0 ? 0.5 : 0.16,
              }}
            />
          ))}
          {Array.from({ length: rows }, (_, index) => (
            <div
              key={`row-${index}`}
              style={{
                position: 'absolute',
                top: GRID_STEP * (index + 1),
                left: 0,
                height: 1,
                width: WIDTH,
                backgroundColor: COLORS.line,
                opacity: 0.16,
              }}
            />
          ))}
        </AbsoluteFill>
      ) : null}
      <AbsoluteFill
        style={{
          background: `radial-gradient(120% 90% at 50% 38%, ${withAlpha('#000000', 0)} 32%, ${withAlpha('#000000', 0.6)} 100%)`,
        }}
      />
      {children}
    </AbsoluteFill>
  );
}

export function Caption({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: SAFE,
        bottom: SAFE,
        display: 'flex',
        alignItems: 'center',
        gap: 16,
      }}
    >
      <div style={{ width: 26, height: 2, backgroundColor: COLORS.accent }} />
      <Text variant="caption" color={COLORS.muted}>
        {children}
      </Text>
    </div>
  );
}

/** Keywords the note renderer colours, exactly as TODOseq reads them. */
const NOTE_STATES = ['TODO', 'DOING', 'DONE', 'LATER', 'WAIT', 'NOW'];

/** Date lines, which always sit on their own line under the task. */
const NOTE_DATE_LABELS = ['SCHEDULED', 'DEADLINE', 'CLOSED', 'STARTED'];

function NoteLine({ text, size }: { text: string; size: number }) {
  const base: CSSProperties = {
    fontFamily: FAMILY.Mono,
    fontSize: size,
    letterSpacing: '0.01em',
    lineHeight: 1.55,
    whiteSpace: 'pre-wrap',
  };
  if (!text.trim()) {
    return <div style={{ height: Math.round(size * 1.55) }} />;
  }
  const [head, ...rest] = text.split(' ');
  const tail = rest.join(' ');
  const isDate =
    head.endsWith(':') && NOTE_DATE_LABELS.includes(head.slice(0, -1));

  if (isDate) {
    return (
      <div style={base}>
        <span style={{ color: COLORS.muted, opacity: 0.72 }}>{head}</span>{' '}
        <span style={{ color: COLORS.ink, opacity: 0.9 }}>{tail}</span>
      </div>
    );
  }

  if (NOTE_STATES.includes(head)) {
    const done = head === 'DONE';
    return (
      <div
        style={{
          ...base,
          color: done ? COLORS.muted : COLORS.ink,
          textDecoration: done ? 'line-through' : 'none',
          opacity: done ? 0.75 : 1,
        }}
      >
        <span
          style={{
            color: done ? COLORS.muted : COLORS.accent,
            fontWeight: 600,
          }}
        >
          {head}
        </span>
        {tail ? ` ${tail}` : ''}
      </div>
    );
  }

  return (
    <div style={{ ...base, color: COLORS.muted, opacity: 0.82 }}>{text}</div>
  );
}

/**
 * A note as the film shows it: file path, then the lines as written.
 *
 * Tasks and date lines are colour-coded from their own text, not from props, so
 * what is on screen is exactly what the vault would contain. No line gets a
 * background tint: the plugin never marks a task line that way, so the film
 * must not either.
 */
export function NoteCard({
  file,
  lines,
  width,
  fontSize = 22,
  padding = 26,
  trailing,
}: {
  file: string;
  lines: readonly string[];
  width: number;
  fontSize?: number;
  padding?: number;
  /** Typed content appended inside the card, below the last line. */
  trailing?: ReactNode;
}) {
  return (
    <div
      style={{
        width,
        boxSizing: 'border-box',
        borderRadius: 10,
        border: `1px solid ${COLORS.line}`,
        backgroundColor: withAlpha(COLORS.ink, 0.025),
        boxShadow: `0 18px 48px ${SHADOW}`,
        padding,
      }}
    >
      <div
        style={{
          fontFamily: FAMILY.Mono,
          fontSize: Math.max(13, Math.round(fontSize * 0.62)),
          letterSpacing: '0.04em',
          color: COLORS.muted,
          opacity: 0.75,
          marginBottom: Math.round(fontSize * 0.7),
        }}
      >
        {file}
      </div>
      {lines.map((line, index) => (
        <NoteLine key={`${index}-${line}`} text={line} size={fontSize} />
      ))}
      {trailing}
    </div>
  );
}

const ROW_HEIGHT = 108;

function Checkbox({ done }: { done: boolean }) {
  return (
    <div
      style={{
        width: 20,
        height: 20,
        marginTop: 3,
        borderRadius: 4,
        flex: '0 0 auto',
        border: `1px solid ${done ? COLORS.accent : COLORS.line}`,
        backgroundColor: done ? COLORS.accent : 'transparent',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {done ? (
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          style={{ display: 'block' }}
        >
          <path
            d="M1.5 6.5 L4.5 9.5 L10.5 2.5"
            fill="none"
            stroke={COLORS.onAccent}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
    </div>
  );
}

function Highlighted({ text, term }: { text: string; term?: string }) {
  if (!term) {
    return <>{text}</>;
  }
  const index = text.toLowerCase().indexOf(term.toLowerCase());
  if (index < 0) {
    return <>{text}</>;
  }
  return (
    <>
      {text.slice(0, index)}
      <span
        style={{
          color: COLORS.accentBright,
          borderBottom: `2px solid ${COLORS.accentBright}`,
          paddingBottom: 1,
        }}
      >
        {text.slice(index, index + term.length)}
      </span>
      {text.slice(index + term.length)}
    </>
  );
}

/**
 * One row of the Task List.
 *
 * The tag sits inline with the title, exactly where it sits in the note line it
 * came from; the date line under it carries only the dates. Anything else reads
 * as a tag the plugin had moved, which it never does.
 */
export function Row({
  task,
  opacity = 1,
  translateY = 0,
  term,
}: {
  task: VideoTask;
  opacity?: number;
  translateY?: number;
  term?: string;
}) {
  const done = task.state === 'DONE';
  const meta = task.meta ?? [];
  return (
    <div
      style={{
        position: 'relative',
        height: ROW_HEIGHT,
        boxSizing: 'border-box',
        display: 'flex',
        gap: 16,
        padding: '14px 24px 14px 26px',
        borderBottom: `1px solid ${COLORS.line}`,
        opacity,
        transform: `translateY(${translateY}px)`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 12,
          bottom: 12,
          width: 3,
          backgroundColor: done ? COLORS.muted : COLORS.accent,
          opacity: done ? 0.25 : 0.5,
        }}
      />
      <Checkbox done={done} />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
          minWidth: 0,
          flex: 1,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              fontFamily: FAMILY.Mono,
              fontSize: 20,
              fontWeight: 600,
              letterSpacing: '0.06em',
              color: done ? COLORS.muted : COLORS.accent,
              textDecoration: done ? 'line-through' : 'none',
            }}
          >
            {task.state}
          </span>
          {task.priority ? (
            <span
              style={{
                fontFamily: FAMILY.Mono,
                fontSize: 14,
                fontWeight: 600,
                letterSpacing: '0.04em',
                color: COLORS.muted,
                border: `1px solid ${COLORS.line}`,
                borderRadius: 4,
                padding: '1px 6px',
              }}
            >
              {task.priority}
            </span>
          ) : null}
          <span
            style={{
              fontFamily: FAMILY.Inter,
              fontSize: 25,
              color: done ? COLORS.muted : COLORS.ink,
              textDecoration: done ? 'line-through' : 'none',
            }}
          >
            <Highlighted text={task.text} term={term} />
          </span>
          {task.tag ? (
            <span
              style={{
                fontFamily: FAMILY.Mono,
                fontSize: 19,
                letterSpacing: '0.01em',
                color: COLORS.muted,
                opacity: done ? 0.55 : 0.85,
              }}
            >
              {task.tag}
            </span>
          ) : null}
        </div>
        {meta.length > 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {meta.map((entry) => (
              <span
                key={entry.label}
                style={{
                  fontFamily: FAMILY.Mono,
                  fontSize: 15,
                  letterSpacing: '0.02em',
                  color: COLORS.muted,
                }}
              >
                {entry.label}:{' '}
                <span style={{ color: COLORS.ink, opacity: 0.82 }}>
                  {entry.value}
                </span>
              </span>
            ))}
          </div>
        ) : null}
        <div
          style={{
            fontFamily: FAMILY.Mono,
            fontSize: 12,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: COLORS.muted,
            opacity: 0.45,
          }}
        >
          {task.file}:{task.line}
        </div>
      </div>
    </div>
  );
}

/**
 * The Task List filter: a row matches when its tag, title or state contains the
 * typed text, case-insensitively. The narrowing beat counts the same matches.
 */
export function matchesQuery(task: VideoTask, query: string): boolean {
  const needle = query.toLowerCase();
  return (
    (task.tag ?? '').toLowerCase().includes(needle) ||
    task.text.toLowerCase().includes(needle) ||
    task.state.toLowerCase().includes(needle)
  );
}

export interface ColumnProps {
  tasks: readonly VideoTask[];
  left: number;
  top: number;
  width?: number;
  opacity?: number;
  /** Frames to wait before the first row lands. */
  reveal?: number;
  /** Typed query. Undefined hides the search field. */
  query?: string;
  /** Substring to highlight in row text. */
  term?: string;
  /** 0 = all rows shown, 1 = every non-matching row collapsed. */
  collapse?: number;
}

export function Column({
  tasks,
  left,
  top,
  width = 800,
  opacity = 1,
  reveal = 0,
  query,
  term,
  collapse = 0,
}: ColumnProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const matches = (task: VideoTask): boolean =>
    query === undefined || matchesQuery(task, query);

  const visible = tasks.filter(matches);
  const visibleCount = visible.length;
  const visibleNotes = new Set(visible.map((task) => task.file)).size;

  return (
    <div
      style={{
        position: 'absolute',
        left,
        top,
        width,
        borderRadius: 10,
        border: `1px solid ${COLORS.line}`,
        backgroundColor: withAlpha(COLORS.ink, 0.02),
        boxShadow: `0 24px 64px ${SHADOW}`,
        overflow: 'hidden',
        opacity,
      }}
    >
      {query !== undefined ? (
        <div
          style={{
            height: 62,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '0 22px',
            borderBottom: `1px solid ${COLORS.line}`,
          }}
        >
          <div
            style={{
              width: 13,
              height: 13,
              borderRadius: 7,
              border: `1.5px solid ${COLORS.muted}`,
              opacity: 0.7,
            }}
          />
          <span
            style={{
              fontFamily: FAMILY.Mono,
              fontSize: 22,
              letterSpacing: '0.02em',
              color: COLORS.ink,
            }}
          >
            {query}
          </span>
          <span
            style={{
              width: 2,
              height: 24,
              backgroundColor: COLORS.accentBright,
            }}
          />
        </div>
      ) : null}
      <div
        style={{
          height: 54,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
          borderBottom: `1px solid ${COLORS.line}`,
        }}
      >
        <span
          style={{
            fontFamily: FAMILY.Mono,
            fontSize: 17,
            letterSpacing: '0.04em',
            color: COLORS.muted,
          }}
        >
          {visibleCount} of {tasks.length} tasks · {visibleNotes}{' '}
          {visibleNotes === 1 ? 'note' : 'notes'}
        </span>
        <span
          style={{
            fontFamily: FAMILY.Mono,
            fontSize: 16,
            letterSpacing: '0.04em',
            color: COLORS.muted,
            opacity: 0.7,
          }}
        >
          Default (file path)
        </span>
      </div>
      {tasks.map((task, index) => {
        const isVisible = matches(task);
        const enter = spring({
          frame: frame - reveal - index * 4,
          fps,
          config: { damping: 200, mass: 0.6 },
        });
        const height = isVisible ? ROW_HEIGHT : ROW_HEIGHT * (1 - collapse);
        const hiddenOpacity = interpolate(collapse, [0, 0.35], [1, 0], CLAMP);
        return (
          <div key={task.id} style={{ height, overflow: 'hidden' }}>
            <Row
              task={task}
              opacity={isVisible ? enter : hiddenOpacity}
              translateY={(1 - enter) * 10}
              term={term}
            />
          </div>
        );
      })}
    </div>
  );
}
