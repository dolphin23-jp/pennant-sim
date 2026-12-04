import { FORM_BALANCE } from '../data';
import { clamp, random } from './random';
import type {
  AccumulatedStats,
  AtBatLogEntry,
  FormLevel,
  PlayerStats,
  Player,
  Team,
} from './types';

/**
 * 調子 (form): a number from -10 to 10 on every player. After each game played it keeps
 * `persistence` of where it was, takes a random step, and moves with how the game went
 * against the player's own season so far, so a hot streak is results running ahead of the
 * player's usual and it fades. Talent alone never makes a player hot. It moves a plate appearance by `effectPerPoint` a point, the same both
 * ways, so the league stays where it is.
 */

const LIMIT = FORM_BALANCE.limit;

/** A player's form, -10 to 10 (0 for one who has none yet). */
export function formOf(player: Pick<Player, 'form'>): number {
  const form = Number(player.form ?? 0);
  return Number.isFinite(form) ? clamp(form, -LIMIT, LIMIT) : 0;
}

/** The factor form puts on the player's side of a plate appearance. */
export function formMultiplier(player: Pick<Player, 'form'>): number {
  return 1 + formOf(player) * FORM_BALANCE.effectPerPoint;
}

export const FORM_LEVEL_LABEL: Record<FormLevel, string> = {
  hot: '絶好調',
  good: '好調',
  even: '普通',
  bad: '不調',
  cold: '絶不調',
};

export function formLevel(form: number): FormLevel {
  const { labels } = FORM_BALANCE;
  if (form >= labels.hot) return 'hot';
  if (form >= labels.good) return 'good';
  if (form <= labels.cold) return 'cold';
  if (form <= labels.bad) return 'bad';
  return 'even';
}

const VALUE = FORM_BALANCE.outcomeValue;

/** What a plate appearance's outcome is worth on the batter's side; null for a steal. */
function outcomeValue(result: string): number | null {
  switch (result) {
    case 'SB':
    case 'CS':
      return null;
    case 'BB':
    case 'HBP':
      return VALUE.walk;
    case '1B':
      return VALUE.single;
    case '2B':
      return VALUE.double;
    case '3B':
      return VALUE.triple;
    case 'HR':
      return VALUE.homeRun;
    default:
      return 0;
  }
}

/** What a plate appearance is usually worth for this player (to the batter, or against the
 * pitcher) this season so far; null until there are FORM_BALANCE.minimumSample of them. */
export function usualOutcomeValue(stats: PlayerStats | undefined): number | null {
  if (!stats) return null;
  if (stats.type === 'bat') {
    if (stats.pa < FORM_BALANCE.minimumSample) return null;
    const value =
      VALUE.walk * (stats.bb + stats.hbp) +
      VALUE.single * stats.s +
      VALUE.double * stats.d +
      VALUE.triple * stats.t +
      VALUE.homeRun * stats.hr;
    return value / stats.pa;
  }
  if (stats.bf < FORM_BALANCE.minimumSample) return null;
  const value =
    VALUE.walk * (stats.bb + stats.hbp) +
    VALUE.otherHit * Math.max(0, stats.h - stats.hr) +
    VALUE.homeRun * stats.hr;
  return value / stats.bf;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * The club after a game: everyone who batted or pitched has a new form, from the game's
 * outcomes against `season` (the season before this game); everyone else drifts back toward
 * even. Players with nothing to change keep their object.
 */
export function updateTeamForm(
  team: Team,
  atBatLog: readonly AtBatLogEntry[],
  season: AccumulatedStats,
): Team {
  const batting = new Map<string, number[]>();
  const pitching = new Map<string, number[]>();
  for (const entry of atBatLog) {
    const value = outcomeValue(entry.result);
    if (value === null) continue;
    if (entry.bSide === team.key) {
      const list = batting.get(entry.batterId) ?? [];
      list.push(value);
      batting.set(entry.batterId, list);
    }
    if (entry.pSide === team.key) {
      const list = pitching.get(entry.pitcherId) ?? [];
      list.push(value);
      pitching.set(entry.pitcherId, list);
    }
  }
  const update = (player: Player, values: number[] | undefined, side: 1 | -1): Player => {
    const current = formOf(player);
    if (!values?.length) {
      if (current === 0) return player;
      const drifted = round2(current * (1 - FORM_BALANCE.restDecayPerGame));
      return { ...player, form: Math.abs(drifted) < 0.05 ? 0 : drifted };
    }
    const usual = usualOutcomeValue(season[player.id]);
    const residual =
      usual === null ? 0 : values.reduce((total, value) => total + (value - usual), 0) * side;
    const result = (FORM_BALANCE.resultWeight * residual) / Math.sqrt(values.length / 4);
    const step = (random() * 2 - 1) * FORM_BALANCE.noise;
    const form = round2(clamp(current * FORM_BALANCE.persistence + result + step, -LIMIT, LIMIT));
    return form === player.form ? player : { ...player, form };
  };
  return {
    ...team,
    fielders: team.fielders.map((player) => update(player, batting.get(player.id), 1)),
    pitchers: team.pitchers.map((player) => update(player, pitching.get(player.id), -1)),
  };
}

/** The form level of each player in `ids` on the two clubs, for those not 普通. */
export function formLevelsOf(
  teams: readonly Team[],
  ids: ReadonlySet<string>,
): Record<string, FormLevel> {
  const levels: Record<string, FormLevel> = {};
  for (const team of teams)
    for (const player of [...team.fielders, ...team.pitchers]) {
      if (!ids.has(player.id)) continue;
      const level = formLevel(formOf(player));
      if (level !== 'even') levels[player.id] = level;
    }
  return levels;
}
