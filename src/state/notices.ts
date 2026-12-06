import { CENTRAL, PACIFIC, TINFO } from '../data';
import {
  ACHIEVEMENT_KIND_LABEL,
  displayOVR,
  farmPlayerLine,
  featOrdinalText,
  featPreviousText,
  isCombinedPerfectGame,
  magicLit,
  raceReachedDate,
} from '../engine';
import { buildForeignAdaptationNote, describeInjuryReturnWelcome } from '../presentation/prose';
import type {
  ForeignLifecycleEvent,
  LineupRestoration,
  LineupSubstitution,
  NotableEventType,
  PopularityChange,
  RaceStatus,
} from '../engine';
import type {
  AccumulatedStats,
  AchievementEvent,
  FarmStats,
  GameBoxScore,
  InSeasonAwakeningEvent,
  Player,
  PlayerParams,
  PostGameEvents,
  ScheduleGame,
  StandingRecord,
  Team,
  TeamKey,
} from '../engine';
import type {
  InjuryNarrativeEvent,
  NarrativeEvent,
  TransactionNarrativeEvent,
} from '../narrative/types';
import type { Notice } from './storage';
import { createTrainingPolicyNotices, trainingPolicyNote } from './trainingNotices';

const PARAMETER_LABELS: Partial<Record<keyof PlayerParams, string>> = {
  vel: '球速',
  ctrl: '制球',
  stam: 'スタミナ',
  nobi: 'ノビ',
  fld: '守備',
  cf: '直球対応',
  cb: '変化球対応',
  pw: '長打力',
  dc: '選球眼',
  sp: '走力',
  df: '守備力',
  arm: '肩力',
  bnt: 'バント',
  ld: 'リード',
};

interface OffseasonAwakeningSummary {
  tk: string;
  name: string;
  player: Player;
  events: Array<{ param: keyof PlayerParams; boost: number }>;
  isBreakthrough: boolean;
  newSpecial: { n: string } | null;
}

function parameterLabel(parameter: keyof PlayerParams): string {
  return PARAMETER_LABELS[parameter] ?? String(parameter);
}

function awakeningBody(event: {
  changes: Array<{ param: keyof PlayerParams; boost: number }>;
  isBreakthrough: boolean;
  newSpecial: string | null;
}): string {
  const changes = event.changes
    .map((change) => `${parameterLabel(change.param)} +${change.boost}`)
    .join(' / ');
  const details = [changes];
  if (event.isBreakthrough) details.push('限界突破が発生');
  if (event.newSpecial) details.push(`特殊能力「${event.newSpecial}」を獲得`);
  return details.filter(Boolean).join('。');
}

function noticeId(parts: Array<string | number | null | undefined>): string {
  return parts.map((part) => String(part ?? '')).join(':');
}

/** Game results kept in the history (single games and skip digests). They have a cap of
 * their own, so a run of single games never pushes the season's rarer news out. */
export const GAME_NOTICE_LIMIT = 5;

export function mergeNotices(current: Notice[], incoming: Notice[], limit = 80): Notice[] {
  if (!incoming.length) return current;
  const seen = new Set<string>();
  const unique = [...incoming, ...current].filter((notice) => {
    if (seen.has(notice.id)) return false;
    seen.add(notice.id);
    return true;
  });
  // The latest results by date: older saves stored a skip's games oldest first.
  const keptGames = new Set(
    unique
      .map((notice, index) => ({ notice, index }))
      .filter(({ notice }) => notice.kind === 'game')
      .sort(
        (first, second) =>
          (second.notice.date ?? '').localeCompare(first.notice.date ?? '') ||
          first.index - second.index,
      )
      .slice(0, GAME_NOTICE_LIMIT)
      .map(({ notice }) => notice.id),
  );
  return unique
    .filter((notice) => notice.kind !== 'game' || keptGames.has(notice.id))
    .slice(0, limit);
}

export function createInSeasonDevelopmentNotices(
  events: PostGameEvents,
  playerTeam: TeamKey,
  date: string,
): Notice[] {
  return events.awakenings
    .filter((event) => event.teamKey === playerTeam)
    .map((event: InSeasonAwakeningEvent) => ({
      id: noticeId(['awakening', date, event.playerId]),
      kind: 'awakening',
      title: event.isBreakthrough ? `限界突破！ ${event.name}` : `覚醒！ ${event.name}`,
      body: awakeningBody(event),
      tone: 'good',
      date,
      playerId: event.playerId,
      teamKey: event.teamKey,
    }));
}

function awakeningEntries(player: Player) {
  return (player.growthLog ?? []).filter((entry) => entry.type === 'awakening');
}

/**
 * The user's players who finished their rehab games (リハビリ登板) in the farm during an
 * advance: ready for the 一軍 again, with what they did there.
 */
export function createRehabNotices(
  beforeTeam: Team,
  afterTeam: Team,
  playerTeam: TeamKey,
  date: string,
  farmStats: FarmStats,
): Notice[] {
  const inRehab = new Set(
    [...beforeTeam.pitchers, ...beforeTeam.fielders]
      .filter((player) => (player.rehabGames ?? 0) > 0)
      .map((player) => player.id),
  );
  if (!inRehab.size) return [];
  return [...afterTeam.pitchers, ...afterTeam.fielders]
    .filter(
      (player) =>
        inRehab.has(player.id) &&
        !player.rehabGames &&
        player.activeRoster === false &&
        (player.injuryDays ?? 0) <= 0,
    )
    .map((player) => {
      const line = farmPlayerLine(player, farmStats[player.id]);
      return {
        id: noticeId(['rehab-done', date, player.id]),
        kind: 'growth',
        title: `${player.name} 調整完了`,
        body: `故障明けの二軍戦での調整（リハビリ）を終え、一軍に戻れる状態です。${
          line ? `今季の${line.compactLine}。` : ''
        }`,
        tone: 'info',
        date,
        playerId: player.id,
        teamKey: playerTeam,
      } satisfies Notice;
    });
}

export function createSkippedInSeasonDevelopmentNotices(
  beforeTeam: Team,
  afterTeam: Team,
  playerTeam: TeamKey,
  date: string,
): Notice[] {
  const beforeCounts = new Map(
    [...beforeTeam.pitchers, ...beforeTeam.fielders].map((player) => [
      player.id,
      awakeningEntries(player).length,
    ]),
  );
  return [...afterTeam.pitchers, ...afterTeam.fielders].flatMap<Notice>((player) => {
    const entries = awakeningEntries(player);
    const priorCount = beforeCounts.get(player.id) ?? 0;
    return entries.slice(priorCount).map((entry, index) => ({
      id: noticeId(['skip-awakening', date, player.id, priorCount + index]),
      kind: 'awakening',
      title: entry.isBreakthrough ? `限界突破！ ${player.name}` : `覚醒！ ${player.name}`,
      body: awakeningBody({
        changes: entry.events ?? [],
        isBreakthrough: Boolean(entry.isBreakthrough),
        newSpecial: entry.newSpecial ?? null,
      }),
      tone: 'good',
      date,
      playerId: player.id,
      teamKey: playerTeam,
    }));
  });
}

function latestAnnualGrowth(player: Player) {
  return [...(player.growthLog ?? [])]
    .reverse()
    .find((entry) => entry.type !== 'awakening' && Array.isArray(entry.changes));
}

export function createOffseasonDevelopmentNotices(
  originalTeam: Team,
  grownTeam: Team,
  awakeEvents: OffseasonAwakeningSummary[],
  playerTeam: TeamKey,
  year: number,
): Notice[] {
  const originalById = new Map(
    [...originalTeam.pitchers, ...originalTeam.fielders].map((player) => [player.id, player]),
  );
  const grownPlayers = [...grownTeam.pitchers, ...grownTeam.fielders];
  const growthNotices = grownPlayers
    .map((player): Notice | null => {
      const original = originalById.get(player.id);
      if (!original) return null;
      // The overall OVR, as the growth cards and every list show it.
      const before = displayOVR(original, original.isP ? undefined : original.pos);
      const after = displayOVR(player, player.isP ? undefined : player.pos);
      const delta = after - before;
      if (Math.abs(delta) < 3) return null;
      const latest = latestAnnualGrowth(player);
      const changeText = (latest?.changes ?? [])
        .slice()
        .sort((first, second) => Math.abs(second.diff) - Math.abs(first.diff))
        .slice(0, 5)
        .map(
          (change) => `${parameterLabel(change.param)} ${change.diff > 0 ? '+' : ''}${change.diff}`,
        )
        .join(' / ');
      return {
        id: noticeId(['growth', year, player.id]),
        kind: 'growth',
        title: delta > 0 ? `大きく成長：${player.name}` : `能力変動：${player.name}`,
        body: `OVR ${before} → ${after}（${delta > 0 ? '+' : ''}${delta}）${changeText ? `。${changeText}` : ''}${trainingPolicyNote(player)}`,
        tone: delta > 0 ? 'good' : 'warn',
        date: `${year}年オフシーズン`,
        playerId: player.id,
        teamKey: playerTeam,
      };
    })
    .filter((notice): notice is Notice => notice !== null)
    .sort((first, second) => {
      const firstDelta = Number(first.body.match(/（([+-]?\d+)）/)?.[1] ?? 0);
      const secondDelta = Number(second.body.match(/（([+-]?\d+)）/)?.[1] ?? 0);
      return Math.abs(secondDelta) - Math.abs(firstDelta);
    })
    .slice(0, 10);

  const awakeningNotices = awakeEvents
    .filter((event) => event.tk === playerTeam)
    .map<Notice>((event) => ({
      id: noticeId(['offseason-awakening', year, event.player.id]),
      kind: 'awakening',
      title: event.isBreakthrough ? `オフの限界突破！ ${event.name}` : `オフの覚醒！ ${event.name}`,
      body: awakeningBody({
        changes: event.events,
        isBreakthrough: event.isBreakthrough,
        newSpecial: event.newSpecial?.n ?? null,
      }),
      tone: 'good',
      date: `${year}年オフシーズン`,
      playerId: event.player.id,
      teamKey: playerTeam,
    }));

  return [
    ...awakeningNotices,
    ...growthNotices,
    ...createTrainingPolicyNotices(grownTeam, playerTeam, year),
  ];
}

function achievementTitle(event: AchievementEvent): string {
  const team = TINFO[event.teamKey].press;
  const label = ACHIEVEMENT_KIND_LABEL[event.kind];
  if (event.kind === 'milestone') {
    return `【メモリアル達成】${team} ${event.playerName} ${event.metricLabel}${event.value}到達`;
  }
  if (event.kind === 'feat') {
    return event.feat?.type === 'combinedNoHitter'
      ? `【${label}】${team} ${event.metricLabel}達成`
      : `【${label}】${team} ${event.playerName} ${event.metricLabel}達成`;
  }
  if (event.kind === 'seasonRecord') {
    return `【${label}】${team} ${event.playerName}が${event.metricLabel}${event.value}でシーズン最多を更新`;
  }
  return `【${label}】${team} ${event.playerName}が通算${event.metricLabel}${event.value}で歴代最多を更新`;
}

function achievementBody(event: AchievementEvent): string {
  if (event.kind === 'milestone') {
    return `${event.metricLabel}が${event.value}に到達しました。`;
  }
  if (event.kind === 'feat') {
    const feat = event.feat;
    if (!feat) return `${event.metricLabel}を達成しました。`;
    const opponent = TINFO[feat.opponentKey].press;
    const how =
      feat.type === 'combinedNoHitter'
        ? `${(feat.pitcherNames ?? [event.playerName]).join('→')}の継投で${opponent}打線を${isCombinedPerfectGame(event) ? '一人の走者も出さずに' : '無安打無得点に'}抑えました。`
        : feat.type === 'cycle'
          ? `${opponent}戦で単打・二塁打・三塁打・本塁打を放ちました。`
          : `${opponent}打線を${feat.type === 'perfectGame' ? '一人の走者も出さずに' : '無安打無得点に'}抑えました。`;
    const since = featPreviousText(feat, event.year);
    return `${how}${featOrdinalText(feat)}${since ? `、${since}` : ''}。`;
  }
  if (!event.previousHolderName || event.previousValue == null) {
    return `現在チームが把握している中で最多の${event.metricLabel}です。`;
  }
  return `これまでの最多は${event.previousHolderName}の${event.previousValue}。これを更新しました。`;
}

export function createAchievementNotices(
  events: AchievementEvent[],
  playerTeam?: TeamKey,
): Notice[] {
  return events.map((event) => ({
    id: noticeId(['achievement', event.id]),
    kind: 'achievement',
    title: achievementTitle(event),
    body: achievementBody(event),
    // Another club's feat is news, not the club's good news.
    tone: playerTeam === undefined || event.teamKey === playerTeam ? 'good' : 'info',
    date: event.date,
    playerId: event.playerId,
    teamKey: event.teamKey,
  }));
}

export function createGameResultNotice(box: GameBoxScore, playerTeam: TeamKey): Notice | null {
  if (box.homeKey !== playerTeam && box.awayKey !== playerTeam) return null;
  const isHome = box.homeKey === playerTeam;
  const opponentKey = isHome ? box.awayKey : box.homeKey;
  const teamScore = isHome ? box.homeScore : box.awayScore;
  const opponentScore = isHome ? box.awayScore : box.homeScore;
  const outcome = box.tie ? '引分' : teamScore > opponentScore ? '勝利' : '敗戦';
  const tone = box.tie ? 'info' : teamScore > opponentScore ? 'good' : 'warn';
  return {
    id: noticeId(['game', box.gameId]),
    kind: 'game',
    title: `${TINFO[opponentKey].press}戦 ${outcome}（${teamScore}-${opponentScore}）`,
    body: box.headline || box.decisions.winnerText || '試合が終了しました。',
    tone,
    date: box.date,
    teamKey: playerTeam,
    gameId: box.gameId,
  };
}

/** Renewals, releases, MLB moves and adaptation of the user's foreign players. */
export function createForeignLifecycleNotices(
  events: ForeignLifecycleEvent[],
  playerTeam: TeamKey,
  year: number,
): Notice[] {
  return events
    .filter((event) => event.teamKey === playerTeam)
    .map((event) => ({
      id: `foreign:${year}:${event.playerId}:${event.type}`,
      kind: 'system',
      title:
        event.type === 'renewed'
          ? `${event.name}と${event.contractYearsRemaining}年契約で更新`
          : event.type === 'mlbTransfer'
            ? `${event.name}がMLBへ移籍`
            : event.type === 'released'
              ? `${event.name}が契約満了で退団`
              : event.adaptationAfter >= event.adaptationBefore
                ? `${event.name}が日本野球へ適応`
                : `${event.name}が日本野球への対応に苦戦`,
      body: `${event.origin}出身・NPB ${event.npbSeasons}季・適応 ${event.adaptationAfter.toFixed(2)}・OVR ${event.ovr}。${buildForeignAdaptationNote(event)}`,
      tone:
        event.type === 'renewed' ||
        (event.type === 'adaptation' && event.adaptationAfter >= event.adaptationBefore)
          ? 'good'
          : event.type === 'mlbTransfer'
            ? 'info'
            : 'warn',
      date: `${year}年オフ`,
      playerId: event.playerId,
      teamKey: playerTeam,
    }));
}

/** Playing time after which a first-year foreign player's adaptation shows itself. */
export const FOREIGN_DEBUT_PLATE_APPEARANCES = 80;
export const FOREIGN_DEBUT_OUTS = 75;

function foreignDebutVerdict(factor: number): Pick<Notice, 'title' | 'tone'> & { note: string } {
  if (factor >= 1.04)
    return {
      title: '日本野球に順応',
      tone: 'good',
      note: 'スカウトの見立て以上に日本の野球が合っている。配球への対応も早く、本領発揮が近い。',
    };
  if (factor <= 0.94)
    return {
      title: '日本野球への対応に苦戦',
      tone: 'warn',
      note: '変化球攻めとストライクゾーンへの対応に苦しみ、本来の力を出し切れていない。',
    };
  return {
    title: 'まずまずの適応ぶり',
    tone: 'info',
    note: '日本の野球にも大きな戸惑いはなく、ほぼ見立てどおりの働きを見せている。',
  };
}

/**
 * A first-year foreign player of the user's club, once enough of the season is in (80 plate
 * appearances, or 25 innings): how Japan suits them, which the scouts could only guess at
 * when they were signed, shows itself. Announced once, as the line is crossed.
 */
export function createForeignDebutNotices(
  team: Team,
  before: AccumulatedStats,
  after: AccumulatedStats,
  year: number,
  date: string,
): Notice[] {
  const notices: Notice[] = [];
  for (const player of [...team.fielders, ...team.pitchers]) {
    const profile = player.foreignProfile;
    if (!profile || profile.npbSeasons > 0) continue;
    const was = before[player.id];
    const now = after[player.id];
    if (!now) continue;
    let line: string | null = null;
    if (now.type === 'bat') {
      const pa = was?.type === 'bat' ? was.pa : 0;
      if (pa >= FOREIGN_DEBUT_PLATE_APPEARANCES || now.pa < FOREIGN_DEBUT_PLATE_APPEARANCES)
        continue;
      const average = now.ab > 0 ? (now.h / now.ab).toFixed(3).replace(/^0/, '') : '.---';
      line = `${now.pa}打席で打率${average}・${now.hr}本塁打`;
    } else {
      const outs = was?.type === 'pit' ? was.ip3 : 0;
      if (outs >= FOREIGN_DEBUT_OUTS || now.ip3 < FOREIGN_DEBUT_OUTS) continue;
      const era = ((now.er * 27) / now.ip3).toFixed(2);
      line = `${Math.floor(now.ip3 / 3)}回${now.ip3 % 3 ? `${now.ip3 % 3}/3` : ''}を投げて防御率${era}`;
    }
    const verdict = foreignDebutVerdict(profile.adaptationFactor);
    notices.push({
      id: `foreignDebut:${year}:${player.id}`,
      kind: 'system',
      title: `来日1年目の${player.name}、${verdict.title}`,
      body: `${profile.origin}出身。${line}。${verdict.note}（適応 ${profile.adaptationFactor.toFixed(2)}）`,
      tone: verdict.tone,
      date,
      playerId: player.id,
      teamKey: team.key,
    });
  }
  return notices;
}

function freeAgencyNotice(
  event: TransactionNarrativeEvent,
  playerTeam: TeamKey,
): Pick<Notice, 'title' | 'tone'> | null {
  const from = event.fromTeamKey ? TINFO[event.fromTeamKey].press : null;
  const to = event.toTeamKey ? TINFO[event.toTeamKey].press : null;
  if (event.transactionKind === 'faSigning') {
    if (event.fromTeamKey === playerTeam && event.toTeamKey === playerTeam)
      return { title: `${event.playerName}がFA宣言残留`, tone: 'good' };
    if (event.fromTeamKey === playerTeam)
      return { title: `${event.playerName}がFAで${to}へ移籍`, tone: 'warn' };
    if (event.toTeamKey === playerTeam)
      return {
        title: event.returnFromMlb
          ? `${event.playerName}がMLBから復帰`
          : from
            ? `FAで${from}の${event.playerName}を獲得`
            : `${event.playerName}と契約`,
        tone: 'good',
      };
    return null;
  }
  if (event.transactionKind === 'compensation') {
    if (event.toTeamKey === playerTeam)
      return { title: `人的補償で${from}の${event.playerName}を獲得`, tone: 'good' };
    if (event.fromTeamKey === playerTeam)
      return { title: `${event.playerName}が人的補償で${to}へ移籍`, tone: 'warn' };
    return null;
  }
  // Japanese players' MLB moves carry terms; foreign players' have their own notices.
  if (
    event.transactionKind === 'release' &&
    event.exitReason === 'mlbTransfer' &&
    event.terms &&
    event.fromTeamKey === playerTeam
  )
    return { title: `${event.playerName}がMLBへ移籍`, tone: 'info' };
  return null;
}

/** FA moves, compensation and MLB departures that involve the user's club. */
export function createFreeAgencyNotices(
  events: readonly NarrativeEvent[],
  playerTeam: TeamKey,
  year: number,
): Notice[] {
  return events.flatMap((event) => {
    if (event.type !== 'transaction') return [];
    const notice = freeAgencyNotice(event, playerTeam);
    if (!notice) return [];
    return [
      {
        id: `fa:${event.id}`,
        kind: 'system' as const,
        ...notice,
        body: event.terms ?? '',
        date: `${year}年オフ`,
        playerId: event.playerId,
        teamKey: playerTeam,
      },
    ];
  });
}

const SUBSTITUTION_REASON: Record<LineupSubstitution['reason'], string> = {
  injury: '故障',
  farm: '二軍',
  departed: '退団',
  rest: '休養',
};

/** The saved lineup had to change: who went out, why, and who took the place. */
export function createLineupRepairNotice(
  substitutions: readonly LineupSubstitution[],
  playerTeam: TeamKey,
  date: string,
): Notice | null {
  if (!substitutions.length) return null;
  return {
    id: `lineup-repair:${date}:${substitutions.map((entry) => entry.outId).join('-')}`,
    kind: 'system',
    title: 'オーダーを自動で入れ替え',
    body: substitutions
      .map(
        (entry) =>
          `${entry.slot} ${entry.outName}（${SUBSTITUTION_REASON[entry.reason]}）→ ${entry.inName}`,
      )
      .join('、'),
    tone: 'warn',
    date,
    teamKey: playerTeam,
  };
}

/** Starters back from injury who took their own slot back from the stand-in. */
export function createLineupRestoreNotice(
  restorations: readonly LineupRestoration[],
  playerTeam: TeamKey,
  date: string,
): Notice | null {
  if (!restorations.length) return null;
  return {
    id: `lineup-restore:${date}:${restorations.map((entry) => entry.playerId).join('-')}`,
    kind: 'system',
    title: '故障から復帰した選手をオーダーに戻しました',
    body: restorations
      .map(
        (entry) =>
          `${entry.name}が${entry.order}番・${entry.slot === 'DH' ? '指名打者' : entry.slot}に復帰（${entry.standInName}は控えへ）`,
      )
      .join('、'),
    tone: 'good',
    date,
    teamKey: playerTeam,
  };
}

/** '2026-05-07' as 5/7. */
const monthDay = (date: string): string =>
  `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

const INJURY_LABEL: Record<InjuryNarrativeEvent['severity'], string> = {
  light: '軽傷',
  mid: '故障',
  heavy: '重傷',
};

const INJURY_PREFIX = 'injury:';

/** An injury notice (kind 'system', so old saves and the settings filter need no new kind). */
export const isInjuryNotice = (notice: Notice): boolean => notice.id.startsWith(INJURY_PREFIX);

/**
 * The user's players hurt during an advance who are still out when it ends. A month skip
 * does not report a three-day knock that has already healed.
 */
export function createInjuryNotices(events: readonly NarrativeEvent[], team: Team): Notice[] {
  const injured = new Map(
    [...team.pitchers, ...team.fielders]
      .filter((player) => (player.injuryDays ?? 0) > 0)
      .map((player) => [player.id, player]),
  );
  const latest = new Map<string, InjuryNarrativeEvent>();
  for (const event of events)
    if (event.type === 'injury' && event.teamKey === team.key && injured.has(event.playerId))
      latest.set(event.playerId, event);
  return [...latest.values()].map((event) => ({
    id: noticeId(['injury', event.id]),
    kind: 'system',
    title: `${INJURY_LABEL[event.severity]}で離脱：${event.playerName}`,
    body: `${monthDay(event.date)}に負傷。復帰まであと${injured.get(event.playerId)?.injuryDays ?? event.days}試合の見込みです。${event.seasonLine ? `今季は${event.seasonLine}。` : ''}`,
    tone: 'warn',
    date: event.date,
    playerId: event.playerId,
    teamKey: team.key,
  }));
}

/** #36: Welcome-back notice when a key player (OVR >= 68 or favorite) recovers from a multi-day injury. */
export function createInjuryReturnNotices(
  beforeTeam: Team,
  afterTeam: Team,
  date: string,
  favorites: readonly string[] = [],
): Notice[] {
  const beforeInjured = new Map(
    [...beforeTeam.pitchers, ...beforeTeam.fielders]
      .filter((p) => (p.injuryDays ?? 0) >= 5)
      .map((p) => [p.id, p]),
  );
  if (!beforeInjured.size) return [];
  return [...afterTeam.pitchers, ...afterTeam.fielders]
    .filter((p) => {
      if ((p.injuryDays ?? 0) > 0 || !beforeInjured.has(p.id)) return false;
      const ovr = displayOVR(p, p.isP ? undefined : p.pos);
      return ovr >= 68 || favorites.includes(p.id);
    })
    .map((p) => ({
      id: noticeId(['injury-return', date, p.id]),
      kind: 'system' as const,
      title: `戦線復帰！ ${p.name}`,
      body: describeInjuryReturnWelcome(p, monthDay(date)),
      tone: 'good' as const,
      date,
      playerId: p.id,
      teamKey: afterTeam.key,
    }));
}

/** Notable plays a digest can lead with, best first; routine ones (a solo home run, a
 * triple) never headline a week. */
const DIGEST_HIGHLIGHTS: readonly NotableEventType[] = [
  'perfectGame',
  'noHitter',
  'combinedNoHitter',
  'cycle',
  'walkoffHr',
  'walkoff',
  'grandSlam',
  'shutout',
  'multiHr',
  'tenK',
  'bigGame',
  'completeGame',
];

/** The id prefix of a skip's digest of game results. */
const GAME_DIGEST_PREFIX = 'games:';

export const isGameDigestNotice = (notice: Notice): boolean =>
  notice.id.startsWith(GAME_DIGEST_PREFIX);

/**
 * 8c: a notice about another club (its player's record, its award, its title): league news,
 * listed apart from the club's own. A notice without a club (the pennant race, the system's)
 * is the club's own.
 */
export const isLeagueNotice = (notice: Notice, playerTeam: TeamKey): boolean =>
  notice.teamKey !== undefined && notice.teamKey !== playerTeam;

/** Where the club stands after an advance: games behind the leader, or the lead. */
function raceStandingText(
  standings: Record<TeamKey, StandingRecord>,
  playerTeam: TeamKey,
): string | null {
  const league = CENTRAL.includes(playerTeam) ? CENTRAL : PACIFIC;
  const record = standings[playerTeam];
  if (!record?.rank) return null;
  const byRank = (rank: number) => league.find((key) => standings[key]?.rank === rank);
  if (record.rank === 1) {
    const second = league
      .filter((key) => key !== playerTeam)
      .sort((first, other) => (standings[first]?.rank ?? 9) - (standings[other]?.rank ?? 9))[0];
    const gap = second ? standings[second]?.gb : undefined;
    return second && gap && gap !== '-' ? `首位、2位${TINFO[second].press}と${gap}差` : '首位タイ';
  }
  const leader = byRank(1);
  return leader && record.gb && record.gb !== '-'
    ? `首位${TINFO[leader].press}と${record.gb}差`
    : null;
}

/**
 * The user's games of a skip folded into one notice: the span, the record and where the
 * club stands, and the best of what happened (a no-hitter, a walk-off, a shutout...).
 * Null for a single day, whose games keep their own result notices.
 */
export function createGameDigestNotice(
  boxes: readonly GameBoxScore[],
  playerTeam: TeamKey,
  standings: Record<TeamKey, StandingRecord>,
  seasonOver = false,
): Notice | null {
  const own = boxes
    .filter((box) => box.homeKey === playerTeam || box.awayKey === playerTeam)
    .sort(
      (first, second) =>
        first.date.localeCompare(second.date) || first.gameId.localeCompare(second.gameId),
    );
  // A doubleheader played by 次の試合 keeps one notice per game.
  if (own.length < 2 || own[0]!.date === own[own.length - 1]!.date) return null;
  const tally = { w: 0, l: 0, d: 0 };
  for (const box of own) {
    const isHome = box.homeKey === playerTeam;
    const scored = isHome ? box.homeScore : box.awayScore;
    const allowed = isHome ? box.awayScore : box.homeScore;
    if (scored === allowed) tally.d += 1;
    else if (scored > allowed) tally.w += 1;
    else tally.l += 1;
  }
  const picks: Array<{ box: GameBoxScore; description: string; rank: number }> = own
    .flatMap((box) =>
      (box.notableEvents ?? [])
        .filter((event) => event.teamKey === playerTeam)
        .map((event) => ({
          box,
          description: event.description,
          rank: DIGEST_HIGHLIGHTS.indexOf(event.type),
        })),
    )
    .filter((pick) => pick.rank >= 0)
    .sort(
      (first, second) => first.rank - second.rank || second.box.date.localeCompare(first.box.date),
    );
  const highlights: typeof picks = [];
  for (const pick of picks) {
    if (highlights.some((chosen) => chosen.box.gameId === pick.box.gameId)) continue;
    highlights.push(pick);
    if (highlights.length === 2) break;
  }
  const first = own[0]!;
  const last = own[own.length - 1]!;
  const rank = standings[playerTeam]?.rank;
  const record = `${tally.w}勝${tally.l}敗${tally.d ? `${tally.d}分` : ''}`;
  const standing = raceStandingText(standings, playerTeam);
  return {
    id: noticeId([GAME_DIGEST_PREFIX.slice(0, -1), first.gameId, last.gameId]),
    kind: 'game',
    title: `${monthDay(first.date)}〜${monthDay(last.date)} ${record}${rank ? `（${seasonOver ? '最終' : '現在'}${rank}位）` : ''}`,
    body: [
      `${own.length}試合を消化${standing ? `し、${standing}` : ''}。`,
      highlights.length
        ? `注目：${highlights.map((pick) => `${pick.description}（${monthDay(pick.box.date)}）`).join('／')}`
        : '',
    ].join(''),
    tone: tally.w > tally.l ? 'good' : tally.w < tally.l ? 'warn' : 'info',
    date: last.date,
    teamKey: playerTeam,
    ...(highlights[0] ? { gameId: highlights[0].box.gameId } : {}),
  };
}

/**
 * Everything one advance announces, in the order the dashboard lists it: the pennant
 * race, a forced lineup change, the user's awakenings and injuries, the user's (and 推し
 * 選手') feats, records and record paces, 交流戦, and last the game results — one digest
 * for a skip, so they never push the rarer news out of sight. Other clubs' records stay
 * in the news.
 */
export function orderAdvanceNotices(parts: {
  playerTeam: TeamKey;
  favorites: readonly string[];
  /** 8a: why a skip stopped short; it leads, as the reason the skip ended there. */
  stop?: Notice | null;
  race: readonly Notice[];
  lineupRepair: Notice | null;
  /** Starters back from injury put back in their slots. */
  lineupRestore?: Notice | null;
  development: readonly Notice[];
  injuries: readonly Notice[];
  achievements: readonly Notice[];
  interleague: Notice | null;
  /** The All-Star game, in the advance that played it. */
  allStar?: readonly Notice[];
  games: readonly Notice[];
  digest: Notice | null;
}): Notice[] {
  const followed = (notice: Notice) =>
    notice.teamKey === parts.playerTeam ||
    (notice.playerId !== undefined && parts.favorites.includes(notice.playerId));
  // Within a kind, the newest first, as across advances: a month's skip found its feats
  // oldest first. A notice without a date is about now (the sort is stable).
  const newestFirst = (notices: readonly Notice[]) =>
    [...notices].sort((first, second) =>
      (second.date ?? '9999').localeCompare(first.date ?? '9999'),
    );
  return [
    ...(parts.stop ? [parts.stop] : []),
    ...parts.race,
    ...(parts.lineupRepair ? [parts.lineupRepair] : []),
    ...(parts.lineupRestore ? [parts.lineupRestore] : []),
    ...newestFirst(parts.development),
    ...newestFirst(parts.injuries),
    ...newestFirst(parts.achievements.filter(followed)),
    ...(parts.interleague ? [parts.interleague] : []),
    ...(parts.allStar ?? []),
    ...(parts.digest ? [parts.digest] : [...parts.games].reverse()),
  ];
}

/**
 * Milestones of the user's pennant race, each announced once when it first happens:
 * the magic number lighting, a clinched Climax Series place or pennant, and the day the
 * pennant or a Climax Series place slips out of reach.
 */
export function createRaceNotices(
  before: RaceStatus | undefined,
  after: RaceStatus | undefined,
  playerTeam: TeamKey,
  year: number,
  date: string,
  /** 8a: the schedule as it now stands: each notice is dated to the day it came true. */
  schedule?: ScheduleGame[],
): Notice[] {
  if (!after) return [];
  const team = TINFO[playerTeam].press;
  const REACHED: Record<string, (status: RaceStatus) => boolean> = {
    pennant: (status) => status.clinchedPennant,
    climax: (status) => status.clinchedClimax,
    magic: (status) => magicLit(status),
    'out-pennant': (status) => status.eliminatedPennant,
    'out-climax': (status) => status.eliminatedClimax,
  };
  const dayOf = (key: string): string => {
    const reached = REACHED[key];
    return (schedule && reached && raceReachedDate(schedule, playerTeam, reached)) || date;
  };
  const notice = (key: string, title: string, body: string, tone: Notice['tone']): Notice => ({
    id: noticeId(['race', year, playerTeam, key]),
    title,
    body,
    tone,
    date: dayOf(key),
    kind: 'race',
    teamKey: playerTeam,
  });
  const notices: Notice[] = [];
  if (after.clinchedPennant && !before?.clinchedPennant)
    notices.push(
      notice(
        'pennant',
        `${team} リーグ優勝！`,
        `${year}年のリーグ優勝が決まりました。日本シリーズ進出をかけたクライマックスシリーズへ。`,
        'good',
      ),
    );
  else if (after.clinchedClimax && !before?.clinchedClimax)
    notices.push(
      notice(
        'climax',
        `${team} CS進出決定`,
        `3位以内が確定し、クライマックスシリーズ進出が決まりました。`,
        'good',
      ),
    );
  if (magicLit(after) && !magicLit(before) && !after.clinchedPennant)
    notices.push(
      notice(
        'magic',
        `マジック${after.magic} 点灯`,
        `残り${after.remaining}試合。あと${after.magic}勝で自力でのリーグ優勝が決まります。`,
        'good',
      ),
    );
  if (after.eliminatedPennant && !before?.eliminatedPennant)
    notices.push(
      notice(
        'out-pennant',
        `${team} 優勝の可能性が消滅`,
        `残り試合をすべて勝っても首位に届かなくなりました。`,
        'warn',
      ),
    );
  if (after.eliminatedClimax && !before?.eliminatedClimax)
    notices.push(
      notice(
        'out-climax',
        `${team} CS進出の可能性が消滅`,
        `3位以内に入る可能性がなくなりました。来季へ向けた戦いが始まります。`,
        'warn',
      ),
    );
  return notices;
}

/** The user's players whose following grew the most over the season, and new stars. */
export function createPopularityNotices(
  changes: PopularityChange[],
  playerTeam: TeamKey,
  year: number,
): Notice[] {
  const own = changes.filter((change) => change.teamKey === playerTeam);
  const stars = own.filter((change) => change.before < 85 && change.after >= 85);
  const risers = own
    .filter((change) => change.after - change.before >= 8 && !stars.includes(change))
    .sort((first, second) => second.after - second.before - (first.after - first.before))
    .slice(0, 3);
  return [
    ...stars.map((change): Notice => ({
      id: noticeId(['popularity', year, 'star', change.playerId]),
      title: `${change.playerName}、球界のスターに`,
      body: `${year}年の活躍で人気が${change.before}→${change.after}に。観客動員と球団収入を押し上げます。`,
      tone: 'good',
      date: `${year}年オフ`,
      kind: 'achievement',
      playerId: change.playerId,
      teamKey: playerTeam,
    })),
    ...risers.map((change): Notice => ({
      id: noticeId(['popularity', year, 'rise', change.playerId]),
      title: `${change.playerName}の人気が急上昇`,
      body: `${year}年の活躍で人気が${change.before}→${change.after}（+${change.after - change.before}）。`,
      tone: 'good',
      date: `${year}年オフ`,
      kind: 'achievement',
      playerId: change.playerId,
      teamKey: playerTeam,
    })),
  ];
}
