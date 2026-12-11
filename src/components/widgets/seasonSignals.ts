import type { TeamKey } from '../../engine';

/*
 * The pure decisions behind the in-season signals (season-signals.css): when the magic
 * number board plays its light-up, which streaks burn or rain, where the All-Star card's
 * star confetti falls, and what a monthly MVP notice's calendar page shows.
 */

/* --- Magic number board: 点灯 ------------------------------------------------ */

/** What the browser remembers of one club's magic number in one season of one world. */
export type MagicLampMemory = 'lit' | 'out';

const MAGIC_LAMP_PREFIX = 'pennant-sim:magicLamp';

/**
 * The preference key (preferenceStore) for a club's magic number in one season of one world,
 * built like the pennant clinch's key (world, year, club) so a new world or a new season
 * starts dark. Null before the world has an id, when there is nothing to remember it under.
 */
export function magicLampKey(worldId: string, year: number, team: TeamKey): string | null {
  if (!worldId || !Number.isFinite(year)) return null;
  return `${MAGIC_LAMP_PREFIX}:${worldId}:${year}:${team}`;
}

/** A stored value read back: anything but the two known words counts as never lit. */
export function parseMagicLamp(raw: string | null | undefined): MagicLampMemory | null {
  return raw === 'lit' || raw === 'out' ? raw : null;
}

/**
 * One look at the board. The light-up plays when the number is shown and was not lit when
 * last seen: the first time it appears in a season, and again if it went out (a rival won
 * back control of its own fate) and has lit once more, as the game's own 「マジック点灯」
 * notice does. While it stays lit, or stays dark, nothing plays. `memory` is what to store
 * next (unchanged when it is the same as before).
 */
export function magicLampStep(
  memory: MagicLampMemory | null,
  shown: boolean,
): { lightUp: boolean; memory: MagicLampMemory | null } {
  if (shown) return { lightUp: memory !== 'lit', memory: 'lit' };
  return { lightUp: false, memory: memory === 'lit' ? 'out' : memory };
}

/* --- Streaks: fire and rain -------------------------------------------------- */

export type StreakSignal = 'fire' | 'rain';

/** The run of straight wins (or losses) from which the streak burns (or rains). */
export const STREAK_SIGNAL_FROM = 3;

/**
 * The icon for a streak as deriveTeamForm writes it ("3連勝", "2連敗", "1分", "-"): a flame
 * from three straight wins, a rain cloud from three straight losses, nothing otherwise (a
 * shorter run, a tie, no game yet, or any text it does not recognise).
 */
export function streakSignal(streak: string | null | undefined): StreakSignal | null {
  const match = /^(\d+)連(勝|敗)$/.exec((streak ?? '').trim());
  if (!match || Number(match[1]) < STREAK_SIGNAL_FROM) return null;
  return match[2] === '勝' ? 'fire' : 'rain';
}

/* --- All-Star: star confetti ------------------------------------------------- */

/** Cells in confetti-stars.webp: three gold ribbon curls, then 27 stars. */
export const CONFETTI_ATLAS_PIECES = 30;
const CONFETTI_FIRST_STAR = 3;

export interface ConfettiPiece {
  /** The atlas cell, 0-29. */
  piece: number;
  /** Left edge, as a percentage of the card's width. */
  x: number;
  /** Seconds, negative: each piece starts part-way through its fall. */
  delay: number;
  /** Seconds for one fall. */
  duration: number;
  /** Pixels. */
  size: number;
  /** Pixels of sideways sway over a fall, either way. */
  drift: number;
  /** 1 or -1: which way it turns. */
  spin: 1 | -1;
}

/**
 * The card's confetti: mostly stars, every fifth piece a ribbon curl, spread across the card
 * and staggered so no two fall in step. The spread is fixed, not random, so a re-render does
 * not reshuffle it (as SeasonDrift).
 */
export function allStarConfetti(count = 16): ConfettiPiece[] {
  const stars = CONFETTI_ATLAS_PIECES - CONFETTI_FIRST_STAR;
  return Array.from({ length: count }, (_, index) => ({
    piece:
      index % 5 === 4
        ? Math.floor(index / 5) % CONFETTI_FIRST_STAR
        : CONFETTI_FIRST_STAR + ((index * 11) % stars),
    x: ((index * 41) % 97) + 1.5,
    delay: -Number(((index * 1.73) % 10).toFixed(2)),
    duration: 8 + ((index * 5) % 6),
    size: 11 + ((index * 7) % 10),
    drift: ((index * 29) % 60) - 30,
    spin: index % 2 ? 1 : -1,
  }));
}

/* --- Monthly MVP: the calendar page ------------------------------------------ */

export interface MonthlyMvpCalendar {
  year: number;
  /** The month as the page shows it: "5", or "3・4" and "9・10" for the two-month periods. */
  month: string;
  /** 打者 or 投手. */
  kind: string;
}

/**
 * The calendar page for a monthly MVP notice, read from its id
 * (`mmvp:<year>:<period>:<league>:<bat|pit>`, runtime.ts), whose period is the award's own
 * ("5月", "3・4月"). Null for any other notice or an id it cannot read.
 */
export function monthlyMvpCalendar(noticeId: string): MonthlyMvpCalendar | null {
  const [prefix, year, period, , kind] = noticeId.split(':');
  if (prefix !== 'mmvp' || !year || !period) return null;
  const month = /^(\d{1,2}(?:・\d{1,2})?)月$/.exec(period)?.[1];
  const numericYear = Number(year);
  if (!month || !Number.isInteger(numericYear)) return null;
  return {
    year: numericYear,
    month,
    kind: kind === 'pit' ? '投手' : kind === 'bat' ? '打者' : '',
  };
}
