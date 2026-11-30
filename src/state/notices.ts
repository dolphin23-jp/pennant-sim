import { TINFO } from '../data';
import {
  ACHIEVEMENT_KIND_LABEL,
  calcOVR,
  featOrdinalText,
  isCombinedPerfectGame,
  magicLit,
} from '../engine';
import type {
  ForeignLifecycleEvent,
  LineupSubstitution,
  PopularityChange,
  RaceStatus,
} from '../engine';
import type {
  AchievementEvent,
  GameBoxScore,
  InSeasonAwakeningEvent,
  Player,
  PlayerParams,
  PostGameEvents,
  Team,
  TeamKey,
} from '../engine';
import type { NarrativeEvent, TransactionNarrativeEvent } from '../narrative/types';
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

export function mergeNotices(current: Notice[], incoming: Notice[], limit = 80): Notice[] {
  if (!incoming.length) return current;
  const seen = new Set<string>();
  return [...incoming, ...current]
    .filter((notice) => {
      if (seen.has(notice.id)) return false;
      seen.add(notice.id);
      return true;
    })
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
      const before = calcOVR(original, original.pos);
      const after = calcOVR(player, player.pos);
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
  const team = TINFO[event.teamKey].ab;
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
    const opponent = TINFO[feat.opponentKey].ab;
    const how =
      feat.type === 'combinedNoHitter'
        ? `${(feat.pitcherNames ?? [event.playerName]).join('→')}の継投で${opponent}打線を${isCombinedPerfectGame(event) ? '一人の走者も出さずに' : '無安打無得点に'}抑えました。`
        : feat.type === 'cycle'
          ? `${opponent}戦で単打・二塁打・三塁打・本塁打を放ちました。`
          : `${opponent}打線を${feat.type === 'perfectGame' ? '一人の走者も出さずに' : '無安打無得点に'}抑えました。`;
    return `${how}${featOrdinalText(feat)}。`;
  }
  if (!event.previousHolderName || event.previousValue == null) {
    return `現在チームが把握している中で最多の${event.metricLabel}です。`;
  }
  return `これまでの最多は${event.previousHolderName}の${event.previousValue}。これを更新しました。`;
}

export function createAchievementNotices(events: AchievementEvent[]): Notice[] {
  return events.map((event) => ({
    id: noticeId(['achievement', event.id]),
    kind: 'achievement',
    title: achievementTitle(event),
    body: achievementBody(event),
    tone: 'good',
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
    title: `${TINFO[opponentKey].ab}戦 ${outcome}（${teamScore}-${opponentScore}）`,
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
      body: `${event.origin}出身・NPB ${event.npbSeasons}季・適応 ${event.adaptationAfter.toFixed(2)}・OVR ${event.ovr}`,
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

function freeAgencyNotice(
  event: TransactionNarrativeEvent,
  playerTeam: TeamKey,
): Pick<Notice, 'title' | 'tone'> | null {
  const from = event.fromTeamKey ? TINFO[event.fromTeamKey].ab : null;
  const to = event.toTeamKey ? TINFO[event.toTeamKey].ab : null;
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
): Notice[] {
  if (!after) return [];
  const team = TINFO[playerTeam].ab;
  const notice = (key: string, title: string, body: string, tone: Notice['tone']): Notice => ({
    id: noticeId(['race', year, playerTeam, key]),
    title,
    body,
    tone,
    date,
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
