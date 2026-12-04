import { CENTRAL } from '../data';
import type { GameBoxScore } from './boxScore';
import { averageText, inningsTextJa } from './statsFormat';
import type { MonthlyMvpPeriod, MonthlyMvpRecord, ScheduleGame, TeamKey, Teams } from './types';

export const MONTHLY_MVP_PERIODS: readonly MonthlyMvpPeriod[] = [
  '3・4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9・10月',
];

const CENTRAL_SET = new Set<TeamKey>(CENTRAL);

export function scheduleDateToMvpPeriod(date: string): MonthlyMvpPeriod | null {
  const month = Number(date.slice(5, 7));
  if (!Number.isFinite(month) || month < 3 || month > 11) return null;
  if (month <= 4) return '3・4月';
  if (month === 5) return '5月';
  if (month === 6) return '6月';
  if (month === 7) return '7月';
  if (month === 8) return '8月';
  return '9・10月';
}

export interface PeriodBatterAgg {
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  g: number;
  ab: number;
  h: number;
  d: number;
  t: number;
  hr: number;
  rbi: number;
  bb: number;
  hbp: number;
  sf: number;
  sb: number;
}

export interface PeriodPitcherAgg {
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  g: number;
  w: number;
  l: number;
  sv: number;
  hld: number;
  ip3: number;
  er: number;
  k: number;
  h: number;
  bb: number;
}

const formatIpText = inningsTextJa;

/** One period's running totals, built from every game played in it. */
export interface MvpPeriodTotals {
  batters: Record<string, PeriodBatterAgg>;
  pitchers: Record<string, PeriodPitcherAgg>;
}

/**
 * The open periods' totals for one season. Built from every game as it is played, not from
 * the box scores a save keeps (the user's games and notable ones), so a CPU star's month
 * counts in full. A period is dropped once all its games are in.
 */
export interface MvpPeriodAggregate {
  year: number;
  periods: Partial<Record<MonthlyMvpPeriod, MvpPeriodTotals>>;
}

/** Fold freshly played games into the season's period totals. Pure; no RNG. */
export function foldGamesIntoMvpPeriods(
  aggregate: MvpPeriodAggregate | null | undefined,
  year: number,
  boxes: readonly GameBoxScore[],
): MvpPeriodAggregate {
  const periods: MvpPeriodAggregate['periods'] =
    aggregate && aggregate.year === year ? { ...aggregate.periods } : {};
  const copied = new Set<MonthlyMvpPeriod>();
  for (const box of boxes) {
    const period = scheduleDateToMvpPeriod(box.date);
    if (!period) continue;
    if (!copied.has(period)) {
      const existing = periods[period];
      periods[period] = {
        batters: { ...(existing?.batters ?? {}) },
        pitchers: { ...(existing?.pitchers ?? {}) },
      };
      copied.add(period);
    }
    const totals = periods[period]!;
    for (const line of box.batterLines) {
      const prev = totals.batters[line.playerId];
      const next: PeriodBatterAgg = prev
        ? { ...prev, teamKey: line.teamKey }
        : {
            playerId: line.playerId,
            playerName: line.name,
            teamKey: line.teamKey,
            g: 0,
            ab: 0,
            h: 0,
            d: 0,
            t: 0,
            hr: 0,
            rbi: 0,
            bb: 0,
            hbp: 0,
            sf: 0,
            sb: 0,
          };
      next.g += 1;
      next.ab += line.ab;
      next.h += line.h;
      next.d += line.d;
      next.t += line.t;
      next.hr += line.hr;
      next.rbi += line.rbi;
      next.bb += line.bb;
      next.hbp += line.hbp;
      next.sf += line.sf;
      next.sb += line.sb;
      totals.batters[line.playerId] = next;
    }
    for (const line of box.pitcherLines) {
      const prev = totals.pitchers[line.playerId];
      const next: PeriodPitcherAgg = prev
        ? { ...prev, teamKey: line.teamKey }
        : {
            playerId: line.playerId,
            playerName: line.name,
            teamKey: line.teamKey,
            g: 0,
            w: 0,
            l: 0,
            sv: 0,
            hld: 0,
            ip3: 0,
            er: 0,
            k: 0,
            h: 0,
            bb: 0,
          };
      next.g += 1;
      if (line.decision === 'W') next.w += 1;
      if (line.decision === 'L') next.l += 1;
      if (line.decision === 'S') next.sv += 1;
      if (line.decision === 'H') next.hld += 1;
      next.ip3 += line.ip3;
      next.er += line.er;
      next.k += line.k;
      next.h += line.h;
      next.bb += line.bb;
      totals.pitchers[line.playerId] = next;
    }
  }
  return { year, periods };
}

/** Drop the periods whose games are all in: their awards are decided and never change. */
export function pruneFinishedMvpPeriods(
  aggregate: MvpPeriodAggregate,
  schedule: readonly ScheduleGame[],
): MvpPeriodAggregate {
  const periods: MvpPeriodAggregate['periods'] = {};
  for (const [period, totals] of Object.entries(aggregate.periods) as Array<
    [MonthlyMvpPeriod, MvpPeriodTotals]
  >) {
    const games = schedule.filter((g) => scheduleDateToMvpPeriod(g.date) === period);
    if (games.length && games.every((g) => g.played)) continue;
    periods[period] = totals;
  }
  return { year: aggregate.year, periods };
}

/**
 * Evaluates newly completed Monthly MVP periods from the season's period totals without
 * touching RNG.
 */
export function detectCompletedMonthlyMvps(
  year: number,
  schedule: readonly ScheduleGame[],
  aggregate: MvpPeriodAggregate | null | undefined,
  _teams: Teams,
  existingHistory: readonly MonthlyMvpRecord[],
): MonthlyMvpRecord[] {
  const existingKeys = new Set(
    existingHistory.filter((r) => r.year === year).map((r) => `${r.period}:${r.league}:${r.kind}`),
  );
  const newlyCrowned: MonthlyMvpRecord[] = [];
  if (!aggregate || aggregate.year !== year) return newlyCrowned;

  for (const period of MONTHLY_MVP_PERIODS) {
    const periodGames = schedule.filter((g) => scheduleDateToMvpPeriod(g.date) === period);
    if (periodGames.length < 12) continue;
    // Only crown when every game scheduled in this period has been played
    if (periodGames.some((g) => !g.played)) continue;
    const totals = aggregate.periods[period];
    if (!totals) continue;
    const batters = new Map(Object.entries(totals.batters));
    const pitchers = new Map(Object.entries(totals.pitchers));

    for (const league of ['central', 'pacific'] as const) {
      const inLeague = (tk: TeamKey) =>
        league === 'central' ? CENTRAL_SET.has(tk) : !CENTRAL_SET.has(tk);

      if (!existingKeys.has(`${period}:${league}:bat`)) {
        let bestBat: PeriodBatterAgg | null = null;
        let bestBatScore = -Infinity;
        for (const b of batters.values()) {
          if (!inLeague(b.teamKey) || b.ab < 30) continue;
          const avg = b.h / Math.max(1, b.ab);
          const obp = (b.h + b.bb + b.hbp) / Math.max(1, b.ab + b.bb + b.hbp + b.sf);
          const tb = b.h + b.d + b.t * 2 + b.hr * 3;
          const slg = tb / Math.max(1, b.ab);
          const ops = obp + slg;
          const score = ops * 52 + b.hr * 3.1 + b.rbi * 1.15 + b.h * 0.45 + b.sb * 0.5 + avg * 18;
          if (score > bestBatScore) {
            bestBatScore = score;
            bestBat = b;
          }
        }
        if (bestBat) {
          const avgText = averageText(bestBat.h, bestBat.ab);
          newlyCrowned.push({
            year,
            period,
            league,
            kind: 'bat',
            playerId: bestBat.playerId,
            playerName: bestBat.playerName,
            teamKey: bestBat.teamKey,
            summary: `打率${avgText} ${bestBat.hr}本 ${bestBat.rbi}打点（${bestBat.h}安打）`,
          });
        }
      }

      if (!existingKeys.has(`${period}:${league}:pit`)) {
        let bestPit: PeriodPitcherAgg | null = null;
        let bestPitScore = -Infinity;
        for (const p of pitchers.values()) {
          if (!inLeague(p.teamKey) || p.ip3 < 21) continue;
          const ip = p.ip3 / 3;
          const era = (p.er * 9) / Math.max(1, ip);
          const whip = (p.h + p.bb) / Math.max(1, ip);
          const score =
            p.w * 14 -
            p.l * 5 +
            p.sv * 7.5 +
            p.hld * 5 +
            ip * 0.85 +
            p.k * 0.45 -
            era * 5.2 -
            whip * 4.5;
          if (score > bestPitScore) {
            bestPitScore = score;
            bestPit = p;
          }
        }
        if (bestPit) {
          const eraText = ((bestPit.er * 9) / Math.max(1 / 3, bestPit.ip3 / 3)).toFixed(2);
          const roleText =
            bestPit.sv >= 4
              ? `${bestPit.sv}S`
              : bestPit.hld >= 5
                ? `${bestPit.hld}H`
                : `${bestPit.w}勝${bestPit.l}敗`;
          newlyCrowned.push({
            year,
            period,
            league,
            kind: 'pit',
            playerId: bestPit.playerId,
            playerName: bestPit.playerName,
            teamKey: bestPit.teamKey,
            summary: `${roleText} 防御率${eraText} ${bestPit.k}奪三振（${formatIpText(bestPit.ip3)}）`,
          });
        }
      }
    }
  }

  return newlyCrowned;
}

export function playerMonthlyMvpRecords(
  history: readonly MonthlyMvpRecord[] | undefined,
  playerId: string,
): MonthlyMvpRecord[] {
  if (!history?.length) return [];
  return history.filter((r) => r.playerId === playerId);
}
