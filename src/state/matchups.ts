import type { AtBatResult, GamePlayLog } from '../engine';

/**
 * This season's plate appearances between a batter and a pitcher, for the live viewer's
 * at-bat card (「この投手との今季対戦」). Only the user's club's games are counted, from
 * their play logs: the card is shown for those games, and the whole league's pairs would
 * make the save a good deal bigger. Postseason games are not counted.
 */
export interface MatchupLine {
  pa: number;
  ab: number;
  h: number;
  hr: number;
  /** Walks and hit batsmen. */
  bb: number;
  k: number;
}

/** Each pair as [pa, ab, h, hr, bb, k], keyed by `matchupKey`: kept short for the save. */
export type MatchupTally = [number, number, number, number, number, number];

export interface MatchupLedger {
  year: number;
  pairs: Record<string, MatchupTally>;
}

export const matchupKey = (batterId: string, pitcherId: string): string =>
  `${batterId}>${pitcherId}`;

const NOT_AT_BAT = new Set<AtBatResult>(['BB', 'HBP', 'SH', 'SF']);
const HITS = new Set<AtBatResult>(['1B', '2B', '3B', 'HR']);
/** Steals and runners caught are logged against the batter at the plate but are not the
 * batter's plate appearances. */
const RUNNING = new Set<AtBatResult>(['SB', 'CS']);

/** What one play adds to its pair, or null for a play that is not a plate appearance. */
export function matchupDelta(result: AtBatResult): MatchupTally | null {
  if (RUNNING.has(result)) return null;
  return [
    1,
    NOT_AT_BAT.has(result) ? 0 : 1,
    HITS.has(result) ? 1 : 0,
    result === 'HR' ? 1 : 0,
    result === 'BB' || result === 'HBP' ? 1 : 0,
    result === 'K' ? 1 : 0,
  ];
}

/** Every plate appearance of a game, batter by pitcher. */
export function* logMatchups(
  log: GamePlayLog,
): Generator<{ batterId: string; pitcherId: string; delta: MatchupTally }> {
  for (const half of log.halves)
    for (const event of half.events) {
      if (!('play' in event)) continue;
      const { play } = event;
      const delta = matchupDelta(play.result);
      if (!delta || !play.batterId || !play.pitcherId) continue;
      yield { batterId: play.batterId, pitcherId: play.pitcherId, delta };
    }
}

/** The season's ledger with these games' plate appearances added (a new one for a new
 * season: last season's pairs are dropped). */
export function withMatchups(
  ledger: MatchupLedger | null | undefined,
  year: number,
  logs: Iterable<GamePlayLog>,
): MatchupLedger | null {
  const pairs: Record<string, MatchupTally> = ledger?.year === year ? { ...ledger.pairs } : {};
  let added = false;
  for (const log of logs)
    for (const { batterId, pitcherId, delta } of logMatchups(log)) {
      const key = matchupKey(batterId, pitcherId);
      const before = pairs[key] ?? [0, 0, 0, 0, 0, 0];
      pairs[key] = before.map((value, index) => value + delta[index]!) as MatchupTally;
      added = true;
    }
  if (!added) return ledger?.year === year ? ledger : null;
  return { year, pairs };
}

const toLine = ([pa, ab, h, hr, bb, k]: MatchupTally): MatchupLine => ({ pa, ab, h, hr, bb, k });

/**
 * The pair's season as it stood before a game: the ledger less `later`, the play logs of that
 * game and every later one of the user's club. Null when the ledger is another season's.
 */
export function matchupBefore(
  ledger: MatchupLedger | null | undefined,
  year: number,
  batterId: string,
  pitcherId: string,
  later: readonly GamePlayLog[],
): MatchupLine | null {
  if (!ledger || ledger.year !== year) return null;
  let tally: MatchupTally = ledger.pairs[matchupKey(batterId, pitcherId)] ?? [0, 0, 0, 0, 0, 0];
  for (const log of later)
    for (const play of logMatchups(log))
      if (play.batterId === batterId && play.pitcherId === pitcherId)
        tally = tally.map((value, index) => value - play.delta[index]!) as MatchupTally;
  return toLine(tally.map((value) => Math.max(0, value)) as MatchupTally);
}
