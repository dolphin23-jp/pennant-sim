import { BALLPARKS, TINFO } from '../data';
import type { GameBoxScore } from './boxScore';
import { isForeignPlayer } from './foreign';
import { calcOVR } from './ratings';
import { monthDayJa, pitchingLineJa } from './statsFormat';
import {
  batterWar,
  fieldingContextFromPlayer,
  fieldingContextFromRecord,
  pitcherWar,
} from './sabermetrics';
import type {
  AccumulatedStats,
  FirstCareerMark,
  FirstCareerMarkKind,
  FirstCareerMarkScope,
  Player,
  PlayerSeasonRecord,
  TeamKey,
  Teams,
  YearlyPlayerRecords,
} from './types';

const FIRST_MARK_PREFIX: Record<FirstCareerMarkScope, string> = {
  pro: 'プロ',
  npb: '来日',
  return: '日本復帰後',
};
const FIRST_MARK_SUFFIX: Record<FirstCareerMarkKind, string> = {
  firstHit: '初安打',
  firstHr: '初本塁打',
  firstWin: '初勝利',
  firstSave: '初セーブ',
};

/** The mark's name: プロ初安打, 来日初本塁打 (a foreign player), 日本復帰後初勝利 (back from MLB). */
export const firstCareerMarkLabel = (mark: Pick<FirstCareerMark, 'kind' | 'scope'>): string =>
  `${FIRST_MARK_PREFIX[mark.scope ?? 'pro']}${FIRST_MARK_SUFFIX[mark.kind]}`;

/** A foreign player's first in NPB is 来日初; a player back from MLB whose earlier NPB
 * seasons are not in the books gets 日本復帰後初; everyone else's is a career first. */
export function firstCareerMarkScope(player: Player): FirstCareerMarkScope {
  if (isForeignPlayer(player)) return 'npb';
  if (player.mlbSeasons != null || player.note === 'メジャー帰り') return 'return';
  return 'pro';
}

/**
 * Scans newly played GameBoxScores in chronological order and records career firsts
 * (`プロ初安打`, `プロ初本塁打`, `プロ初勝利`, `プロ初セーブ`; 来日初 and 日本復帰後初 for
 * players whose career began elsewhere, firstCareerMarkScope) onto players (#6).
 */
export function applyFirstCareerMarksToTeams(
  teams: Teams,
  boxScores: readonly GameBoxScore[],
  beforeCareerStats: AccumulatedStats,
): {
  teams: Teams;
  newMarks: Array<{
    playerId: string;
    playerName: string;
    teamKey: TeamKey;
    mark: FirstCareerMark;
  }>;
} {
  if (!boxScores.length) return { teams, newMarks: [] };

  const sortedBoxes = [...boxScores].sort((a, b) => a.date.localeCompare(b.date));
  const runningHits = new Map<string, number>();
  const runningHrs = new Map<string, number>();
  const runningWins = new Map<string, number>();
  const runningSaves = new Map<string, number>();

  for (const [playerId, st] of Object.entries(beforeCareerStats)) {
    if (st.type === 'bat') {
      runningHits.set(playerId, st.h);
      runningHrs.set(playerId, st.hr);
    } else {
      runningWins.set(playerId, st.w);
      runningSaves.set(playerId, st.sv);
    }
  }

  const playerLookup = new Map<string, Player>();
  for (const team of Object.values(teams)) {
    for (const p of [...team.pitchers, ...team.fielders]) {
      playerLookup.set(p.id, p);
      for (const existing of p.firstCareerMarks ?? []) {
        if (existing.kind === 'firstHit')
          runningHits.set(p.id, Math.max(1, runningHits.get(p.id) ?? 0));
        if (existing.kind === 'firstHr')
          runningHrs.set(p.id, Math.max(1, runningHrs.get(p.id) ?? 0));
        if (existing.kind === 'firstWin')
          runningWins.set(p.id, Math.max(1, runningWins.get(p.id) ?? 0));
        if (existing.kind === 'firstSave')
          runningSaves.set(p.id, Math.max(1, runningSaves.get(p.id) ?? 0));
      }
    }
  }

  const addedByPlayer = new Map<string, FirstCareerMark[]>();
  const newMarks: Array<{
    playerId: string;
    playerName: string;
    teamKey: TeamKey;
    mark: FirstCareerMark;
  }> = [];

  const pushMark = (
    playerId: string,
    playerName: string,
    teamKey: TeamKey,
    mark: FirstCareerMark,
  ) => {
    const list = addedByPlayer.get(playerId) ?? [];
    if (list.some((m) => m.kind === mark.kind)) return;
    list.push(mark);
    addedByPlayer.set(playerId, list);
    newMarks.push({ playerId, playerName, teamKey, mark });
  };

  for (const box of sortedBoxes) {
    const parkName = BALLPARKS[box.homeKey]?.name ?? `${TINFO[box.homeKey].press}本拠地`;

    for (const line of box.batterLines) {
      if (!playerLookup.has(line.playerId)) continue;
      const opponentKey = line.teamKey === box.homeKey ? box.awayKey : box.homeKey;
      const oppStarter = box.pitcherLines.find(
        (pl) => pl.teamKey === opponentKey && pl.role === 'start',
      );
      const prevH = runningHits.get(line.playerId) ?? 0;
      const prevHr = runningHrs.get(line.playerId) ?? 0;
      const scope = firstCareerMarkScope(playerLookup.get(line.playerId)!);
      const prefix = FIRST_MARK_PREFIX[scope];

      if (prevH === 0 && line.h > 0) {
        pushMark(line.playerId, line.name, line.teamKey, {
          kind: 'firstHit',
          scope,
          year: box.seasonYear,
          date: box.date,
          opponentKey,
          venueKey: box.homeKey,
          counterpartName: oppStarter?.name,
          detail: `${monthDayJa(box.date)}の${TINFO[opponentKey].press}戦（${parkName}）で${oppStarter ? `、先発${oppStarter.name}らの投手陣から` : ''}放った${prefix}初安打`,
        });
      }
      if (prevHr === 0 && line.hr > 0) {
        pushMark(line.playerId, line.name, line.teamKey, {
          kind: 'firstHr',
          scope,
          year: box.seasonYear,
          date: box.date,
          opponentKey,
          venueKey: box.homeKey,
          counterpartName: oppStarter?.name,
          detail: `${monthDayJa(box.date)}の${TINFO[opponentKey].press}戦（${parkName}）で記念すべき${prefix}第1号アーチ`,
        });
      }
      runningHits.set(line.playerId, prevH + line.h);
      runningHrs.set(line.playerId, prevHr + line.hr);
    }

    for (const line of box.pitcherLines) {
      if (!playerLookup.has(line.playerId)) continue;
      const opponentKey = line.teamKey === box.homeKey ? box.awayKey : box.homeKey;
      const prevW = runningWins.get(line.playerId) ?? 0;
      const prevSv = runningSaves.get(line.playerId) ?? 0;
      const scope = firstCareerMarkScope(playerLookup.get(line.playerId)!);
      const prefix = FIRST_MARK_PREFIX[scope];
      const won = line.decision === 'W' ? 1 : 0;
      const saved = line.decision === 'S' ? 1 : 0;

      if (prevW === 0 && won > 0) {
        pushMark(line.playerId, line.name, line.teamKey, {
          kind: 'firstWin',
          scope,
          year: box.seasonYear,
          date: box.date,
          opponentKey,
          venueKey: box.homeKey,
          detail: `${monthDayJa(box.date)}の${TINFO[opponentKey].press}戦（${parkName}）、${pitchingLineJa(line.ip3, line.r)}${line.k > 0 ? `・${line.k}奪三振` : ''}に抑えて${prefix}初白星`,
        });
      }
      if (prevSv === 0 && saved > 0) {
        pushMark(line.playerId, line.name, line.teamKey, {
          kind: 'firstSave',
          scope,
          year: box.seasonYear,
          date: box.date,
          opponentKey,
          venueKey: box.homeKey,
          detail: `${monthDayJa(box.date)}の${TINFO[opponentKey].press}戦（${parkName}）で最終回を締めて${prefix}初セーブ`,
        });
      }
      runningWins.set(line.playerId, prevW + won);
      runningSaves.set(line.playerId, prevSv + saved);
    }
  }

  if (addedByPlayer.size === 0) return { teams, newMarks: [] };

  const nextTeams = { ...teams };
  for (const key of Object.keys(nextTeams) as TeamKey[]) {
    const team = nextTeams[key];
    const hasTeamUpdate = [...team.pitchers, ...team.fielders].some((p) => addedByPlayer.has(p.id));
    if (!hasTeamUpdate) continue;
    const patch = (p: Player): Player => {
      const additions = addedByPlayer.get(p.id);
      if (!additions) return p;
      return {
        ...p,
        firstCareerMarks: [...(p.firstCareerMarks ?? []), ...additions],
      };
    };
    nextTeams[key] = {
      ...team,
      pitchers: team.pitchers.map(patch),
      fielders: team.fielders.map(patch),
    };
  }

  return { teams: nextTeams, newMarks };
}

/** Dual-axis Age x OVR x WAR point for CareerDualChart (#5). */
export interface CareerArcPoint {
  year: number;
  age: number;
  teamAbbreviation: string;
  ovr: number;
  war: number;
  isPeakWar: boolean;
  isPeakOvr: boolean;
  headlineStat: string;
}

export function buildCareerArcPoints(
  records: readonly PlayerSeasonRecord[],
  isPitcher: boolean,
): CareerArcPoint[] {
  if (!records.length) return [];
  const sorted = [...records].sort((a, b) => a.year - b.year);
  const raw = sorted.map((rec) => {
    const war =
      !isPitcher && rec.stats.type === 'bat'
        ? batterWar(rec.stats, fieldingContextFromRecord(rec))
        : isPitcher && rec.stats.type === 'pit'
          ? pitcherWar(rec.stats)
          : 0;
    let headlineStat = '';
    if (!isPitcher && rec.stats.type === 'bat') {
      const avg =
        rec.stats.ab > 0 ? (rec.stats.h / rec.stats.ab).toFixed(3).replace(/^0/, '') : '.000';
      headlineStat = `${avg} ${rec.stats.hr}本 ${rec.stats.rbi}点`;
    } else if (isPitcher && rec.stats.type === 'pit') {
      const ip = rec.stats.ip3 / 3;
      const era = ip > 0 ? ((rec.stats.er * 9) / ip).toFixed(2) : '0.00';
      headlineStat = `${rec.stats.w}勝${rec.stats.l}敗${rec.stats.sv > 0 ? ` ${rec.stats.sv}S` : ''} 防${era}`;
    }
    return {
      year: rec.year,
      age: rec.age,
      teamAbbreviation: rec.teamAbbreviation,
      ovr: rec.ovr,
      war,
      headlineStat,
    };
  });

  const maxWar = Math.max(...raw.map((r) => r.war));
  const maxOvr = Math.max(...raw.map((r) => r.ovr));
  let markedWar = false;
  let markedOvr = false;

  return raw.map((pt) => {
    const isPeakWar = !markedWar && pt.war === maxWar && raw.length >= 1;
    const isPeakOvr = !markedOvr && pt.ovr === maxOvr && raw.length >= 1;
    if (isPeakWar) markedWar = true;
    if (isPeakOvr) markedOvr = true;
    return { ...pt, isPeakWar, isPeakOvr };
  });
}

export interface CareerHighSummary {
  peakWarYear: number | null;
  peakWarAge: number | null;
  peakWar: number;
  bestSingleSeasonMarks: string[];
  latestIsCareerHigh: boolean;
}

export function deriveCareerHighSummary(
  records: readonly PlayerSeasonRecord[],
  isPitcher: boolean,
): CareerHighSummary | null {
  if (!records.length) return null;
  const sorted = [...records].sort((a, b) => a.year - b.year);
  const points = buildCareerArcPoints(sorted, isPitcher);
  const peakPt = points.find((p) => p.isPeakWar) ?? points[0]!;
  const latestPt = points[points.length - 1]!;
  const bestSingleSeasonMarks: string[] = [];

  if (!isPitcher) {
    const batRecs = sorted.filter((r) => r.stats.type === 'bat');
    if (batRecs.length > 0) {
      const maxH = batRecs.reduce((best, r) =>
        r.stats.type === 'bat' && best.stats.type === 'bat' && r.stats.h > best.stats.h ? r : best,
      );
      const maxHr = batRecs.reduce((best, r) =>
        r.stats.type === 'bat' && best.stats.type === 'bat' && r.stats.hr > best.stats.hr
          ? r
          : best,
      );
      const maxRbi = batRecs.reduce((best, r) =>
        r.stats.type === 'bat' && best.stats.type === 'bat' && r.stats.rbi > best.stats.rbi
          ? r
          : best,
      );
      if (maxH.stats.type === 'bat' && maxH.stats.h > 0) {
        bestSingleSeasonMarks.push(`最多安打 ${maxH.stats.h}本（${maxH.year}年）`);
      }
      if (maxHr.stats.type === 'bat' && maxHr.stats.hr > 0) {
        bestSingleSeasonMarks.push(`最多本塁打 ${maxHr.stats.hr}本（${maxHr.year}年）`);
      }
      if (maxRbi.stats.type === 'bat' && maxRbi.stats.rbi > 0) {
        bestSingleSeasonMarks.push(`最多打点 ${maxRbi.stats.rbi}（${maxRbi.year}年）`);
      }
    }
  } else {
    const pitRecs = sorted.filter((r) => r.stats.type === 'pit');
    if (pitRecs.length > 0) {
      const maxW = pitRecs.reduce((best, r) =>
        r.stats.type === 'pit' && best.stats.type === 'pit' && r.stats.w > best.stats.w ? r : best,
      );
      const maxK = pitRecs.reduce((best, r) =>
        r.stats.type === 'pit' && best.stats.type === 'pit' && r.stats.k > best.stats.k ? r : best,
      );
      const maxSv = pitRecs.reduce((best, r) =>
        r.stats.type === 'pit' && best.stats.type === 'pit' && r.stats.sv > best.stats.sv
          ? r
          : best,
      );
      if (maxW.stats.type === 'pit' && maxW.stats.w > 0) {
        bestSingleSeasonMarks.push(`最多勝利 ${maxW.stats.w}勝（${maxW.year}年）`);
      }
      if (maxK.stats.type === 'pit' && maxK.stats.k > 0) {
        bestSingleSeasonMarks.push(`最多奪三振 ${maxK.stats.k}（${maxK.year}年）`);
      }
      if (maxSv.stats.type === 'pit' && maxSv.stats.sv > 0) {
        bestSingleSeasonMarks.push(`最多セーブ ${maxSv.stats.sv}S（${maxSv.year}年）`);
      }
    }
  }

  return {
    peakWarYear: peakPt.year,
    peakWarAge: peakPt.age,
    peakWar: peakPt.war,
    bestSingleSeasonMarks,
    latestIsCareerHigh: sorted.length >= 2 && latestPt.year === peakPt.year && peakPt.war >= 1.5,
  };
}

export interface SeasonBreakoutHighlight {
  playerId: string;
  playerName: string;
  age: number;
  isPitcher: boolean;
  war: number;
  prevBestWar: number;
  isLateBloomer: boolean;
  statLine: string;
  badge: string;
}

/** Finds players on `teamKey` who set a personal Career High WAR (or late-bloomer breakout) in `year` (#6, #11). */
export function selectTeamCareerHighBreakouts(
  year: number,
  teamKey: TeamKey,
  yearlyStats: YearlyPlayerRecords,
  currentStats: AccumulatedStats,
  teams: Teams | null,
): SeasonBreakoutHighlight[] {
  const historyByPlayer = new Map<string, PlayerSeasonRecord[]>();
  for (const [yKey, entries] of Object.entries(yearlyStats)) {
    const yNum = Number(yKey);
    if (yNum >= year) continue;
    for (const rec of entries) {
      const arr = historyByPlayer.get(rec.playerId) ?? [];
      arr.push(rec);
      historyByPlayer.set(rec.playerId, arr);
    }
  }

  const highlights: SeasonBreakoutHighlight[] = [];
  const yearEntries = yearlyStats[String(year)];

  if (yearEntries && yearEntries.length > 0) {
    for (const rec of yearEntries.filter((r) => r.teamKey === teamKey)) {
      const prior = historyByPlayer.get(rec.playerId) ?? [];
      if (prior.length === 0) continue;
      const curWar =
        !rec.isPitcher && rec.stats.type === 'bat'
          ? batterWar(rec.stats, fieldingContextFromRecord(rec))
          : rec.isPitcher && rec.stats.type === 'pit'
            ? pitcherWar(rec.stats)
            : 0;
      if (curWar < 1.8) continue;
      const prevBestWar = Math.max(
        0,
        ...prior.map((p) =>
          !p.isPitcher && p.stats.type === 'bat'
            ? batterWar(p.stats, fieldingContextFromRecord(p))
            : p.isPitcher && p.stats.type === 'pit'
              ? pitcherWar(p.stats)
              : 0,
        ),
      );
      if (curWar <= prevBestWar + 0.3) continue;

      const livePlayer = teams
        ? [...teams[teamKey].pitchers, ...teams[teamKey].fielders].find(
            (p) => p.id === rec.playerId,
          )
        : undefined;
      const isLateBloomer =
        rec.age >= 28 &&
        prevBestWar < 1.5 &&
        (livePlayer?.mat === '晩成' || livePlayer?.mat === '超晩成' || rec.age >= 29);

      const statLine =
        !rec.isPitcher && rec.stats.type === 'bat'
          ? `率${(rec.stats.ab > 0 ? rec.stats.h / rec.stats.ab : 0).toFixed(3).replace(/^0/, '')} ${rec.stats.hr}本 ${rec.stats.rbi}打点`
          : rec.isPitcher && rec.stats.type === 'pit'
            ? `${rec.stats.w}勝${rec.stats.l}敗${rec.stats.sv > 0 ? ` ${rec.stats.sv}S` : ''} 防${(rec.stats.ip3 > 0 ? (rec.stats.er * 27) / rec.stats.ip3 : 0).toFixed(2)}`
            : '';

      highlights.push({
        playerId: rec.playerId,
        playerName: rec.playerName,
        age: rec.age,
        isPitcher: rec.isPitcher,
        war: curWar,
        prevBestWar,
        isLateBloomer,
        statLine,
        badge: isLateBloomer ? '遅咲き大ブレイク' : 'キャリアハイ更新',
      });
    }
  } else if (teams) {
    // Live regular season finished before offseason archival: evaluate from `currentStats`
    const club = teams[teamKey];
    for (const p of [...club.fielders, ...club.pitchers]) {
      const prior = historyByPlayer.get(p.id) ?? [];
      if (prior.length === 0) continue;
      const st = currentStats[p.id];
      if (!st) continue;
      const curWar =
        !p.isP && st.type === 'bat'
          ? batterWar(st, fieldingContextFromPlayer(p))
          : p.isP && st.type === 'pit'
            ? pitcherWar(st)
            : 0;
      if (curWar < 1.8) continue;
      const prevBestWar = Math.max(
        0,
        ...prior.map((r) =>
          !r.isPitcher && r.stats.type === 'bat'
            ? batterWar(r.stats, fieldingContextFromRecord(r))
            : r.isPitcher && r.stats.type === 'pit'
              ? pitcherWar(r.stats)
              : 0,
        ),
      );
      if (curWar <= prevBestWar + 0.3) continue;
      const isLateBloomer =
        p.age >= 28 && prevBestWar < 1.5 && (p.mat === '晩成' || p.mat === '超晩成' || p.age >= 29);
      const statLine =
        !p.isP && st.type === 'bat'
          ? `率${(st.ab > 0 ? st.h / st.ab : 0).toFixed(3).replace(/^0/, '')} ${st.hr}本 ${st.rbi}打点`
          : p.isP && st.type === 'pit'
            ? `${st.w}勝${st.l}敗${st.sv > 0 ? ` ${st.sv}S` : ''} 防${(st.ip3 > 0 ? (st.er * 27) / st.ip3 : 0).toFixed(2)}`
            : '';
      highlights.push({
        playerId: p.id,
        playerName: p.name,
        age: p.age,
        isPitcher: p.isP,
        war: curWar,
        prevBestWar,
        isLateBloomer,
        statLine,
        badge: isLateBloomer ? '遅咲き大ブレイク' : 'キャリアハイ更新',
      });
    }
  }

  return highlights.sort((a, b) => b.war - a.war).slice(0, 6);
}

/** Peer comparison entry for Same-Generation / Draft-Class Rivals (#7). */
export interface PeerRivalEntry {
  player: Player;
  teamLabel: string;
  isRetired: boolean;
  ovr: number;
  careerWar: number;
  careerHeadline: string;
  draftBadge: string;
  isTarget: boolean;
}

function entryAgeForOrigin(player: Player): number {
  if (player.draftOrigin === '高卒') return 18;
  if (player.draftOrigin === '社会人') return 24;
  return 22;
}

export function estimateEntryYear(player: Player, currentYear: number): number {
  if (player.foreignProfile) return player.foreignProfile.arrivalYear;
  const entryAge = entryAgeForOrigin(player);
  return currentYear - Math.max(0, player.age - entryAge);
}

export function buildPeerComparison(
  target: Player,
  teams: Teams | null,
  retiredPlayers: readonly Player[],
  careerStats: AccumulatedStats,
  currentYear: number,
  mode: 'sameAge' | 'sameDraftYear',
): { entries: PeerRivalEntry[]; targetRank: number; totalPeers: number } {
  const pool: Array<{ player: Player; teamLabel: string; isRetired: boolean }> = [];
  const seen = new Set<string>();

  if (teams) {
    for (const [tk, team] of Object.entries(teams) as Array<[TeamKey, Teams[TeamKey]]>) {
      for (const p of [...team.pitchers, ...team.fielders]) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        pool.push({ player: p, teamLabel: TINFO[tk].press, isRetired: false });
      }
    }
  }
  for (const p of retiredPlayers) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const tkLabel = p.tk in TINFO ? `${TINFO[p.tk as TeamKey].press}（引退）` : '引退';
    pool.push({ player: p, teamLabel: tkLabel, isRetired: true });
  }
  if (!seen.has(target.id)) {
    const tkLabel = target.tk in TINFO ? TINFO[target.tk as TeamKey].press : '所属';
    pool.push({ player: target, teamLabel: tkLabel, isRetired: false });
  }

  const targetEntryYear = estimateEntryYear(target, currentYear);
  const filtered = pool.filter(({ player }) => {
    if (player.id === target.id) return true;
    if (mode === 'sameAge') return player.age === target.age;
    return estimateEntryYear(player, currentYear) === targetEntryYear;
  });

  const scored: PeerRivalEntry[] = filtered.map(({ player, teamLabel, isRetired }) => {
    const st = careerStats[player.id];
    const careerWar =
      !player.isP && st?.type === 'bat'
        ? batterWar(st, fieldingContextFromPlayer(player))
        : player.isP && st?.type === 'pit'
          ? pitcherWar(st)
          : 0;
    const ovr = calcOVR(player, player.isP ? undefined : player.pos);
    let careerHeadline = '実戦出場なし';
    if (!player.isP && st?.type === 'bat' && st.g > 0) {
      const avg = st.ab > 0 ? (st.h / st.ab).toFixed(3).replace(/^0/, '') : '.000';
      careerHeadline = `${st.h}安打 ${st.hr}本 率${avg}`;
    } else if (player.isP && st?.type === 'pit' && st.g > 0) {
      const ip = st.ip3 / 3;
      const era = ip > 0 ? ((st.er * 9) / ip).toFixed(2) : '0.00';
      careerHeadline = `${st.w}勝${st.sv > 0 ? ` ${st.sv}S` : ''} 防${era} ${st.k}K`;
    }
    const draftBadge = player.foreignProfile
      ? `${player.foreignProfile.arrivalYear}来日`
      : player.draftRound
        ? `ドラフト${player.draftRound}位${player.draftOrigin ? `・${player.draftOrigin}` : ''}`
        : (player.draftOrigin ?? 'プロ生え抜き');

    return {
      player,
      teamLabel,
      isRetired,
      ovr,
      careerWar,
      careerHeadline,
      draftBadge,
      isTarget: player.id === target.id,
    };
  });

  scored.sort((a, b) => b.careerWar - a.careerWar || b.ovr - a.ovr);
  const targetIdx = scored.findIndex((e) => e.isTarget);
  const targetRank = targetIdx >= 0 ? targetIdx + 1 : 1;

  // Keep top 6 plus ensure target is always visible in the slice
  const topSlice = scored.slice(0, 6);
  if (targetIdx >= 6) {
    topSlice.push(scored[targetIdx]!);
  }

  return {
    entries: topSlice,
    targetRank,
    totalPeers: scored.length,
  };
}
