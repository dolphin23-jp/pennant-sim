import { FIELD_POSITIONS, TINFO } from '../data';
import {
  batterWar,
  fieldingContextFromPlayer,
  fieldingContextFromRecord,
  fip,
  formatSignedRuns,
  managedIn,
  formatWar,
  pitcherWar,
  qualifiesForRate,
  STATS_QUALIFICATION,
  uzr,
} from '../engine';
import type {
  AccumulatedStats,
  AchievementEvent,
  ManagerSeason,
  ManagerTenure,
  MidTermGoal,
  Player,
  PlayerSeasonRecord,
  SeasonHonorRecord,
  SeasonTitleRecord,
  TeamKey,
  Teams,
  YearlyPlayerRecords,
} from '../engine';
import type { FieldPosition } from '../presentation/prose';
import { buildHallOfFame, type HistorySource } from './history';
import type { ChampionRecord } from './storage';

export type BadgeCategory = 'team' | 'batting' | 'pitching' | 'legend' | 'challenge';
export type BadgeRarity = 'gold' | 'silver' | 'emerald';

export interface CollectionBadge {
  id: string;
  category: BadgeCategory;
  rarity: BadgeRarity;
  title: string;
  condition: string;
  unlocked: boolean;
  unlockedBy?: string;
  unlockedYear?: number;
}

export interface DreamNineMember {
  slotLabel: string;
  playerId: string;
  playerName: string;
  isPitcher: boolean;
  seasons: number;
  firstYear: number;
  lastYear: number;
  war: number;
  subMetricLabel: string;
  subMetricValue: string;
  statSummary: string;
  isActiveOnClub: boolean;
}

export interface CollectionInput {
  playerTeam: TeamKey;
  currentYear: number;
  /** First year the user managed (>= 2026 by default). */
  startYear: number;
  /** The clubs the manager has led and when; missing: `playerTeam` from `startYear` on. */
  tenures?: readonly ManagerTenure[];
  /** Every season the owner evaluated, and the three-year plans ended (challenge badges). */
  managerHistory?: readonly ManagerSeason[];
  midTermHistory?: readonly MidTermGoal[];
  teams: Teams | null;
  retiredPlayers: Player[];
  overseasPlayers: Player[];
  currentAccumulated: AccumulatedStats;
  leagueCareerAccumulated: AccumulatedStats;
  yearlyStats: YearlyPlayerRecords;
  championHistory: ChampionRecord[];
  awardHistory: SeasonTitleRecord[];
  honorHistory: SeasonHonorRecord[];
  achievementHistory: AchievementEvent[];
  historySource: HistorySource;
}

export const BADGE_CATEGORY_LABEL: Record<BadgeCategory, string> = {
  team: 'ペナント・球団栄誉',
  batting: '打撃・守備コレクション',
  pitching: '投手・快挙コレクション',
  legend: '名球会・育成コレクション',
  challenge: '挑戦・縛りの実績',
};

export function buildCollectionBadges(input: CollectionInput): CollectionBadge[] {
  const {
    playerTeam,
    currentYear,
    startYear,
    teams,
    currentAccumulated,
    yearlyStats,
    championHistory,
    honorHistory,
    achievementHistory,
    historySource,
  } = input;
  // A club's feats count while the manager led it, at every club led.
  const tenures = input.tenures?.length
    ? input.tenures
    : [{ teamKey: playerTeam, fromYear: startYear }];
  const managed = (teamKey: TeamKey | null | undefined, year: number) =>
    Boolean(teamKey) && managedIn(tenures, teamKey as TeamKey, year);

  const ownChampions = championHistory
    .filter((c) => managed(c.champion, c.year))
    .sort((a, b) => a.year - b.year);

  const interleagueWins = championHistory
    .filter((c) => managed(c.interleague?.champion, c.year))
    .sort((a, b) => a.year - b.year);

  // Consecutive Japan Series streaks
  let maxStreak = 0;
  let streakEndYear: number | undefined;
  let curStreak = 0;
  let prevYear = -999;
  for (const c of ownChampions) {
    if (c.year === prevYear + 1) curStreak += 1;
    else curStreak = 1;
    prevYear = c.year;
    if (curStreak > maxStreak) {
      maxStreak = curStreak;
      streakEndYear = c.year;
    }
  }

  // Pennants & 90-win seasons from narrativeEvents / championHistory
  const pennantYears: number[] = [];
  let ninetyWinYear: { year: number; w: number } | null = null;
  for (const [yStr, events] of Object.entries(historySource.narrativeEvents)) {
    const yr = Number(yStr);
    for (const ev of events) {
      if (ev.type === 'seasonReview' && managed(ev.teamKey, yr)) {
        if (ev.rank === 1) pennantYears.push(yr);
        // The first 90-win season unlocks it (not the best one).
        if (ev.wins >= 90 && (!ninetyWinYear || yr < ninetyWinYear.year)) {
          ninetyWinYear = { year: yr, w: ev.wins };
        }
      }
    }
  }
  for (const c of ownChampions) {
    if (c.record && c.record.w >= 90 && (!ninetyWinYear || c.year < ninetyWinYear.year)) {
      ninetyWinYear = { year: c.year, w: c.record.w };
    }
  }
  pennantYears.sort((a, b) => a - b);

  // Collect completed own-club PlayerSeasonRecords from startYear onward, PLUS live in-season snapshot
  const ownRecords: PlayerSeasonRecord[] = Object.values(yearlyStats)
    .flat()
    .filter((r) => r && managed(r.teamKey, r.year));

  const ownClub = teams?.[playerTeam];
  const liveRecords: PlayerSeasonRecord[] = ownClub
    ? [...ownClub.fielders, ...ownClub.pitchers].flatMap((p) => {
        const st = currentAccumulated[p.id];
        if (!st) return [];
        return [
          {
            playerId: p.id,
            playerName: p.name,
            year: currentYear,
            age: p.age,
            teamKey: playerTeam,
            teamName: ownClub.n,
            teamAbbreviation: ownClub.ab,
            isPitcher: p.isP,
            role: p.role,
            position: p._assignedPos ?? p.pos,
            ovr: 0,
            params: p.p,
            stats: st,
          },
        ];
      })
    : [];

  const allOwnSeasons = [...ownRecords, ...liveRecords];
  const ownHonors = honorHistory.filter((h) => managed(h.teamKey, h.year));
  const ownAchievements = achievementHistory.filter((a) => managed(a.teamKey, a.year));

  // Player lookup for draft round check
  const allKnownPlayers = new Map<string, Player>();
  if (teams) {
    for (const t of Object.values(teams)) {
      for (const p of [...t.fielders, ...t.pitchers]) allKnownPlayers.set(p.id, p);
    }
  }
  for (const p of [...input.retiredPlayers, ...input.overseasPlayers]) {
    if (!allKnownPlayers.has(p.id)) allKnownPlayers.set(p.id, p);
  }

  // Scan batting & pitching single-season marks
  let slugger50: { name: string; year: number; hr: number } | null = null;
  let avg350: { name: string; year: number; avg: string } | null = null;
  let triple30: { name: string; year: number; hr: number; sb: number } | null = null;
  let war8Batter: { name: string; year: number; war: number } | null = null;
  let uzr15Fielder: { name: string; year: number; uzrVal: number } | null = null;
  let k220Pitcher: { name: string; year: number; k: number } | null = null;
  let sv40Closer: { name: string; year: number; sv: number } | null = null;
  let war6Pitcher: { name: string; year: number; war: number } | null = null;
  let lateDraftGem: { name: string; year: number; round: string; war: number } | null = null;

  for (const rec of allOwnSeasons) {
    const st = rec.stats;
    if (st.type === 'bat') {
      const ctx = fieldingContextFromRecord(rec);
      const w = batterWar(st, ctx);
      const u = uzr(st, ctx);
      const avg = st.ab > 0 ? st.h / st.ab : 0;
      if (st.hr >= 50 && (!slugger50 || st.hr > slugger50.hr)) {
        slugger50 = { name: rec.playerName, year: rec.year, hr: st.hr };
      }
      if (qualifiesForRate(st, STATS_QUALIFICATION.fullSeasonTeamGames) && avg >= 0.35 && !avg350) {
        avg350 = { name: rec.playerName, year: rec.year, avg: avg.toFixed(3).replace(/^0/, '') };
      }
      if (st.hr >= 30 && st.sb >= 30 && avg >= 0.3 && !triple30) {
        triple30 = { name: rec.playerName, year: rec.year, hr: st.hr, sb: st.sb };
      }
      if (w >= 8.0 && (!war8Batter || w > war8Batter.war)) {
        war8Batter = { name: rec.playerName, year: rec.year, war: w };
      }
      if (u >= 15.0 && (!uzr15Fielder || u > uzr15Fielder.uzrVal)) {
        uzr15Fielder = { name: rec.playerName, year: rec.year, uzrVal: u };
      }
      const pl = allKnownPlayers.get(rec.playerId);
      if (pl && ((pl.draftRound ?? 0) >= 4 || pl.isDev) && w >= 5.0 && !lateDraftGem) {
        lateDraftGem = {
          name: rec.playerName,
          year: rec.year,
          round: pl.draftRound ? `${pl.draftRound}位` : '育成',
          war: w,
        };
      }
    } else {
      const w = pitcherWar(st);
      if (st.k >= 220 && (!k220Pitcher || st.k > k220Pitcher.k)) {
        k220Pitcher = { name: rec.playerName, year: rec.year, k: st.k };
      }
      if (st.sv >= 40 && (!sv40Closer || st.sv > sv40Closer.sv)) {
        sv40Closer = { name: rec.playerName, year: rec.year, sv: st.sv };
      }
      if (w >= 5.5 && (!war6Pitcher || w > war6Pitcher.war)) {
        war6Pitcher = { name: rec.playerName, year: rec.year, war: w };
      }
      const pl = allKnownPlayers.get(rec.playerId);
      if (pl && ((pl.draftRound ?? 0) >= 4 || pl.isDev) && w >= 4.5 && !lateDraftGem) {
        lateDraftGem = {
          name: rec.playerName,
          year: rec.year,
          round: pl.draftRound ? `${pl.draftRound}位` : '育成',
          war: w,
        };
      }
    }
  }

  const tripleCrown = ownHonors.find((h) => h.honorId === 'tripleCrown');
  const pitTripleCrown = ownHonors.find((h) => h.honorId === 'pitchingTripleCrown');
  const sawamura = ownHonors.find((h) => h.honorId === 'sawamura');

  const noHitter = ownAchievements.find(
    (a) => a.kind === 'feat' && a.metricLabel.includes('ノーヒットノーラン'),
  );
  const perfectGame = ownAchievements.find(
    (a) => a.kind === 'feat' && a.metricLabel.includes('完全試合'),
  );
  const hit2000 = ownAchievements.find(
    (a) => a.kind === 'milestone' && a.metricLabel.includes('安打') && a.value >= 2000,
  );
  const hr400 = ownAchievements.find(
    (a) => a.kind === 'milestone' && a.metricLabel.includes('本塁打') && a.value >= 400,
  );
  const win200 = ownAchievements.find(
    (a) => a.kind === 'milestone' && a.metricLabel.includes('勝') && a.value >= 200,
  );
  const save250 = ownAchievements.find(
    (a) => a.kind === 'milestone' && a.metricLabel.includes('セーブ') && a.value >= 250,
  );

  const hallEntries = buildHallOfFame(historySource).filter((h) =>
    managed(h.teamKey, h.retiredYear ?? 0),
  );
  // 8b: the first of them the writers elected (the Hall lists the latest first).
  const firstHall = hallEntries.at(-1);

  const achievements: CollectionBadge[] = [
    // Team (6)
    {
      id: 'first-pennant',
      category: 'team',
      rarity: 'silver',
      title: '悲願のペナント制覇',
      condition: '指揮球団でレギュラーシーズン優勝を達成',
      unlocked: pennantYears.length > 0 || ownChampions.length > 0,
      unlockedYear: pennantYears[0] ?? ownChampions[0]?.year,
      unlockedBy: 'リーグ優勝',
    },
    {
      id: 'first-japan-series',
      category: 'team',
      rarity: 'gold',
      title: '頂点の日本一フラッグ',
      condition: '日本シリーズを制覇し日本一を達成',
      unlocked: ownChampions.length > 0,
      unlockedYear: ownChampions[0]?.year,
      unlockedBy: '日本シリーズ制覇',
    },
    {
      id: 'back-to-back',
      category: 'team',
      rarity: 'gold',
      title: '連覇の証明（V2）',
      condition: '日本シリーズ2連覇を達成',
      unlocked: maxStreak >= 2,
      unlockedYear: streakEndYear,
      unlockedBy: `${maxStreak}連覇`,
    },
    {
      id: 'dynasty-v3',
      category: 'team',
      rarity: 'gold',
      title: '黄金時代の築城（V3）',
      condition: '日本シリーズ3連覇以上を達成',
      unlocked: maxStreak >= 3,
      unlockedYear: streakEndYear,
      unlockedBy: `${maxStreak}連覇`,
    },
    {
      id: 'ninety-wins',
      category: 'team',
      rarity: 'emerald',
      title: '圧倒的支配・90勝軍団',
      condition: '1シーズン90勝以上を記録',
      unlocked: Boolean(ninetyWinYear),
      unlockedYear: ninetyWinYear?.year,
      unlockedBy: ninetyWinYear ? `シーズン${ninetyWinYear.w}勝` : undefined,
    },
    {
      id: 'interleague-champ',
      category: 'team',
      rarity: 'silver',
      title: 'セ・パ交流戦の覇者',
      condition: 'セ・パ交流戦で最高勝率優勝を達成',
      unlocked: interleagueWins.length > 0,
      unlockedYear: interleagueWins[0]?.year,
      unlockedBy: '交流戦優勝',
    },

    // Batting & Defense (6)
    {
      id: 'triple-crown-bat',
      category: 'batting',
      rarity: 'gold',
      title: '三冠王誕生',
      condition: '自球団から打撃三冠王を輩出',
      unlocked: Boolean(tripleCrown),
      unlockedYear: tripleCrown?.year,
      unlockedBy: tripleCrown?.playerName,
    },
    {
      id: 'fifty-homers',
      category: 'batting',
      rarity: 'gold',
      title: 'シーズン50本塁打の衝撃',
      condition: '自球団選手がシーズン50本塁打以上を記録',
      unlocked: Boolean(slugger50),
      unlockedYear: slugger50?.year,
      unlockedBy: slugger50 ? `${slugger50.name}（${slugger50.hr}本）` : undefined,
    },
    {
      id: 'avg-350',
      category: 'batting',
      rarity: 'silver',
      title: '安打製造機・打率.350',
      condition: '規定打席到達でシーズン打率.350以上を記録',
      unlocked: Boolean(avg350),
      unlockedYear: avg350?.year,
      unlockedBy: avg350 ? `${avg350.name}（${avg350.avg}）` : undefined,
    },
    {
      id: 'triple-three',
      category: 'batting',
      rarity: 'gold',
      title: 'トリプルスリー達成',
      condition: '打率3割・30本塁打・30盗塁を同一シーズンに達成',
      unlocked: Boolean(triple30),
      unlockedYear: triple30?.year,
      unlockedBy: triple30 ? `${triple30.name}（${triple30.hr}本・${triple30.sb}盗）` : undefined,
    },
    {
      id: 'war-8-monster',
      category: 'batting',
      rarity: 'gold',
      title: '超人野手・WAR 8.0',
      condition: '自球団野手がシーズンWAR 8.0以上を記録',
      unlocked: Boolean(war8Batter),
      unlockedYear: war8Batter?.year,
      unlockedBy: war8Batter ? `${war8Batter.name}（WAR ${formatWar(war8Batter.war)}）` : undefined,
    },
    {
      id: 'uzr-15-wizard',
      category: 'batting',
      rarity: 'emerald',
      title: '鉄壁の守備職人・UZR +15',
      condition: '自球団野手がシーズンUZR +15.0以上を記録',
      unlocked: Boolean(uzr15Fielder),
      unlockedYear: uzr15Fielder?.year,
      unlockedBy: uzr15Fielder
        ? `${uzr15Fielder.name}（UZR ${formatSignedRuns(uzr15Fielder.uzrVal)}）`
        : undefined,
    },

    // Pitching (6)
    {
      id: 'pitching-triple-crown',
      category: 'pitching',
      rarity: 'gold',
      title: '投手三冠の絶対エース',
      condition: '自球団から投手三冠を輩出',
      unlocked: Boolean(pitTripleCrown),
      unlockedYear: pitTripleCrown?.year,
      unlockedBy: pitTripleCrown?.playerName,
    },
    {
      id: 'sawamura-winner',
      category: 'pitching',
      rarity: 'gold',
      title: '沢村栄治賞の栄誉',
      condition: '自球団投手が沢村賞を受賞',
      unlocked: Boolean(sawamura),
      unlockedYear: sawamura?.year,
      unlockedBy: sawamura?.playerName,
    },
    {
      id: 'no-hitter-feat',
      category: 'pitching',
      rarity: 'silver',
      title: 'ノーヒットノーランの快挙',
      condition: '自球団投手がノーヒットノーランを達成',
      unlocked: Boolean(noHitter || perfectGame),
      unlockedYear: (perfectGame ?? noHitter)?.year,
      unlockedBy: (perfectGame ?? noHitter)?.playerName,
    },
    {
      id: 'perfect-game-feat',
      category: 'pitching',
      rarity: 'gold',
      title: '完全試合・27人の伝説',
      condition: '自球団投手が完全試合を達成',
      unlocked: Boolean(perfectGame),
      unlockedYear: perfectGame?.year,
      unlockedBy: perfectGame?.playerName,
    },
    {
      id: 'k-220-doctor',
      category: 'pitching',
      rarity: 'emerald',
      title: 'ドクターK・220奪三振',
      condition: '自球団投手がシーズン220奪三振以上を記録',
      unlocked: Boolean(k220Pitcher),
      unlockedYear: k220Pitcher?.year,
      unlockedBy: k220Pitcher ? `${k220Pitcher.name}（${k220Pitcher.k}奪三振）` : undefined,
    },
    {
      id: 'saves-40-guardian',
      category: 'pitching',
      rarity: 'silver',
      title: '絶対的守護神・40セーブ',
      condition: '自球団投手がシーズン40セーブ以上、または投手WAR 5.5以上を記録',
      unlocked: Boolean(sv40Closer || war6Pitcher),
      unlockedYear: (sv40Closer ?? war6Pitcher)?.year,
      unlockedBy: sv40Closer
        ? `${sv40Closer.name}（${sv40Closer.sv}S）`
        : war6Pitcher
          ? `${war6Pitcher.name}（WAR ${formatWar(war6Pitcher.war)}）`
          : undefined,
    },

    // Legend & Development (6)
    {
      id: 'meikyukai-2000h',
      category: 'legend',
      rarity: 'gold',
      title: '名球会・通算2000安打',
      condition: '自球団在籍選手が通算2000安打を達成',
      unlocked: Boolean(hit2000),
      unlockedYear: hit2000?.year,
      unlockedBy: hit2000?.playerName,
    },
    {
      id: 'legend-400hr',
      category: 'legend',
      rarity: 'gold',
      title: '大砲の勲章・通算400本塁打',
      condition: '自球団在籍選手が通算400本塁打を達成',
      unlocked: Boolean(hr400),
      unlockedYear: hr400?.year,
      unlockedBy: hr400?.playerName,
    },
    {
      id: 'meikyukai-200w',
      category: 'legend',
      rarity: 'gold',
      title: '名球会・通算200勝',
      condition: '自球団在籍投手が通算200勝を達成',
      unlocked: Boolean(win200),
      unlockedYear: win200?.year,
      unlockedBy: win200?.playerName,
    },
    {
      id: 'meikyukai-250sv',
      category: 'legend',
      rarity: 'gold',
      title: '名球会・通算250セーブ',
      condition: '自球団在籍投手が通算250セーブを達成',
      unlocked: Boolean(save250),
      unlockedYear: save250?.year,
      unlockedBy: save250?.playerName,
    },
    {
      id: 'late-round-star',
      category: 'legend',
      rarity: 'emerald',
      title: '慧眼スカウト・下位指名の星',
      condition: 'ドラフト4位以下または育成出身の選手がシーズンWAR 4.5以上を記録',
      unlocked: Boolean(lateDraftGem),
      unlockedYear: lateDraftGem?.year,
      unlockedBy: lateDraftGem
        ? `${lateDraftGem.name}（${lateDraftGem.round}・WAR ${formatWar(lateDraftGem.war)}）`
        : undefined,
    },
    {
      id: 'hall-of-famer',
      category: 'legend',
      rarity: 'gold',
      title: '野球殿堂への刻印',
      condition: '就任以降に引退した自球団選手から殿堂入り選手を輩出',
      unlocked: Boolean(firstHall),
      unlockedYear: firstHall?.vote?.year ?? firstHall?.retiredYear ?? undefined,
      unlockedBy: firstHall?.playerName,
    },
  ];
  return [...achievements, ...buildChallengeBadges(input, tenures, ownChampions)];
}

/**
 * 挑戦型の実績: feats with a handicap — a pennant from last place, on the league's smallest
 * payroll, with no foreign regulars; a Japan Series with only 生え抜き, at きびしい, within three
 * years of last place; a comeback after a dismissal; three plans met.
 */
export function buildChallengeBadges(
  input: Pick<
    CollectionInput,
    'managerHistory' | 'midTermHistory' | 'historySource' | 'championHistory'
  >,
  tenures: readonly ManagerTenure[],
  ownChampions: readonly ChampionRecord[],
): CollectionBadge[] {
  const seasons = [...(input.managerHistory ?? [])].sort((a, b) => a.year - b.year);
  const clubOf = (season: ManagerSeason) => season.teamKey ?? tenures[0]?.teamKey;
  const championYears = new Set(ownChampions.map((record) => record.year));
  const wonSeries = (season: ManagerSeason) =>
    season.postseason === 'champion' || championYears.has(season.year);
  // A club's final place in a year: the season review written when the year closed, or the
  // manager's own record of it.
  const rankOf = (teamKey: TeamKey | undefined, year: number): number | undefined => {
    if (!teamKey) return undefined;
    const review = (input.historySource.narrativeEvents[String(year)] ?? []).find(
      (event) => event.type === 'seasonReview' && event.teamKey === teamKey,
    );
    if (review && review.type === 'seasonReview') return review.rank;
    return seasons.find((season) => season.year === year && clubOf(season) === teamKey)?.finalRank;
  };
  const clubName = (season: ManagerSeason | undefined) => {
    const key = season && clubOf(season);
    return key ? TINFO[key].n : undefined;
  };

  const gekokujo = seasons.find(
    (season) => season.finalRank === 1 && rankOf(clubOf(season), season.year - 1) === 6,
  );
  const fromLastToTop = seasons.find(
    (season) =>
      wonSeries(season) &&
      [1, 2, 3].some((back) => rankOf(clubOf(season), season.year - back) === 6),
  );
  const payrollUnderdog = seasons.find(
    (season) => season.finalRank === 1 && season.payrollRank === 6,
  );
  const homegrownChampion = seasons.find((season) => wonSeries(season) && season.homegrownOnly);
  const noForeignPennant = seasons.find(
    (season) => season.finalRank === 1 && season.foreignFree === true,
  );
  const hardChampion = seasons.find((season) => wonSeries(season) && season.difficulty === 'hard');
  const dismissedYears = tenures
    .filter((tenure) => tenure.dismissed && tenure.toYear !== undefined)
    .map((tenure) => tenure.toYear!);
  const comeback = seasons.find(
    (season) =>
      (season.finalRank === 1 || wonSeries(season)) &&
      dismissedYears.some((year) => season.year > year),
  );
  const plansMet = (input.midTermHistory ?? []).filter((plan) => plan.result === 'achieved');
  const thirdPlan = plansMet[2];

  const badge = (
    id: string,
    rarity: CollectionBadge['rarity'],
    title: string,
    condition: string,
    season: ManagerSeason | undefined,
  ): CollectionBadge => ({
    id,
    category: 'challenge',
    rarity,
    title,
    condition,
    unlocked: Boolean(season),
    unlockedYear: season?.year,
    unlockedBy: clubName(season),
  });
  return [
    badge('gekokujo', 'gold', '下剋上', '前年最下位の球団でリーグ優勝', gekokujo),
    badge(
      'last-to-top-3y',
      'gold',
      '最下位から頂点へ',
      '最下位に沈んだ球団を3年以内に日本一へ導く',
      fromLastToTop,
    ),
    badge(
      'payroll-underdog',
      'gold',
      '持たざる者の優勝',
      'リーグ最少の年俸総額でリーグ優勝',
      payrollUnderdog,
    ),
    badge(
      'homegrown-champion',
      'gold',
      '純血の日本一',
      '主力が全員生え抜きのチームで日本一',
      homegrownChampion,
    ),
    badge(
      'no-foreign-pennant',
      'silver',
      '日本人だけの優勝',
      '外国人選手を主力に使わずにリーグ優勝',
      noForeignPennant,
    ),
    badge(
      'hard-champion',
      'gold',
      '茨の道の日本一',
      '難易度「きびしい」で一年を通して戦い日本一',
      hardChampion,
    ),
    badge(
      'comeback-after-dismissal',
      'silver',
      '不死鳥',
      '解任された後、新天地でリーグ優勝か日本一',
      comeback,
    ),
    {
      id: 'mid-term-thrice',
      category: 'challenge',
      rarity: 'emerald',
      title: '有言実行',
      condition: 'オーナーの中期計画を3度達成',
      unlocked: Boolean(thirdPlan),
      unlockedYear: thirdPlan?.settledYear,
      unlockedBy: thirdPlan ? TINFO[thirdPlan.teamKey].n : undefined,
    },
  ];
}

/**
 * Builds the All-Time Franchise Dream Nine & Legend Pitchers for `teamKey`, ranked by
 * cumulative WAR earned while wearing `teamKey`'s uniform (historical + current season).
 */
export function buildDreamNine(
  yearlyStats: YearlyPlayerRecords,
  teams: Teams | null,
  currentStats: AccumulatedStats,
  teamKey: TeamKey,
  currentYear: number,
): DreamNineMember[] {
  const clubRecords = Object.values(yearlyStats)
    .flat()
    .filter((r) => r && r.teamKey === teamKey);

  const club = teams?.[teamKey];
  const activeIds = new Set<string>(
    club ? [...club.fielders, ...club.pitchers].map((p) => p.id) : [],
  );

  // Include live in-progress season stats if not yet committed to yearlyStats
  const hasCurrentYearInLedger = Boolean(yearlyStats[String(currentYear)]?.length);
  const liveClubRecords: PlayerSeasonRecord[] =
    !hasCurrentYearInLedger && club
      ? [...club.fielders, ...club.pitchers].flatMap((p) => {
          const st = currentStats[p.id];
          if (!st || st.g <= 0) return [];
          return [
            {
              playerId: p.id,
              playerName: p.name,
              year: currentYear,
              age: p.age,
              teamKey,
              teamName: club.n,
              teamAbbreviation: club.ab,
              isPitcher: p.isP,
              role: p.role,
              position: p._assignedPos ?? p.pos,
              ovr: 0,
              params: p.p,
              stats: st,
            },
          ];
        })
      : [];

  interface Agg {
    playerId: string;
    playerName: string;
    isPitcher: boolean;
    seasons: number;
    firstYear: number;
    lastYear: number;
    war: number;
    uzrSum: number;
    posCounts: Map<FieldPosition, number>;
    gs: number;
    sv: number;
    w: number;
    k: number;
    ip3: number;
    er: number;
    hrAllowed: number;
    bbAllowed: number;
    hbpAllowed: number;
    h: number;
    ab: number;
    hr: number;
    rbi: number;
  }

  const byPlayer = new Map<string, Agg>();
  for (const rec of [...clubRecords, ...liveClubRecords]) {
    const st = rec.stats;
    if (st.g <= 0) continue;
    let agg = byPlayer.get(rec.playerId);
    if (!agg) {
      agg = {
        playerId: rec.playerId,
        playerName: rec.playerName,
        isPitcher: rec.isPitcher,
        seasons: 0,
        firstYear: rec.year,
        lastYear: rec.year,
        war: 0,
        uzrSum: 0,
        posCounts: new Map(),
        gs: 0,
        sv: 0,
        w: 0,
        k: 0,
        ip3: 0,
        er: 0,
        hrAllowed: 0,
        bbAllowed: 0,
        hbpAllowed: 0,
        h: 0,
        ab: 0,
        hr: 0,
        rbi: 0,
      };
      byPlayer.set(rec.playerId, agg);
    }
    agg.playerName = rec.playerName;
    agg.seasons += 1;
    agg.firstYear = Math.min(agg.firstYear, rec.year);
    agg.lastYear = Math.max(agg.lastYear, rec.year);
    if (st.type === 'bat') {
      const ctx = fieldingContextFromRecord(rec);
      agg.war += batterWar(st, ctx);
      agg.uzrSum += uzr(st, ctx);
      if (rec.position) {
        agg.posCounts.set(rec.position, (agg.posCounts.get(rec.position) ?? 0) + st.g);
      }
      agg.h += st.h;
      agg.ab += st.ab;
      agg.hr += st.hr;
      agg.rbi += st.rbi;
    } else {
      agg.war += pitcherWar(st);
      agg.gs += st.gs;
      agg.sv += st.sv;
      agg.w += st.w;
      agg.k += st.k;
      agg.ip3 += st.ip3;
      agg.er += st.er;
      agg.hrAllowed += st.hr;
      agg.bbAllowed += st.bb;
      agg.hbpAllowed += st.hbp;
    }
  }

  // Fallback for brand-new club roster if no games played yet
  if (byPlayer.size === 0 && club) {
    for (const p of [...club.fielders, ...club.pitchers]) {
      const ctx = fieldingContextFromPlayer(p);
      const map = new Map<FieldPosition, number>();
      if (ctx.position) map.set(ctx.position, 1);
      byPlayer.set(p.id, {
        playerId: p.id,
        playerName: p.name,
        isPitcher: p.isP,
        seasons: 1,
        firstYear: currentYear,
        lastYear: currentYear,
        war: 0,
        uzrSum: 0,
        posCounts: map,
        gs: p.role === '先発' ? 1 : 0,
        sv: p.role === 'クローザー' ? 1 : 0,
        w: 0,
        k: 0,
        ip3: 0,
        er: 0,
        hrAllowed: 0,
        bbAllowed: 0,
        hbpAllowed: 0,
        h: 0,
        ab: 0,
        hr: 0,
        rbi: 0,
      });
    }
  }

  const allAggs = [...byPlayer.values()];
  const chosenIds = new Set<string>();

  const toBatterMember = (slotLabel: string, agg: Agg): DreamNineMember => {
    const avg = agg.ab > 0 ? (agg.h / agg.ab).toFixed(3).replace(/^0/, '') : '.---';
    return {
      slotLabel,
      playerId: agg.playerId,
      playerName: agg.playerName,
      isPitcher: false,
      seasons: agg.seasons,
      firstYear: agg.firstYear,
      lastYear: agg.lastYear,
      war: Math.round(agg.war * 10) / 10,
      subMetricLabel: '通算UZR',
      subMetricValue: formatSignedRuns(Math.round(agg.uzrSum * 10) / 10),
      statSummary: `${avg} ${agg.h}安打 ${agg.hr}本 ${agg.rbi}打点`,
      isActiveOnClub: activeIds.has(agg.playerId),
    };
  };

  const toPitcherMember = (slotLabel: string, agg: Agg): DreamNineMember => {
    const era = agg.ip3 > 0 ? ((agg.er * 27) / agg.ip3).toFixed(2) : '-.--';
    const calcFip =
      agg.ip3 > 0
        ? fip({
            type: 'pit',
            name: agg.playerName,
            g: 1,
            gs: agg.gs,
            w: agg.w,
            l: 0,
            sv: agg.sv,
            hld: 0,
            bs: 0,
            ip3: agg.ip3,
            h: 0,
            bb: agg.bbAllowed,
            k: agg.k,
            er: agg.er,
            pc: 0,
            r: agg.er,
            hbp: agg.hbpAllowed,
            hr: agg.hrAllowed,
            bf: 1,
          })
        : null;
    return {
      slotLabel,
      playerId: agg.playerId,
      playerName: agg.playerName,
      isPitcher: true,
      seasons: agg.seasons,
      firstYear: agg.firstYear,
      lastYear: agg.lastYear,
      war: Math.round(agg.war * 10) / 10,
      subMetricLabel: '通算FIP',
      subMetricValue: calcFip === null ? '-.--' : calcFip.toFixed(2),
      statSummary: `防${era} ${agg.w}勝 ${agg.sv ? `${agg.sv}S ` : ''}${agg.k}奪三振`,
      isActiveOnClub: activeIds.has(agg.playerId),
    };
  };

  const members: DreamNineMember[] = [];

  // 8 field positions
  for (const pos of FIELD_POSITIONS) {
    const best = allAggs
      .filter((a) => !a.isPitcher && !chosenIds.has(a.playerId) && (a.posCounts.get(pos) ?? 0) > 0)
      .sort(
        (a, b) => b.war - a.war || (b.posCounts.get(pos) ?? 0) - (a.posCounts.get(pos) ?? 0),
      )[0];
    if (best) {
      chosenIds.add(best.playerId);
      members.push(toBatterMember(pos, best));
    }
  }

  // DH / Best remaining batter
  const bestDh = allAggs
    .filter((a) => !a.isPitcher && !chosenIds.has(a.playerId))
    .sort((a, b) => b.war - a.war || b.hr - a.hr)[0];
  if (bestDh) {
    chosenIds.add(bestDh.playerId);
    members.push(toBatterMember('DH・強打者', bestDh));
  }

  // Ace Starters (Top 2)
  const starters = allAggs
    .filter((a) => a.isPitcher && a.gs >= Math.max(1, a.sv))
    .sort((a, b) => b.war - a.war || b.w - a.w);
  if (starters[0]) {
    chosenIds.add(starters[0].playerId);
    members.push(toPitcherMember('歴代エース', starters[0]));
  }
  if (starters[1]) {
    chosenIds.add(starters[1].playerId);
    members.push(toPitcherMember('先発二本柱', starters[1]));
  }

  // All-Time Closer
  const closer = allAggs
    .filter((a) => a.isPitcher && !chosenIds.has(a.playerId))
    .sort((a, b) => b.sv * 0.12 + b.war - (a.sv * 0.12 + a.war))[0];
  if (closer) {
    chosenIds.add(closer.playerId);
    members.push(toPitcherMember('歴代守護神', closer));
  }

  return members;
}
