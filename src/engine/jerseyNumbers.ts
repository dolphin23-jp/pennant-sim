import type { SeasonTitleRecord } from './awards';
import { calcOVR } from './ratings';
import { hashSeed } from './random';
import { batterWar, fieldingContextFromPlayer, pitcherWar } from './sabermetrics';
import type { Player, PlayerStats, RetiredJerseyRecord, Team, TeamKey, Teams } from './types';

const ACE_NUMBERS = [18, 11, 17, 21, 14, 19, 16, 20, 15] as const;
const CLOSER_RELIEF_NUMBERS = [22, 13, 12, 26, 28, 29, 30, 34, 41, 47] as const;
const CATCHER_NUMBERS = [27, 2, 10, 22, 32, 37, 45, 52] as const;
const STAR_FIELDER_NUMBERS = [1, 3, 5, 6, 7, 8, 9, 23, 24, 25, 31, 51, 55] as const;
const REGULAR_FIELDER_NUMBERS = [0, 4, 33, 35, 36, 38, 42, 44, 49, 50, 53, 60, 61, 63] as const;
const YOUTH_DEPTH_NUMBERS = Array.from({ length: 65 }, (_, i) => 35 + i).filter((n) => n <= 99);

export const PRESTIGE_JERSEY_NUMBERS: ReadonlySet<number> = new Set([
  18, 11, 21, 1, 3, 5, 6, 7, 8, 9, 24, 27, 51, 55,
]);

function preferredPoolForPlayer(player: Player): readonly number[] {
  const ovr = calcOVR(player, player.isP ? undefined : player.pos);
  if (player.isP) {
    if (player.role === '先発' && ovr >= 72) return [...ACE_NUMBERS, ...CLOSER_RELIEF_NUMBERS];
    if ((player.role === 'クローザー' || player.role === 'リリーフ') && ovr >= 70) {
      return [...CLOSER_RELIEF_NUMBERS, ...ACE_NUMBERS];
    }
    return [...YOUTH_DEPTH_NUMBERS, ...CLOSER_RELIEF_NUMBERS];
  }
  if (player.pos === '捕手' && ovr >= 66) return [...CATCHER_NUMBERS, ...REGULAR_FIELDER_NUMBERS];
  if (ovr >= 74) return [...STAR_FIELDER_NUMBERS, ...REGULAR_FIELDER_NUMBERS];
  if (ovr >= 64) return [...REGULAR_FIELDER_NUMBERS, ...YOUTH_DEPTH_NUMBERS];
  return [...YOUTH_DEPTH_NUMBERS, ...REGULAR_FIELDER_NUMBERS];
}

function pickAvailableNumber(
  player: Player,
  used: Set<number>,
  retired: ReadonlySet<number>,
): number {
  const pool = preferredPoolForPlayer(player);
  const seed = hashSeed(`jersey:v1:${player.id}`);
  for (let offset = 0; offset < pool.length; offset += 1) {
    const candidate = pool[(seed + offset) % pool.length]!;
    if (!used.has(candidate) && !retired.has(candidate)) return candidate;
  }
  for (let num = 0; num <= 99; num += 1) {
    const candidate = (seed + num) % 100;
    if (!used.has(candidate) && !retired.has(candidate)) return candidate;
  }
  return seed % 100;
}

/**
 * Ensures every player on `team` holds a valid, unique jersey number (0-99) that does not
 * collide with teammates or the club's retired numbers (#9). Preserves existing valid numbers.
 */
export function ensureTeamJerseyNumbers(
  team: Team,
  retiredNumbers: readonly RetiredJerseyRecord[] = [],
): Team {
  const retiredSet = new Set(
    retiredNumbers.filter((r) => r.teamKey === team.key).map((r) => r.number),
  );
  const used = new Set<number>();

  // Sort stars/veterans first when resolving collisions so established players keep their numbers.
  const all = [...team.pitchers, ...team.fielders];
  const prioritized = [...all].sort(
    (a, b) =>
      calcOVR(b, b.isP ? undefined : b.pos) +
      b.age * 0.4 -
      (calcOVR(a, a.isP ? undefined : a.pos) + a.age * 0.4),
  );

  const assigned = new Map<string, number>();
  let changed = false;

  for (const player of prioritized) {
    const existing = player.jerseyNumber;
    if (
      typeof existing === 'number' &&
      Number.isInteger(existing) &&
      existing >= 0 &&
      existing <= 99 &&
      !used.has(existing) &&
      !retiredSet.has(existing)
    ) {
      used.add(existing);
      assigned.set(player.id, existing);
    }
  }

  for (const player of prioritized) {
    if (assigned.has(player.id)) continue;
    const nextNum = pickAvailableNumber(player, used, retiredSet);
    used.add(nextNum);
    assigned.set(player.id, nextNum);
    changed = true;
  }

  if (!changed) return team;

  return {
    ...team,
    pitchers: team.pitchers.map((p) =>
      p.jerseyNumber === assigned.get(p.id) ? p : { ...p, jerseyNumber: assigned.get(p.id) },
    ),
    fielders: team.fielders.map((p) =>
      p.jerseyNumber === assigned.get(p.id) ? p : { ...p, jerseyNumber: assigned.get(p.id) },
    ),
  };
}

export function ensureAllTeamsJerseyNumbers(
  teams: Teams,
  retiredNumbers: readonly RetiredJerseyRecord[] = [],
): Teams {
  let anyChanged = false;
  const out = { ...teams };
  for (const key of Object.keys(teams) as TeamKey[]) {
    const nextTeam = ensureTeamJerseyNumbers(teams[key], retiredNumbers);
    if (nextTeam !== teams[key]) {
      out[key] = nextTeam;
      anyChanged = true;
    }
  }
  return anyChanged ? out : teams;
}

export interface JerseyInheritanceSuggestion {
  player: Player;
  currentNumber: number;
  suggestedNumber: number;
  badgeLabel: string;
}

/** Suggests breakout youngsters eligible to inherit an open prestige jersey number (#9). */
export function suggestJerseyInheritance(
  team: Team,
  retiredNumbers: readonly RetiredJerseyRecord[] = [],
  limit = 3,
): JerseyInheritanceSuggestion[] {
  const retiredSet = new Set(
    retiredNumbers.filter((r) => r.teamKey === team.key).map((r) => r.number),
  );
  const used = new Set(
    [...team.pitchers, ...team.fielders]
      .map((p) => p.jerseyNumber)
      .filter((n): n is number => typeof n === 'number'),
  );

  const candidates = [...team.pitchers, ...team.fielders]
    .filter((p) => {
      const num = p.jerseyNumber ?? 50;
      const ovr = calcOVR(p, p.isP ? undefined : p.pos);
      return p.age <= 27 && num >= 32 && ovr >= 71;
    })
    .sort((a, b) => calcOVR(b, b.isP ? undefined : b.pos) - calcOVR(a, a.isP ? undefined : a.pos));

  const suggestions: JerseyInheritanceSuggestion[] = [];
  const claimed = new Set<number>();

  for (const player of candidates) {
    if (suggestions.length >= limit) break;
    const targetPool = player.isP
      ? player.role === 'クローザー'
        ? [22, 13, 11, 18, 21]
        : [18, 11, 21, 17, 14]
      : player.pos === '捕手'
        ? [27, 2, 10]
        : (player.p.pw ?? 50) >= 75
          ? [3, 5, 8, 25, 55, 1]
          : [1, 6, 7, 9, 24, 51, 3];
    const open = targetPool.find((n) => !used.has(n) && !retiredSet.has(n) && !claimed.has(n));
    if (open === undefined) continue;
    claimed.add(open);
    const badgeLabel =
      open === 18
        ? 'エースナンバー継承'
        : open === 1 || open === 3 || open === 6 || open === 51 || open === 55
          ? '看板背番号継承'
          : '主力背番号昇格';
    suggestions.push({
      player,
      currentNumber: player.jerseyNumber ?? 50,
      suggestedNumber: open,
      badgeLabel,
    });
  }

  return suggestions;
}

/**
 * 8b: a newcomer's number at the new club, decided as the player joins (so the press
 * conference shows the number the player will wear): the number brought along is kept only
 * when no teammate wears it and the club has not retired it; otherwise the player takes a
 * free one. Teammates keep theirs, as a newcomer does not take a number already worn.
 */
export function welcomeJerseyNumber(
  team: Team,
  playerId: string,
  retiredNumbers: readonly RetiredJerseyRecord[] = [],
): Team {
  const all = [...team.pitchers, ...team.fielders];
  const newcomer = all.find((player) => player.id === playerId);
  if (!newcomer) return team;
  const number = newcomer.jerseyNumber;
  const clash =
    number == null ||
    all.some((player) => player.id !== playerId && player.jerseyNumber === number) ||
    retiredNumbers.some((record) => record.teamKey === team.key && record.number === number);
  const cleared = (player: Player): Player =>
    player.id === playerId ? { ...player, jerseyNumber: undefined } : player;
  const base = clash
    ? { ...team, pitchers: team.pitchers.map(cleared), fielders: team.fielders.map(cleared) }
    : team;
  return ensureTeamJerseyNumbers(base, retiredNumbers);
}

/** Assigns a new jersey number to `playerId` on `team`, swapping if another teammate holds it. */
export function assignPlayerJerseyNumber(
  team: Team,
  playerId: string,
  newNumber: number,
  retiredNumbers: readonly RetiredJerseyRecord[] = [],
): Team {
  if (!Number.isInteger(newNumber) || newNumber < 0 || newNumber > 99) return team;
  if (retiredNumbers.some((r) => r.teamKey === team.key && r.number === newNumber)) return team;

  const all = [...team.pitchers, ...team.fielders];
  const target = all.find((p) => p.id === playerId);
  if (!target) return team;
  const oldNumber = target.jerseyNumber ?? 99;
  const holder = all.find((p) => p.id !== playerId && p.jerseyNumber === newNumber);

  const mapPlayer = (p: Player): Player => {
    if (p.id === playerId) return { ...p, jerseyNumber: newNumber };
    if (holder && p.id === holder.id) return { ...p, jerseyNumber: oldNumber };
    return p;
  };

  return {
    ...team,
    pitchers: team.pitchers.map(mapPlayer),
    fielders: team.fielders.map(mapPlayer),
  };
}

export interface RetiredNumberEligibility {
  eligible: boolean;
  reason: string;
  careerLine: string;
}

/** Evaluates whether a retiring or retired club legend qualifies for 永久欠番 (#9). */
export function evaluateRetiredNumberEligibility(
  player: Player,
  careerStats: PlayerStats | undefined,
  titles: readonly SeasonTitleRecord[] = [],
): RetiredNumberEligibility {
  const playerTitles = titles.filter((t) => t.playerId === player.id).length;

  if (!player.isP && careerStats?.type === 'bat') {
    const war = batterWar(careerStats, fieldingContextFromPlayer(player));
    const avg =
      careerStats.ab > 0 ? (careerStats.h / careerStats.ab).toFixed(3).replace(/^0/, '') : '.000';
    const careerLine = `通算${careerStats.g}試合 ${careerStats.h}安打 ${careerStats.hr}本 ${careerStats.rbi}打点 率${avg} WAR ${war.toFixed(1)}`;
    if (careerStats.h >= 2000) {
      return { eligible: true, reason: `通算${careerStats.h}安打の金字塔`, careerLine };
    }
    if (careerStats.hr >= 400) {
      return { eligible: true, reason: `通算${careerStats.hr}本塁打の球団伝説`, careerLine };
    }
    if (war >= 35) {
      return { eligible: true, reason: `通算WAR ${war.toFixed(1)}の球団象徴`, careerLine };
    }
    if (playerTitles >= 3 && careerStats.h >= 1400) {
      return {
        eligible: true,
        reason: `個人タイトル${playerTitles}冠＆通算${careerStats.h}安打`,
        careerLine,
      };
    }
    return { eligible: false, reason: '', careerLine };
  }

  if (player.isP && careerStats?.type === 'pit') {
    const war = pitcherWar(careerStats);
    const ip = careerStats.ip3 / 3;
    const era = ip > 0 ? ((careerStats.er * 9) / ip).toFixed(2) : '0.00';
    const careerLine = `通算${careerStats.g}登板 ${careerStats.w}勝${careerStats.l}敗 ${careerStats.sv}S 防${era} WAR ${war.toFixed(1)}`;
    if (careerStats.w >= 180) {
      return { eligible: true, reason: `通算${careerStats.w}勝の大エース`, careerLine };
    }
    if (careerStats.sv >= 250) {
      return { eligible: true, reason: `通算${careerStats.sv}セーブの絶対的守護神`, careerLine };
    }
    if (war >= 32) {
      return {
        eligible: true,
        reason: `通算WAR ${war.toFixed(1)}の球団史に残る大黒柱`,
        careerLine,
      };
    }
    if (playerTitles >= 3 && (careerStats.w >= 120 || careerStats.sv >= 180)) {
      return { eligible: true, reason: `個人タイトル${playerTitles}冠の名投手`, careerLine };
    }
    return { eligible: false, reason: '', careerLine };
  }

  return { eligible: false, reason: '', careerLine: '通算記録集計外' };
}
