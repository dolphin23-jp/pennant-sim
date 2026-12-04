import {
  batterWar,
  fip,
  formatSignedRuns,
  formatWar,
  isolatedPower,
  kMinusBbPct,
  pitcherWar,
  uzr,
  woba,
  wrcPlus,
  type FieldingContext,
} from './sabermetrics';
import type { BatterStats, PitcherStats, PlayerStats, TeamKey } from './types';

export interface StatItem {
  label: string;
  value: string;
  description?: string;
  elite?: boolean;
  power?: boolean;
}

export interface YearlyRow {
  year: string;
  stats: PlayerStats;
  teamKey?: TeamKey;
  teamName?: string;
  teamAbbreviation?: string;
  context?: FieldingContext;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isPlayerStats = (value: unknown): value is PlayerStats =>
  isRecord(value) && (value.type === 'bat' || value.type === 'pit');

export const formatRate = (rate: number): string =>
  Number.isFinite(rate) ? rate.toFixed(3).replace(/^0/, '') : '.---';

export const averageText = (hits: number, atBats: number): string =>
  atBats > 0 ? formatRate(hits / atBats) : '.---';

// Batting average and earned run average were each open-coded in a dozen places, which
// made them impossible to change in one step. Both now live here.
export const battingAverage = (stats: BatterStats): number | null =>
  stats.ab > 0 ? stats.h / stats.ab : null;

export const earnedRunAverage = (stats: PitcherStats): number | null =>
  stats.ip3 > 0 ? (stats.er * 27) / stats.ip3 : null;

export const inningsText = (outs: number): string => {
  const innings = Math.floor(outs / 3);
  const remainder = outs % 3;
  return `${innings}${remainder ? `.${remainder}` : ''}`;
};

/** Innings the way Japanese box scores and articles write them: 7回1/3, 2/3回, 9回. */
export const inningsTextJa = (outs: number): string => {
  const innings = Math.floor(outs / 3);
  const remainder = outs % 3;
  if (!remainder) return `${innings}回`;
  return innings ? `${innings}回${remainder}/3` : `${remainder}/3回`;
};

/** 2026-04-03 → 4月3日 (the year is left out; the surrounding text carries it). */
export const monthDayJa = (date: string): string => {
  const [, month, day] = date.split('-').map(Number);
  return month && day ? `${month}月${day}日` : date;
};

/** The outs the way a broadcast or scorecard says them: 無死, 一死, 二死. */
export const outsLabelJa = (outs: number): string =>
  outs <= 0 ? '無死' : outs === 1 ? '一死' : outs === 2 ? '二死' : '三死';

/** A pitching line for prose: 「7回1/3を2失点」「1回を無失点」. */
export const pitchingLineJa = (outs: number, runs: number): string =>
  `${inningsTextJa(outs)}を${runs > 0 ? `${runs}失点` : '無失点'}`;

export const babip = (stats: BatterStats): number | null => {
  const denominator = stats.ab - stats.k - stats.hr;
  return denominator > 0 ? (stats.h - stats.hr) / denominator : null;
};

// Official formula: (H + BB + HBP) / (AB + BB + HBP + SF). Hit-by-pitch was missing from
// both sides until season stats started tracking it.
export const onBasePercentage = (stats: BatterStats): number | null => {
  const denominator = stats.ab + stats.bb + stats.hbp + stats.sf;
  return denominator > 0 ? (stats.h + stats.bb + stats.hbp) / denominator : null;
};

export const sluggingPercentage = (stats: BatterStats): number | null => {
  if (stats.ab <= 0) return null;
  const totalBases = stats.s + stats.d * 2 + stats.t * 3 + stats.hr * 4;
  return totalBases / stats.ab;
};

export const ops = (stats: BatterStats): number | null => {
  const obp = onBasePercentage(stats);
  const slugging = sluggingPercentage(stats);
  return obp === null || slugging === null ? null : obp + slugging;
};

export const whip = (stats: PitcherStats): number | null =>
  stats.ip3 > 0 ? ((stats.h + stats.bb) * 3) / stats.ip3 : null;

export const strikeoutsPerNine = (stats: PitcherStats): number | null =>
  stats.ip3 > 0 ? (stats.k * 27) / stats.ip3 : null;

/**
 * NPB official Hold Points (HP = ホールド H + 救援勝利 救援W).
 * Falls back gracefully for legacy lines without `rw`: pure relievers (`gs === 0`) count all
 * `w` as relief wins, while starter/swingman legacy lines use `hld`.
 */
export function holdPoints(stats: Pick<PitcherStats, 'hld' | 'rw' | 'w' | 'gs'>): number {
  if (typeof stats.rw === 'number' && stats.rw > 0) {
    return stats.hld + stats.rw;
  }
  if (stats.rw === undefined && stats.gs === 0 && stats.w > 0) {
    return stats.hld + stats.w;
  }
  return stats.hld + (stats.rw ?? 0);
}

// QS率は登板ごとの投球回と自責点が必要だが、現行PitcherStatsはシーズン累計のみのため算出しない。
export function statItems(stats: PlayerStats | undefined, context?: FieldingContext): StatItem[] {
  if (!stats) return [];
  if (stats.type === 'pit') {
    const era = earnedRunAverage(stats);
    const calculatedWhip = whip(stats);
    const k9 = strikeoutsPerNine(stats);
    const calculatedFip = fip(stats);
    const kBb = kMinusBbPct(stats);
    const war = pitcherWar(stats);
    const hp = holdPoints(stats);
    return [
      { label: '登板', value: String(stats.g) },
      { label: '先発', value: String(stats.gs) },
      { label: '勝敗', value: `${stats.w}勝 ${stats.l}敗`, elite: stats.w >= 10 },
      {
        label: '防御率',
        value: era === null ? '-.--' : era.toFixed(2),
        elite: era !== null && era < 3,
      },
      { label: '投球回', value: inningsText(stats.ip3) },
      { label: '奪三振', value: String(stats.k), elite: stats.k >= 100 },
      {
        label: 'WAR',
        description:
          '代替可能選手に比べて何勝分の価値を上積みしたかを表す総合指標（簡易FIP/失点ベース）です。',
        value: formatWar(war),
        elite: war >= 3.5,
      },
      {
        label: 'FIP',
        description:
          '被本塁打・与四死球・奪三振のみから算出する、守備の影響を除いた防御率指標です。',
        value: calculatedFip === null ? '-.--' : calculatedFip.toFixed(2),
        elite: calculatedFip !== null && calculatedFip < 3.0,
      },
      {
        label: 'K-BB%',
        description: '奪三振率から与四球率を引いた、投手の支配力を示す指標です（15%以上で優秀）。',
        value: kBb === null ? '-. -%' : `${kBb.toFixed(1)}%`,
        elite: kBb !== null && kBb >= 16,
      },
      {
        label: 'WHIP',
        description: '1投球回あたりに許した安打と四球の合計です。',
        value: calculatedWhip === null ? '-.--' : calculatedWhip.toFixed(2),
        elite: calculatedWhip !== null && calculatedWhip < 1.1,
      },
      {
        label: 'K/9',
        description: '9投球回あたりの奪三振数です。',
        value: k9 === null ? '-.--' : k9.toFixed(2),
        elite: k9 !== null && k9 >= 9,
      },
      { label: '失点', value: String(stats.r) },
      { label: '被安打', value: String(stats.h) },
      { label: '被本塁打', value: String(stats.hr) },
      { label: '与四球', value: String(stats.bb) },
      { label: 'セーブ', value: String(stats.sv), elite: stats.sv >= 30 },
      {
        label: 'HP',
        description:
          'ホールドポイント（ホールド＋救援勝利）。NPB「最優秀中継ぎ投手」の選考基準です。',
        value: String(hp),
        elite: hp >= 30,
      },
      { label: 'ホールド', value: String(stats.hld), elite: stats.hld >= 25 },
      { label: 'ブロウンセーブ', value: String(stats.bs) },
    ];
  }
  const average = stats.ab > 0 ? stats.h / stats.ab : null;
  const calculatedBabip = babip(stats);
  const calculatedOps = ops(stats);
  const calculatedWoba = woba(stats);
  const calculatedWrcPlus = wrcPlus(stats);
  const calculatedIso = isolatedPower(stats);
  const calculatedUzr = uzr(stats, context);
  const war = batterWar(stats, context);
  return [
    { label: '試合', value: String(stats.g) },
    { label: '打席', value: String(stats.pa) },
    { label: '打数', value: String(stats.ab) },
    {
      label: '打率',
      value: averageText(stats.h, stats.ab),
      elite: average !== null && average >= 0.3,
    },
    { label: '安打', value: String(stats.h) },
    { label: '本塁打', value: String(stats.hr), power: stats.hr >= 30 },
    { label: '打点', value: String(stats.rbi), elite: stats.rbi >= 100 },
    { label: '得点', value: String(stats.r) },
    { label: '四球', value: String(stats.bb) },
    { label: '死球', value: String(stats.hbp) },
    { label: '三振', value: String(stats.k) },
    { label: '盗塁', value: String(stats.sb), elite: stats.sb >= 20 },
    { label: '犠打', value: String(stats.bnt) },
    { label: '犠飛', value: String(stats.sf) },
    { label: '併殺打', value: String(stats.gdp) },
    { label: '失策', value: String(stats.e) },
    {
      label: 'WAR',
      description:
        '打撃・走塁・守備(UZR)・守備位置補正を統合し、代替選手より何勝上積みしたかを表す総合指標です。',
      value: formatWar(war),
      elite: war >= 4.0,
    },
    {
      label: 'OPS',
      description: '出塁率と長打率を足した指標です。',
      value: calculatedOps === null ? '.---' : calculatedOps.toFixed(3).replace(/^0/, ''),
      elite: calculatedOps !== null && calculatedOps >= 0.8,
    },
    {
      label: 'wOBA',
      description:
        '四死球・単打・長打それぞれの得点価値で重み付けした1打席あたりの貢献率です（平均.315前後）。',
      value: calculatedWoba === null ? '.---' : calculatedWoba.toFixed(3).replace(/^0/, ''),
      elite: calculatedWoba !== null && calculatedWoba >= 0.36,
    },
    {
      label: 'wRC+',
      description: 'リーグ平均を100とした打席あたりの得点創出能力です（130以上で主力級）。',
      value: calculatedWrcPlus === null ? '---' : String(calculatedWrcPlus),
      elite: calculatedWrcPlus !== null && calculatedWrcPlus >= 130,
    },
    {
      label: 'UZR',
      description:
        '同守備位置の平均的な野手に比べ、守備範囲・肩・失策抑止で何点防いだかの推計値です。',
      value: formatSignedRuns(calculatedUzr),
      elite: calculatedUzr >= 8.0,
    },
    {
      label: 'ISO',
      description: '長打率から打率を引いた、純粋な長打力を示す指標です（.200以上で長距離砲）。',
      value: calculatedIso === null ? '.---' : calculatedIso.toFixed(3).replace(/^0/, ''),
      power: calculatedIso !== null && calculatedIso >= 0.2,
    },
    {
      label: 'BABIP',
      description: '本塁打を除くインプレー打球が安打になった割合です。',
      value: calculatedBabip === null ? '.---' : calculatedBabip.toFixed(3).replace(/^0/, ''),
      elite: calculatedBabip !== null && calculatedBabip >= 0.32,
    },
  ];
}

function teamInfoFrom(
  record: Record<string, unknown>,
): Pick<YearlyRow, 'teamKey' | 'teamName' | 'teamAbbreviation' | 'context'> {
  const position =
    typeof record.position === 'string'
      ? (record.position as FieldingContext['position'])
      : undefined;
  let params: FieldingContext['params'];
  if (isRecord(record.params)) {
    const df = typeof record.params.df === 'number' ? record.params.df : undefined;
    const arm = typeof record.params.arm === 'number' ? record.params.arm : undefined;
    if (df !== undefined || arm !== undefined) params = { df, arm };
  }
  return {
    teamKey: typeof record.teamKey === 'string' ? (record.teamKey as TeamKey) : undefined,
    teamName: typeof record.teamName === 'string' ? record.teamName : undefined,
    teamAbbreviation:
      typeof record.teamAbbreviation === 'string' ? record.teamAbbreviation : undefined,
    context: position || params ? { position, params } : undefined,
  };
}

export function yearlyRows(yearlyStats: Record<string, unknown[]>, playerId: string): YearlyRow[] {
  const rows: YearlyRow[] = [];
  for (const [year, entries] of Object.entries(yearlyStats)) {
    for (const entry of entries) {
      if (!isRecord(entry)) continue;
      let candidate: unknown;
      let teamInfo: Pick<YearlyRow, 'teamKey' | 'teamName' | 'teamAbbreviation' | 'context'> = {};
      if (entry.playerId === playerId || entry.id === playerId || entry.pid === playerId) {
        candidate = entry.stats ?? entry;
        teamInfo = teamInfoFrom(entry);
      } else if (isRecord(entry[playerId])) {
        candidate = entry[playerId];
        teamInfo = teamInfoFrom(entry[playerId] as Record<string, unknown>);
      }
      if (isPlayerStats(candidate)) rows.push({ year, stats: candidate, ...teamInfo });
    }
  }
  return rows.sort((first, second) => second.year.localeCompare(first.year));
}
