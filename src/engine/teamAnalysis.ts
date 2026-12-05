import { CENTRAL, FIELD_POSITIONS, PACIFIC } from '../data';
import { developmentAgeCoefficient } from './growth';
import { aptitudeFor, calcOVR, displayOVR, effectiveOVR } from './ratings';
import { batterWar, fieldingContextFromPlayer, pitcherWar, uzr } from './sabermetrics';
import type { AccumulatedStats, FieldPosition, Player, Team, TeamKey, Teams } from './types';

export type StrengthGrade = 'S' | 'A' | 'B' | 'C' | 'D';
export type FutureOutlook = '◎' | '○' | '△' | '×';
export type SlotDiagnosis =
  '盤石' | '安定' | '充実・余剰' | '層が薄い' | '世代交代急務' | '最優先補強';

export type AnalysisSlotId = FieldPosition | '先発' | 'リリーフ' | 'クローザー';

export interface PillarGrade {
  id: 'rotation' | 'bullpen' | 'lineup' | 'defense' | 'depth' | 'future';
  label: string;
  score: number;
  rank: number;
  grade: StrengthGrade;
}

export interface PositionSlotAnalysis {
  slot: AnalysisSlotId;
  label: string;
  isPitcher: boolean;
  starter: Player | null;
  starterOvr: number;
  starterWar: number | null;
  starterUzr: number | null;
  backup: Player | null;
  backupOvr: number;
  candidateCount: number;
  averageAge: number;
  prospect: Player | null;
  prospectPotentialOvr: number;
  futureOutlook: FutureOutlook;
  score: number;
  leagueRank: number;
  grade: StrengthGrade;
  diagnosis: SlotDiagnosis;
}

export interface ReinforcementPoint {
  priority: 'urgent' | 'future' | 'depth' | 'surplus';
  badge: string;
  slot: AnalysisSlotId;
  slotLabel: string;
  headline: string;
  detail: string;
}

export interface ClubStrengthReport {
  teamKey: TeamKey;
  overallRank: number;
  overallGrade: StrengthGrade;
  /** The score the overall rank is taken from (one decimal). */
  overallScore: number;
  pillars: PillarGrade[];
  slots: PositionSlotAnalysis[];
  reinforcements: ReinforcementPoint[];
}

/**
 * 潜在OVR as every screen shows it: the OVR (display scale, specials included) he reaches
 * with every ability at its ceiling, never below his OVR today. Null once his abilities
 * have turned down (past his maturity's peak and plateau, developmentAgeCoefficient below
 * zero): a veteran's ceilings are out of reach, so a 39-year-old has no 潜在 to show.
 */
export function displayPotentialOVR(player: Player): number | null {
  if (developmentAgeCoefficient(player.age, player.mat) < 0) return null;
  const position = player.isP ? undefined : (player._assignedPos ?? player.pos);
  return Math.max(displayOVR(player, position), playerCeilingOVR(player));
}

/** OVR when every ability reaches its potential ceiling (`player.pot`). */
export function playerCeilingOVR(player: Player): number {
  const ceiling: Player['p'] = { ...player.p };
  const raw = ceiling as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(player.pot ?? {})) {
    const current = raw[key];
    if (typeof value === 'number' && (typeof current !== 'number' || value > current)) {
      raw[key] = value;
    }
  }
  const boosted = { ...player, p: ceiling };
  return player.isP ? displayOVR(boosted) : displayOVR(boosted, player._assignedPos ?? player.pos);
}

/**
 * A grade from the club's rank among the 12, nudged up one step at most by an absolute
 * score above the elite floor. The floor used to grant S or A outright, so in a strong
 * league a club ranked 11th could read S next to a rank that said otherwise.
 */
/**
 * How rare a generational prospect is, for the words used about him. Measured over 40
 * seeded draft classes: a class holds about four flagged talents, and only about one class
 * in ten has one whose ceiling reaches 132, so only that one is 「10年に1人」.
 */
export type ProspectTalentTier = 'onceADecade' | 'classHeadliner' | 'national';

export function prospectTalentTier(player: Player): ProspectTalentTier | null {
  if (!player.generationalTalent) return null;
  const ceiling = playerCeilingOVR(player);
  if (ceiling >= 132) return 'onceADecade';
  if (ceiling >= 118) return 'classHeadliner';
  return 'national';
}

function gradeFromRank(rank: number, score: number, eliteFloor = 70): StrengthGrade {
  const byRank: StrengthGrade =
    rank <= 2 ? 'S' : rank <= 5 ? 'A' : rank <= 8 ? 'B' : rank <= 10 ? 'C' : 'D';
  const ladder: StrengthGrade[] = ['D', 'C', 'B', 'A', 'S'];
  const lifted =
    (score >= eliteFloor + 5 && rank <= 4) || (score >= eliteFloor && rank <= 7)
      ? ladder[Math.min(ladder.length - 1, ladder.indexOf(byRank) + 1)]
      : byRank;
  return lifted ?? byRank;
}

function futureFromCeiling(ceiling: number, hasYoung: boolean): FutureOutlook {
  if (!hasYoung) return '×';
  if (ceiling >= 76) return '◎';
  if (ceiling >= 67) return '○';
  if (ceiling >= 58) return '△';
  return '×';
}

function slotCandidates(team: Team, slot: AnalysisSlotId): Array<{ player: Player; ovr: number }> {
  if (slot === '先発') {
    return team.pitchers
      .filter((p) => p.role === '先発')
      .map((player) => ({ player, ovr: displayOVR(player) }))
      .sort((a, b) => b.ovr - a.ovr);
  }
  if (slot === 'クローザー') {
    const closers = team.pitchers.filter((p) => p.role === 'クローザー');
    const pool = closers.length ? closers : team.pitchers.filter((p) => p.role !== '先発');
    return pool
      .map((player) => ({ player, ovr: displayOVR(player) }))
      .sort((a, b) => b.ovr - a.ovr);
  }
  if (slot === 'リリーフ') {
    return team.pitchers
      .filter((p) => p.role === 'リリーフ' || p.role === 'クローザー')
      .map((player) => ({ player, ovr: displayOVR(player) }))
      .sort((a, b) => b.ovr - a.ovr);
  }
  // Field position: primary position holders + high-aptitude (>= 70) multi-position fielders
  const primary = team.fielders.filter(
    (f) => f.pos === slot || f._assignedPos === slot || aptitudeFor(f, slot) >= 75,
  );
  const pool = primary.length ? primary : team.fielders.filter((f) => aptitudeFor(f, slot) >= 55);
  return pool
    .map((player) => ({ player, ovr: displayOVR(player, slot) }))
    .sort((a, b) => {
      const aPrimary = (a.player._assignedPos ?? a.player.pos) === slot ? 3 : 0;
      const bPrimary = (b.player._assignedPos ?? b.player.pos) === slot ? 3 : 0;
      return b.ovr + bPrimary - (a.ovr + aPrimary);
    });
}

function rawSlotScore(team: Team, slot: AnalysisSlotId): number {
  const candidates = slotCandidates(team, slot);
  if (!candidates.length) return 40;
  if (slot === '先発') {
    const top5 = candidates.slice(0, 5);
    return (
      top5.reduce((sum, item, idx) => sum + item.ovr * (idx === 0 ? 1.25 : 1), 0) /
      (top5.length + 0.25)
    );
  }
  if (slot === 'リリーフ') {
    const top5 = candidates.slice(0, 5);
    return top5.reduce((sum, item) => sum + item.ovr, 0) / top5.length;
  }
  if (slot === 'クローザー') {
    const first = candidates[0]!.ovr;
    const second = candidates[1]?.ovr ?? first - 12;
    return first * 0.78 + second * 0.22;
  }
  const first = candidates[0]!.ovr;
  const second = candidates[1]?.ovr ?? 46;
  return first * 0.76 + second * 0.24;
}

function clubPillarRawScores(team: Team) {
  const starters = slotCandidates(team, '先発').slice(0, 5);
  const rotation = starters.length ? starters.reduce((s, x) => s + x.ovr, 0) / starters.length : 45;

  const relievers = slotCandidates(team, 'リリーフ').slice(0, 5);
  const bullpen = relievers.length
    ? relievers.reduce((s, x) => s + x.ovr, 0) / relievers.length
    : 45;

  const topBatters = [...team.fielders]
    .map((f) => effectiveOVR(f, f._assignedPos ?? f.pos))
    .sort((a, b) => b - a)
    .slice(0, 9);
  const lineup = topBatters.length ? topBatters.reduce((s, x) => s + x, 0) / topBatters.length : 45;

  const upMiddle: FieldPosition[] = ['捕手', '二塁手', '遊撃手', '中堅手'];
  const defenseScores = upMiddle.map((pos) => {
    const main = slotCandidates(team, pos)[0]?.player;
    if (!main) return 45;
    return (main.p.df ?? 50) * 0.7 + (main.p.arm ?? 50) * 0.3;
  });
  const defense = defenseScores.reduce((s, x) => s + x, 0) / defenseScores.length;

  const benchFielders = [...team.fielders]
    .map((f) => calcOVR(f))
    .sort((a, b) => b - a)
    .slice(8, 15);
  const depthPitchers = [...team.pitchers]
    .map((p) => calcOVR(p))
    .sort((a, b) => b - a)
    .slice(8, 14);
  const depthPool = [...benchFielders, ...depthPitchers];
  const depth = depthPool.length ? depthPool.reduce((s, x) => s + x, 0) / depthPool.length : 45;

  const youngProspects = [...team.fielders, ...team.pitchers]
    .filter((p) => p.age <= 25)
    .map((p) => playerCeilingOVR(p))
    .sort((a, b) => b - a)
    .slice(0, 8);
  const future = youngProspects.length
    ? youngProspects.reduce((s, x) => s + x, 0) / youngProspects.length
    : 50;

  const overall =
    rotation * 0.24 + bullpen * 0.16 + lineup * 0.26 + defense * 0.12 + depth * 0.1 + future * 0.12;

  return { rotation, bullpen, lineup, defense, depth, future, overall };
}

const ALL_SLOTS: Array<{ slot: AnalysisSlotId; label: string; isPitcher: boolean }> = [
  ...FIELD_POSITIONS.map((slot) => ({ slot, label: slot, isPitcher: false })),
  { slot: '先発', label: '先発ローテ', isPitcher: true },
  { slot: 'リリーフ', label: '中継ぎ陣', isPitcher: true },
  { slot: 'クローザー', label: '抑え（守護神）', isPitcher: true },
];

export function analyzeClubStrength(
  teams: Teams,
  teamKey: TeamKey,
  statsSource: AccumulatedStats = {},
): ClubStrengthReport {
  const allKeys = [...CENTRAL, ...PACIFIC];
  const target = teams[teamKey];

  // Rank pillars across all 12 clubs
  const rawByTeam = Object.fromEntries(
    allKeys.map((k) => [k, clubPillarRawScores(teams[k])]),
  ) as Record<TeamKey, ReturnType<typeof clubPillarRawScores>>;

  const rankAmong12 = (getter: (k: TeamKey) => number): number => {
    const myVal = getter(teamKey);
    return 1 + allKeys.filter((k) => k !== teamKey && getter(k) > myVal).length;
  };

  const myRaw = rawByTeam[teamKey];
  const overallRank = rankAmong12((k) => rawByTeam[k].overall);
  const overallGrade = gradeFromRank(overallRank, myRaw.overall, 65);

  const pillarDefs: Array<{
    id: PillarGrade['id'];
    label: string;
    eliteFloor: number;
  }> = [
    { id: 'lineup', label: '野手主力打線', eliteFloor: 68 },
    { id: 'rotation', label: '先発ローテ', eliteFloor: 67 },
    { id: 'bullpen', label: 'リリーフ・抑え', eliteFloor: 65 },
    { id: 'defense', label: 'センターライン守備', eliteFloor: 64 },
    { id: 'depth', label: '控え・選手層', eliteFloor: 58 },
    { id: 'future', label: '若手・将来性(U25)', eliteFloor: 72 },
  ];

  const pillars: PillarGrade[] = pillarDefs.map((def) => {
    const score = Math.round(myRaw[def.id] * 10) / 10;
    const rank = rankAmong12((k) => rawByTeam[k][def.id]);
    return {
      id: def.id,
      label: def.label,
      score,
      rank,
      grade: gradeFromRank(rank, score, def.eliteFloor),
    };
  });

  // Analyze all 11 positional/pitching slots
  const slots: PositionSlotAnalysis[] = ALL_SLOTS.map(({ slot, label, isPitcher }) => {
    const candidates = slotCandidates(target, slot);
    const starterEntry = candidates[0] ?? null;
    const backupIndex = slot === '先発' ? 4 : slot === 'リリーフ' ? 3 : 1;
    const backupEntry = candidates[backupIndex] ?? candidates[1] ?? null;

    const starter = starterEntry?.player ?? null;
    const starterOvr = starterEntry?.ovr ?? 0;
    const backup = backupEntry?.player ?? null;
    const backupOvr = backupEntry?.ovr ?? 0;

    const starterStats = starter ? statsSource[starter.id] : undefined;
    const starterWar =
      starter && starterStats
        ? starterStats.type === 'pit'
          ? pitcherWar(starterStats)
          : batterWar(starterStats, {
              ...fieldingContextFromPlayer(starter),
              position: isPitcher ? undefined : (slot as FieldPosition),
            })
        : null;
    const starterUzr =
      !isPitcher && starter && starterStats && starterStats.type === 'bat'
        ? uzr(starterStats, {
            ...fieldingContextFromPlayer(starter),
            position: slot as FieldPosition,
          })
        : null;

    const topGroup = candidates.slice(0, slot === '先発' || slot === 'リリーフ' ? 5 : 2);
    const averageAge = topGroup.length
      ? Math.round((topGroup.reduce((s, x) => s + x.player.age, 0) / topGroup.length) * 10) / 10
      : 0;

    // Best U-25 prospect for this slot
    const youngPool = candidates
      .filter(({ player }) => player.age <= 25)
      .map(({ player }) => ({ player, potOvr: playerCeilingOVR(player) }))
      .sort((a, b) => b.potOvr - a.potOvr);
    const topYoung = youngPool[0] ?? null;
    const prospect = topYoung?.player ?? null;
    const prospectPotentialOvr = topYoung?.potOvr ?? 0;
    const futureOutlook = futureFromCeiling(prospectPotentialOvr, Boolean(topYoung));

    // Rank on the raw scores: comparing the others' raw scores with this club's rounded
    // one could count the club above itself and print 13位.
    const rawScore = rawSlotScore(target, slot);
    const score = Math.round(rawScore * 10) / 10;
    const leagueRank =
      1 + allKeys.filter((k) => k !== teamKey && rawSlotScore(teams[k], slot) > rawScore).length;
    const grade = gradeFromRank(leagueRank, score, 68);

    const minHealthyCount = slot === '先発' ? 6 : slot === 'リリーフ' ? 7 : 2;
    const thinBackupFloor = slot === '先発' ? 47 : slot === 'リリーフ' ? 48 : 51;
    const urgentStarterFloor = slot === 'リリーフ' ? 54 : 56;
    let diagnosis: SlotDiagnosis = '安定';
    if (!starter || leagueRank >= 10 || starterOvr < urgentStarterFloor) {
      diagnosis = '最優先補強';
    } else if (
      (starter.age >= 32 || averageAge >= 31.5) &&
      (futureOutlook === '×' || futureOutlook === '△')
    ) {
      diagnosis = '世代交代急務';
    } else if (candidates.length < minHealthyCount || backupOvr < thinBackupFloor) {
      diagnosis = '層が薄い';
    } else if (
      leagueRank <= 3 &&
      backupOvr >= thinBackupFloor + 11 &&
      candidates.length >= minHealthyCount
    ) {
      diagnosis = '充実・余剰';
    } else if (leagueRank <= 4 && (futureOutlook === '◎' || futureOutlook === '○')) {
      diagnosis = '盤石';
    }

    return {
      slot,
      label,
      isPitcher,
      starter,
      starterOvr,
      starterWar,
      starterUzr,
      backup,
      backupOvr,
      candidateCount: candidates.length,
      averageAge,
      prospect,
      prospectPotentialOvr,
      futureOutlook,
      score,
      leagueRank,
      grade,
      diagnosis,
    };
  });

  // Synthesize top actionable reinforcement priorities + trade surplus notes
  const reinforcements: ReinforcementPoint[] = [];

  const urgentSlots = [...slots]
    .filter((s) => s.diagnosis === '最優先補強')
    .sort((a, b) => a.score - b.score);
  for (const s of urgentSlots.slice(0, 2)) {
    reinforcements.push({
      priority: 'urgent',
      badge: '即戦力補強',
      slot: s.slot,
      slotLabel: s.label,
      headline: `${s.label}の主力強化が急務（12球団${s.leagueRank}位）`,
      detail: s.starter
        ? `現1番手は${s.starter.name}（${s.starter.age}歳・OVR ${s.starterOvr}）。FA・トレード・新外国人または即戦力ドラフトでの補強が直結します。`
        : `適性のある主力が不在です。最優先で即戦力を確保してください。`,
    });
  }

  const agingSlots = [...slots]
    .filter((s) => s.diagnosis === '世代交代急務')
    .sort((a, b) => b.averageAge - a.averageAge);
  for (const s of agingSlots.slice(0, 2)) {
    reinforcements.push({
      priority: 'future',
      badge: '世代交代・育成',
      slot: s.slot,
      slotLabel: s.label,
      headline: `${s.label}の後継者育成（主力${s.starter?.age ?? Math.round(s.averageAge)}歳）`,
      detail: s.prospect
        ? `25歳以下の最高潜在は${s.prospect.name}（潜在OVR ${s.prospectPotentialOvr}）でやや手薄。ドラフトでの高卒・大卒指名やコンバート育成を推奨します。`
        : `25歳以下の後継候補が不在です。ドラフトでの若手確保が急務です。`,
    });
  }

  const thinSlots = [...slots]
    .filter((s) => s.diagnosis === '層が薄い')
    .sort((a, b) => a.backupOvr - b.backupOvr);
  if (reinforcements.length < 4 && thinSlots[0]) {
    const s = thinSlots[0];
    reinforcements.push({
      priority: 'depth',
      badge: 'デプス強化',
      slot: s.slot,
      slotLabel: s.label,
      headline: `${s.label}の控え・選手層が不足（候補${s.candidateCount}名）`,
      detail: `主力故障時の戦力低下が大きいため、ユーティリティ選手や中継ぎ枚数の確保が有効です。`,
    });
  }

  const surplusSlots = [...slots]
    .filter((s) => s.diagnosis === '充実・余剰')
    .sort((a, b) => b.backupOvr - a.backupOvr);
  if (surplusSlots[0]) {
    const s = surplusSlots[0];
    reinforcements.push({
      priority: 'surplus',
      badge: '余剰・強み',
      slot: s.slot,
      slotLabel: s.label,
      headline: `${s.label}は12球団${s.leagueRank}位の厚い選手層`,
      detail: `2番手以降（${s.backup?.name ?? ''} OVR ${s.backupOvr}）も充実しており、他ポジションへのコンバートやトレード交渉の強みになります。`,
    });
  }

  return {
    teamKey,
    overallRank,
    overallGrade,
    overallScore: Math.round(myRaw.overall * 10) / 10,
    pillars,
    slots,
    reinforcements: reinforcements.slice(0, 5),
  };
}

const teamCombinedSlotCache = new WeakMap<Team, Record<AnalysisSlotId, number>>();
const relativeNeedTableCache = new WeakMap<
  Teams,
  Record<TeamKey, Record<AnalysisSlotId, number>>
>();

function clubCombinedSlotScores(club: Team): Record<AnalysisSlotId, number> {
  const cached = teamCombinedSlotCache.get(club);
  if (cached) return cached;
  const scores = {} as Record<AnalysisSlotId, number>;
  for (const { slot } of ALL_SLOTS) {
    const base = rawSlotScore(club, slot);
    let topYoung = 0;
    for (const { player } of slotCandidates(club, slot)) {
      if (player.age <= 25) {
        const ceil = playerCeilingOVR(player);
        if (ceil > topYoung) topYoung = ceil;
      }
    }
    const futureTerm = (topYoung > 0 ? topYoung : 52) * 0.25;
    scores[slot] = base * 0.75 + futureTerm;
  }
  teamCombinedSlotCache.set(club, scores);
  return scores;
}

/**
 * Zero-mean 12-club relative draft need per slot (`+` = weaker/older than the 12-club mean,
 * `-` = stronger/deeper than the 12-club mean). Because every slot — including `先発` and
 * `リリーフ` — is centered on the 12-club average rather than an absolute OVR floor, pitchers
 * never appear artificially "short for every club".
 */
export function relativeDraftNeedScores(
  teams: Teams,
  teamKey: TeamKey,
): Record<AnalysisSlotId, number> {
  let table = relativeNeedTableCache.get(teams);
  if (!table) {
    const allKeys: TeamKey[] = [...CENTRAL, ...PACIFIC];
    const byClub = Object.fromEntries(
      allKeys.map((k) => [k, clubCombinedSlotScores(teams[k])]),
    ) as Record<TeamKey, Record<AnalysisSlotId, number>>;
    table = Object.fromEntries(
      allKeys.map((k) => [k, {} as Record<AnalysisSlotId, number>]),
    ) as Record<TeamKey, Record<AnalysisSlotId, number>>;
    for (const { slot } of ALL_SLOTS) {
      let sum = 0;
      for (const k of allKeys) sum += byClub[k][slot];
      const mean = sum / allKeys.length;
      for (const k of allKeys) {
        table[k][slot] = Math.round((mean - byClub[k][slot]) * 10) / 10;
      }
    }
    relativeNeedTableCache.set(teams, table);
  }
  return table[teamKey];
}

export interface ClubComparisonRow {
  teamKey: TeamKey;
  overallRank: number;
  overallGrade: StrengthGrade;
  overallScore: number;
  pillars: Record<PillarGrade['id'], PillarGrade>;
  topNeed: ReinforcementPoint | null;
  topSurplus: ReinforcementPoint | null;
}

/** Computes all 12 clubs' strength reports in one pass for side-by-side comparison. */
export function analyzeAllClubs(
  teams: Teams,
  statsSource: AccumulatedStats = {},
): ClubComparisonRow[] {
  const allKeys: TeamKey[] = [...CENTRAL, ...PACIFIC];
  return allKeys
    .map((key) => {
      const report = analyzeClubStrength(teams, key, statsSource);
      const byId = Object.fromEntries(report.pillars.map((p) => [p.id, p])) as Record<
        PillarGrade['id'],
        PillarGrade
      >;
      // The score shown is the one the clubs are ranked by (before, a second weighting of
      // the rounded pillars, so the order and the scores disagreed).
      return {
        teamKey: key,
        overallRank: report.overallRank,
        overallGrade: report.overallGrade,
        overallScore: report.overallScore,
        pillars: byId,
        topNeed: report.reinforcements.find((r) => r.priority !== 'surplus') ?? null,
        topSurplus: report.reinforcements.find((r) => r.priority === 'surplus') ?? null,
      };
    })
    .sort((a, b) => a.overallRank - b.overallRank);
}
