import { CENTRAL } from '../data';
import type { GameBoxScore } from './boxScore';
import { averageText } from './statsFormat';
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

interface PeriodBatterAgg {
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

interface PeriodPitcherAgg {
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

function formatIpText(ip3: number): string {
  const whole = Math.floor(ip3 / 3);
  const rem = ip3 % 3;
  return rem === 0 ? `${whole}回` : `${whole}回${rem}/3`;
}

/**
 * Evaluates newly completed Monthly MVP periods from box scores without touching RNG.
 */
export function detectCompletedMonthlyMvps(
  year: number,
  schedule: readonly ScheduleGame[],
  boxScores: Record<string, GameBoxScore>,
  _teams: Teams,
  existingHistory: readonly MonthlyMvpRecord[],
): MonthlyMvpRecord[] {
  const existingKeys = new Set(
    existingHistory.filter((r) => r.year === year).map((r) => `${r.period}:${r.league}:${r.kind}`),
  );
  const newlyCrowned: MonthlyMvpRecord[] = [];

  for (const period of MONTHLY_MVP_PERIODS) {
    const periodGames = schedule.filter((g) => scheduleDateToMvpPeriod(g.date) === period);
    if (periodGames.length < 12) continue;
    // Only crown when every game scheduled in this period has been played
    if (periodGames.some((g) => !g.played)) continue;

    const batters = new Map<string, PeriodBatterAgg>();
    const pitchers = new Map<string, PeriodPitcherAgg>();

    for (const game of periodGames) {
      const box = boxScores[game.id];
      if (!box) continue;
      for (const line of box.batterLines) {
        const prev = batters.get(line.playerId) ?? {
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
        prev.g += 1;
        prev.ab += line.ab;
        prev.h += line.h;
        prev.d += line.d;
        prev.t += line.t;
        prev.hr += line.hr;
        prev.rbi += line.rbi;
        prev.bb += line.bb;
        prev.hbp += line.hbp;
        prev.sf += line.sf;
        prev.sb += line.sb;
        batters.set(line.playerId, prev);
      }

      for (const line of box.pitcherLines) {
        const prev = pitchers.get(line.playerId) ?? {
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
        prev.g += 1;
        if (line.decision === 'W') prev.w += 1;
        if (line.decision === 'L') prev.l += 1;
        if (line.decision === 'S') prev.sv += 1;
        if (line.decision === 'H') prev.hld += 1;
        prev.ip3 += line.ip3;
        prev.er += line.er;
        prev.k += line.k;
        prev.h += line.h;
        prev.bb += line.bb;
        pitchers.set(line.playerId, prev);
      }
    }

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
