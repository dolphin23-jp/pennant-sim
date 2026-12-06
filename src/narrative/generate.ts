import { narrativeEventArticleId } from './ledger';
import type { NarrativeEventLedger } from './types';
import { TINFO } from '../data';
import type {
  AchievementEvent,
  GameBoxScore,
  SeasonTitleRecord,
  TeamKey,
  YearlyPlayerRecords,
} from '../engine';
import {
  ACHIEVEMENT_KIND_LABEL,
  featPreviousText,
  featOrdinalText,
  isCombinedPerfectGame,
} from '../engine/achievements';
import { formatManYen } from '../engine/contracts';
import type { ChampionRecord } from '../state/storage';
import {
  NARRATIVE_GENERATOR_VERSION,
  type CareerNarrativeEvent,
  type DevelopmentNarrativeEvent,
  type DraftNarrativeEvent,
  type FutureNarrativeEvent,
  type InjuryNarrativeEvent,
  type NarrativeArticle,
  type NarrativeArticleKind,
  type NarrativeFactKind,
  type NarrativeFactRef,
  type NarrativeFeedFilter,
  type NarrativeSegment,
  type PennantClinchNarrativeEvent,
  type SeasonReviewNarrativeEvent,
  type TransactionNarrativeEvent,
} from './types';

export interface NarrativeSource {
  gameBoxScores: Record<string, GameBoxScore>;
  achievementHistory: AchievementEvent[];
  championHistory: ChampionRecord[];
  awardHistory: SeasonTitleRecord[];
  narrativeEvents?: NarrativeEventLedger;
  /** Archived end-of-season player snapshots used only for grounded career context. */
  yearlyStats?: YearlyPlayerRecords;
}

export interface NarrativeFeedResult {
  articles: NarrativeArticle[];
  total: number;
}

interface ArticleCandidate {
  id: string;
  kind: NarrativeArticleKind;
  year: number;
  asOfDate: string;
  teamKeys: TeamKey[];
  playerIds: string[];
  create(): NarrativeArticle;
}

const ref = (kind: NarrativeFactKind, key: string): NarrativeFactRef => ({ kind, key });

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function uniqueRefs(refs: NarrativeFactRef[]): NarrativeFactRef[] {
  const seen = new Set<string>();
  return refs.filter((candidate) => {
    const key = `${candidate.kind}:${candidate.key}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizeAsOfDate(date: string, year: number): string {
  return /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : `${year}-12-31`;
}

function factual(text: string, factRefs: NarrativeFactRef[]): NarrativeSegment {
  return { class: 'FACTUAL', text, factRefs: uniqueRefs(factRefs) };
}

function makeArticle(
  input: Omit<NarrativeArticle, 'generatorVersion' | 'factRefs'>,
): NarrativeArticle {
  return {
    ...input,
    generatorVersion: NARRATIVE_GENERATOR_VERSION,
    factRefs: uniqueRefs(input.segments.flatMap((segment) => segment.factRefs)),
  };
}

function scoreText(box: GameBoxScore): string {
  return `${box.awayScore}-${box.homeScore}`;
}

function gameHeadline(box: GameBoxScore): string {
  if (box.headline) return box.headline;
  const home = TINFO[box.homeKey];
  const away = TINFO[box.awayKey];
  if (box.tie) return `${away.press}と${home.press}、${scoreText(box)}で引き分け`;
  const homeWon = box.homeScore > box.awayScore;
  const winner = homeWon ? home : away;
  const loser = homeWon ? away : home;
  if (box.walkoff && homeWon) return `${winner.press}、${loser.press}にサヨナラ勝ち`;
  if (box.shutoutTeam) return `${winner.press}、${loser.press}を零封`;
  return `${winner.press}が${loser.press}を${Math.max(box.homeScore, box.awayScore)}-${Math.min(
    box.homeScore,
    box.awayScore,
  )}で下す`;
}

/** Exposes the exact factual ledger classes that a game recap may cite. */
export function gameFactRefs(box: GameBoxScore): NarrativeFactRef[] {
  const refs = [ref('GAME_RESULT', box.gameId)];
  if (box.innings.length) refs.push(ref('SCORE_TIMELINE', box.gameId));
  if (box.walkoff) refs.push(ref('WALK_OFF', box.gameId));
  if (box.notableEvents.some((event) => event.type === 'comeback')) {
    refs.push(ref('COMEBACK', box.gameId));
  }
  if (box.notableEvents.some((event) => event.playerId)) {
    refs.push(ref('PLAYER_GAME_LINE', box.gameId));
  }
  if (box.decisions.winnerId || box.decisions.loserId || box.decisions.saveId) {
    refs.push(ref('PITCHING_DECISION', box.gameId));
  }
  return refs;
}

/** Text saved before the decision labels were fixed read 「勝 勝：… / 敗 敗：… / S S：…」. */
export function withoutDoubledDecisionLabels(text: string): string {
  return text.replace(/(^| \/ )(勝|敗|S) (?=\2：)/g, '$1');
}

export function articleFromGameBoxScore(box: GameBoxScore): NarrativeArticle {
  const home = TINFO[box.homeKey];
  const away = TINFO[box.awayKey];
  const resultRef = ref('GAME_RESULT', box.gameId);
  const segments: NarrativeSegment[] = [];

  if (box.tie) {
    segments.push(
      factual(`${away.n}と${home.n}は${box.awayScore}-${box.homeScore}で引き分けた。`, [resultRef]),
    );
  } else {
    const homeWon = box.homeScore > box.awayScore;
    const winner = homeWon ? home : away;
    const loser = homeWon ? away : home;
    const winningScore = homeWon ? box.homeScore : box.awayScore;
    const losingScore = homeWon ? box.awayScore : box.homeScore;
    segments.push(
      factual(`${winner.n}が${loser.n}に${winningScore}-${losingScore}で勝利した。`, [resultRef]),
    );
  }

  segments.push(
    factual(
      `安打は${away.press}${box.awayHits}、${home.press}${box.homeHits}。失策は${away.press}${box.awayErrors}、${home.press}${box.homeErrors}だった。`,
      [resultRef],
    ),
  );

  // The box score's decision texts already carry their label (「勝：…」).
  const decisions = [
    box.decisions.winnerText,
    box.decisions.loserText,
    box.decisions.saveText,
  ].filter((entry): entry is string => Boolean(entry));
  if (decisions.length) {
    segments.push(factual(decisions.join(' / '), [ref('PITCHING_DECISION', box.gameId)]));
  }

  const notable = box.notableEvents.slice(0, 4);
  if (notable.length) {
    segments.push(
      factual(
        notable.map((event) => event.description).join('。') + '。',
        notable.flatMap((event) => {
          if (event.type === 'walkoff' || event.type === 'walkoffHr')
            return [ref('WALK_OFF', box.gameId)];
          if (event.type === 'comeback') return [ref('COMEBACK', box.gameId)];
          return [ref('PLAYER_GAME_LINE', box.gameId)];
        }),
      ),
    );
  }

  return makeArticle({
    id: `game:${box.gameId}`,
    kind: 'gameRecap',
    year: box.seasonYear,
    publishedAt: box.date,
    asOfDate: normalizeAsOfDate(box.date, box.seasonYear),
    viewMode: 'archival',
    headline: gameHeadline(box),
    dek: `${away.press} ${box.awayScore} - ${box.homeScore} ${home.press}`,
    teamKeys: [box.awayKey, box.homeKey],
    playerIds: unique([
      ...box.batterLines.map((line) => line.playerId),
      ...box.pitcherLines.map((line) => line.playerId),
    ]),
    segments,
  });
}

/** 【快挙】 articles: what was done, against whom, and its place in history. */
function articleFromFeat(event: AchievementEvent): NarrativeArticle {
  const info = TINFO[event.teamKey];
  const eventRef = ref('ACHIEVEMENT', event.id);
  const feat = event.feat;
  const opponent = feat ? TINFO[feat.opponentKey].n : null;
  const combined = feat?.type === 'combinedNoHitter';
  const segments = [
    factual(
      combined
        ? `${info.n}は${(feat?.pitcherNames ?? [event.playerName]).join('、')}の継投で${opponent ?? '相手'}打線を${isCombinedPerfectGame(event) ? '一人の走者も出さずに' : '無安打無得点に'}抑え、${event.metricLabel}を達成した。`
        : `${info.n}の${event.playerName}が${opponent ? `${opponent}戦で` : ''}${event.metricLabel}を達成した。`,
      [eventRef],
    ),
  ];
  if (feat) {
    const since = featPreviousText(feat, event.year);
    const ordinal = featOrdinalText(feat);
    segments.push(
      factual(since ? `${ordinal}の快挙で、${since}となった。` : `${ordinal}の快挙となった。`, [
        eventRef,
      ]),
    );
  }
  return makeArticle({
    id: `achievement:${event.id}`,
    kind: 'achievement',
    year: event.year,
    publishedAt: event.date,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    viewMode: 'archival',
    headline: `【${ACHIEVEMENT_KIND_LABEL.feat}】${combined ? info.press : event.playerName}、${event.metricLabel}`,
    teamKeys: unique([event.teamKey, ...(feat ? [feat.opponentKey] : [])]),
    playerIds: [event.playerId],
    segments,
  });
}

export function articleFromAchievement(event: AchievementEvent): NarrativeArticle {
  if (event.kind === 'feat') return articleFromFeat(event);
  const info = TINFO[event.teamKey];
  const eventRef = ref('ACHIEVEMENT', event.id);
  // A career record's label is the bare metric (安打), as the notice's 通算安打 adds.
  const total = event.kind === 'careerRecord' ? '通算' : '';
  const segments = [
    factual(
      `${info.n}の${event.playerName}が${total}${event.metricLabel}${event.value}を記録した。`,
      [eventRef],
    ),
  ];
  if (event.previousHolderName && event.previousValue != null) {
    segments.push(
      factual(`従来の記録は${event.previousHolderName}の${event.previousValue}だった。`, [
        eventRef,
      ]),
    );
  }

  return makeArticle({
    id: `achievement:${event.id}`,
    kind: 'achievement',
    year: event.year,
    publishedAt: event.date,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    viewMode: 'archival',
    headline: `【${ACHIEVEMENT_KIND_LABEL[event.kind]}】${event.playerName}、${event.metricLabel}${event.value}`,
    teamKeys: [event.teamKey],
    playerIds: [event.playerId],
    segments,
  });
}

export function articleFromChampionship(record: ChampionRecord): NarrativeArticle {
  const champion = TINFO[record.champion];
  const championshipRef = ref('CHAMPIONSHIP', String(record.year));
  const segments: NarrativeSegment[] = [
    factual(`${champion.n}が${record.year}年の日本一に輝いた。`, [championshipRef]),
  ];
  if (record.runnerUp) {
    segments.push(
      factual(`日本シリーズの相手は${TINFO[record.runnerUp].n}だった。`, [championshipRef]),
    );
  }
  if (record.record) {
    segments.push(
      factual(
        `レギュラーシーズンは${record.record.w}勝${record.record.l}敗${record.record.d}分。`,
        [ref('SEASON_STANDING', `${record.year}:${record.champion}`)],
      ),
    );
  }
  if (record.teamStats) {
    segments.push(
      factual(
        `チーム成績は打率${record.teamStats.avg.toFixed(3).replace(/^0/, '')}、${record.teamStats.hr}本塁打、${record.teamStats.sb}盗塁、防御率${record.teamStats.era.toFixed(2)}、${record.teamStats.k}奪三振。`,
        [championshipRef],
      ),
    );
  }
  const keyPlayers = [...(record.keyBatters ?? []), ...(record.keyPitchers ?? [])];
  if (keyPlayers.length) {
    segments.push(factual(`主力には${keyPlayers.join('、')}が名を連ねた。`, [championshipRef]));
  }

  return makeArticle({
    id: `championship:${record.year}`,
    kind: 'championship',
    year: record.year,
    publishedAt: `${record.year}年 日本シリーズ終了`,
    asOfDate: `${record.year}-12-31`,
    viewMode: 'archival',
    headline: `${champion.n}、${record.year}年日本一`,
    teamKeys: unique([record.champion, ...(record.runnerUp ? [record.runnerUp] : [])]),
    playerIds: unique((record.lineup ?? []).map((entry) => entry.playerId)),
    segments,
  });
}

export function articleFromSeasonAwards(
  year: number,
  records: SeasonTitleRecord[],
): NarrativeArticle {
  const sorted = records
    .slice()
    .sort((first, second) =>
      `${first.league}:${first.titleLabel}:${first.playerName}`.localeCompare(
        `${second.league}:${second.titleLabel}:${second.playerName}`,
        'ja',
      ),
    );
  const refs = sorted.map((record) =>
    ref('SEASON_TITLE', `${record.year}:${record.league}:${record.titleId}:${record.playerId}`),
  );
  const leagueText = (
    league: SeasonTitleRecord['league'],
    label: string,
  ): NarrativeSegment | null => {
    const rows = sorted.filter((record) => record.league === league);
    if (!rows.length) return null;
    return factual(
      `${label}：${rows
        .map(
          (record) =>
            `${record.titleLabel} ${record.playerName}（${TINFO[record.teamKey].press}、${record.displayValue}）`,
        )
        .join(' / ')}`,
      rows.map((record) =>
        ref('SEASON_TITLE', `${record.year}:${record.league}:${record.titleId}:${record.playerId}`),
      ),
    );
  };
  const segments = [
    leagueText('central', 'セ・リーグ'),
    leagueText('pacific', 'パ・リーグ'),
  ].filter((segment): segment is NarrativeSegment => segment !== null);

  return makeArticle({
    id: `season-awards:${year}`,
    kind: 'seasonAwards',
    year,
    publishedAt: `${year}年 個人タイトル確定`,
    asOfDate: `${year}-12-31`,
    viewMode: 'archival',
    headline: `${year}年 個人タイトルが確定`,
    teamKeys: unique(sorted.map((record) => record.teamKey)),
    playerIds: unique(sorted.map((record) => record.playerId)),
    segments: segments.length ? segments : [factual('個人タイトルの記録が確定した。', refs)],
  });
}

function articleFromTransaction(event: TransactionNarrativeEvent): NarrativeArticle {
  const from = event.fromTeamKey ? TINFO[event.fromTeamKey].n : null;
  const to = event.toTeamKey ? TINFO[event.toTeamKey].n : null;
  let headline = `${event.playerName}の去就が決定`;
  let sentence =
    from && to
      ? `${event.playerName}が${from}から${to}へ移った。`
      : from
        ? `${event.playerName}が${from}を離れた。`
        : to
          ? `${event.playerName}が${to}に加わった。`
          : `${event.playerName}の去就が決まった。`;
  if (event.transactionKind === 'trade' && from && to) {
    headline = `${event.playerName}、${from}から${to}へトレード`;
    sentence = `${event.playerName}が${from}から${to}へトレードで移籍した。`;
  } else if (event.transactionKind === 'faSigning' && to && event.returnFromMlb) {
    headline = `${event.playerName}、MLBから${to}で日本球界復帰`;
    sentence = `MLBでプレーしていた${event.playerName}が${to}と契約し、日本球界に復帰した。`;
  } else if (event.transactionKind === 'faSigning' && to && event.fromTeamKey === event.toTeamKey) {
    headline = `${event.playerName}、FA宣言して${to}に残留`;
    sentence = `FA権を行使した${event.playerName}が${to}と再契約した。`;
  } else if (event.transactionKind === 'faSigning' && to && from) {
    headline = `${to}、FAで${from}の${event.playerName}を獲得`;
    sentence = `${from}からFA宣言した${event.playerName}が${to}へ移籍した。`;
  } else if (event.transactionKind === 'faSigning' && to) {
    headline = `${to}、FAで${event.playerName}を獲得`;
    sentence = `${event.playerName}がFAで${to}へ加入した。`;
  } else if (event.transactionKind === 'compensation' && from && to) {
    headline = `${event.playerName}、人的補償で${to}へ`;
    sentence = `${event.playerName}が人的補償として${from}から${to}へ移籍した。`;
  } else if (event.transactionKind === 'release' && from && event.exitReason === 'mlbTransfer') {
    headline = `${event.playerName}、${from}からMLBへ移籍`;
    sentence = `${event.playerName}が${from}を退団し、MLB球団へ移籍した。`;
  } else if (event.transactionKind === 'foreignSigning' && to) {
    headline = `${to}、${event.playerName}を新外国人として獲得`;
    sentence = `${event.playerName}が新外国人選手として${to}へ加入した。`;
  } else if (event.transactionKind === 'release' && from) {
    headline = `${from}、${event.playerName}の退団を発表`;
    sentence = `${event.playerName}が${from}を退団した。`;
  } else if (event.transactionKind === 'retirement') {
    headline = `${event.playerName}が現役引退`;
    sentence = event.ageAtExit
      ? `${event.playerName}が${event.ageAtExit}歳で現役を引退した。`
      : `${event.playerName}が現役を引退した。`;
  }
  const eventRef = ref('TRANSACTION', event.id);
  if (event.movements?.length) {
    headline = `${unique(event.movements.map((m) => TINFO[m.fromTeamKey].n)).join('と')}のトレードが成立`;
    sentence = event.movements
      .map(
        (m) => `${m.playerName}が${TINFO[m.fromTeamKey].n}から${TINFO[m.toTeamKey].n}へ移籍した。`,
      )
      .join('');
  }
  const segments = [factual(sentence, [eventRef])];
  if (event.cashAmountManYen)
    segments.push(
      factual(`金銭${formatManYen(event.cashAmountManYen)}を含むトレードとなった。`, [eventRef]),
    );
  if (event.exitReason === 'mlbTransfer' && !event.terms)
    segments.push(factual('MLBへの移籍に伴い退団した。', [eventRef]));
  if (event.terms) segments.push(factual(event.terms, [eventRef]));
  return makeArticle({
    id: narrativeEventArticleId(event),
    kind: 'transaction',
    year: event.year,
    publishedAt: event.date,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    viewMode: 'archival',
    headline,
    teamKeys: unique(
      [
        event.fromTeamKey,
        event.toTeamKey,
        ...(event.movements ?? []).flatMap((m) => [m.fromTeamKey, m.toTeamKey]),
      ].filter((key): key is TeamKey => Boolean(key)),
    ),
    playerIds: unique([event.playerId, ...(event.movements ?? []).map((m) => m.playerId)]),
    segments,
  });
}

function articleFromDraft(event: DraftNarrativeEvent): NarrativeArticle {
  const team = TINFO[event.teamKey];
  const pick = event.overallPick != null ? `（全体${event.overallPick}番目）` : '';
  const origin = event.origin ? `、${event.origin}` : '';
  const eventRef = ref('DRAFT_SELECTION', event.id);
  return makeArticle({
    id: narrativeEventArticleId(event),
    kind: 'draft',
    year: event.year,
    publishedAt: event.date,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    viewMode: 'archival',
    headline: `${team.n}、ドラフト${event.round}巡目で${event.playerName}を指名`,
    teamKeys: [event.teamKey],
    playerIds: [event.playerId],
    segments: [
      factual(
        `${team.n}はドラフト${event.round}巡目${pick}で${event.playerName}${origin}を指名した。`,
        [eventRef],
      ),
    ],
  });
}

function articleFromCareer(event: CareerNarrativeEvent): NarrativeArticle {
  const eventRef = ref('CAREER_EVENT', event.id);
  const label: Record<CareerNarrativeEvent['careerKind'], string> = {
    debut: 'デビュー',
    roleChange: '役割変更',
    returnFromInjury: '復帰',
    breakthrough: '転機',
    retirement: '引退',
  };
  return makeArticle({
    id: narrativeEventArticleId(event),
    kind: 'career',
    year: event.year,
    publishedAt: event.date,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    viewMode: 'archival',
    headline: `${event.playerName} ― ${label[event.careerKind]}`,
    teamKeys: [event.teamKey],
    playerIds: [event.playerId],
    segments: [
      factual(
        event.detail ?? `${event.playerName}の故障による離脱期間が終了し、出場可能になった。`,
        [eventRef],
      ),
    ],
  });
}

function articleFromSeasonReview(event: SeasonReviewNarrativeEvent): NarrativeArticle {
  const team = TINFO[event.teamKey];
  const standingRef = ref('SEASON_STANDING', event.id);
  const segments: NarrativeSegment[] = [
    factual(
      `${team.n}は${event.year}年を${event.rank}位、${event.wins}勝${event.losses}敗${event.draws}分で終えた。`,
      [standingRef],
    ),
  ];
  if (event.rank === 1 && event.clinchedOn) {
    segments.push(factual(`${event.clinchedOn}にリーグ優勝を決めた。`, [standingRef]));
  } else if (event.gamesBehind !== undefined && event.rank > 1) {
    segments.push(factual(`首位とは${event.gamesBehind}ゲーム差だった。`, [standingRef]));
  }
  if (event.champion) {
    segments.push(factual('日本シリーズを制し、日本一となった。', [standingRef]));
  }
  if (event.titleHolders?.length) {
    segments.push(
      factual(
        `個人タイトル：${event.titleHolders
          .map((entry) => `${entry.titleLabel} ${entry.playerName}`)
          .join('、')}。`,
        [standingRef],
      ),
    );
  }
  if (event.averageAttendance) {
    segments.push(
      factual(`主催試合の観客動員は1試合平均${event.averageAttendance}人。`, [standingRef]),
    );
  }
  if (event.ownerReview) {
    segments.push(
      factual(
        `オーナーが掲げた目標「${event.ownerReview.targetLabel}」に対する評価は${event.ownerReview.grade}（${event.ownerReview.gradeLabel}）。`,
        [standingRef],
      ),
    );
  }
  return makeArticle({
    id: narrativeEventArticleId(event),
    kind: 'seasonReview',
    year: event.year,
    publishedAt: event.date,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    viewMode: 'archival',
    headline: `${team.n} ${event.year}年シーズン総括`,
    teamKeys: [event.teamKey],
    playerIds: unique(event.titleHolders?.map((entry) => entry.playerId) ?? []),
    segments,
  });
}

function articleFromPennantClinch(event: PennantClinchNarrativeEvent): NarrativeArticle {
  const team = TINFO[event.teamKey];
  const league = team.lg === 'central' ? 'セ・リーグ' : 'パ・リーグ';
  const clinchRef = ref('SEASON_STANDING', event.id);
  const day = `${Number(event.date.slice(5, 7))}月${Number(event.date.slice(8, 10))}日`;
  const segments: NarrativeSegment[] = [
    factual(`${team.n}が${day}、${event.year}年の${league}優勝を決めた。`, [clinchRef]),
  ];
  if (event.clinchingGame) {
    const { opponentKey, runsFor, runsAgainst } = event.clinchingGame;
    const outcome = runsFor > runsAgainst ? '勝利' : runsFor < runsAgainst ? '敗戦' : '引き分け';
    segments.push(
      factual(`この日は${TINFO[opponentKey].press}戦で${runsFor}対${runsAgainst}の${outcome}。`, [
        clinchRef,
      ]),
    );
  } else {
    segments.push(factual('この日は試合がなく、2位球団の結果で優勝が決まった。', [clinchRef]));
  }
  segments.push(
    factual(
      `優勝決定時点で${event.wins}勝${event.losses}敗${event.draws}分、2位に${event.gamesAhead}ゲーム差${event.remaining ? `をつけ、残り${event.remaining}試合。` : 'で全日程を終えた。'}`,
      [clinchRef],
    ),
  );
  return makeArticle({
    id: narrativeEventArticleId(event),
    kind: 'pennantClinch',
    year: event.year,
    publishedAt: event.date,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    viewMode: 'archival',
    headline: `${team.press}、${event.year}年${league}優勝`,
    dek: event.remaining
      ? `${day}、残り${event.remaining}試合で決める`
      : `${day}、全日程を終えて決まる`,
    teamKeys: [event.teamKey],
    playerIds: [],
    segments,
  });
}

function articleFromInjury(event: InjuryNarrativeEvent): NarrativeArticle {
  const severityLabel = { light: '軽傷', mid: '中程度', heavy: '重傷' }[event.severity];
  const eventRef = ref('INJURY', event.id);
  return makeArticle({
    id: narrativeEventArticleId(event),
    kind: 'injury',
    year: event.year,
    publishedAt: event.date,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    viewMode: 'archival',
    headline: `${event.playerName}が離脱、${severityLabel}`,
    teamKeys: [event.teamKey],
    playerIds: [event.playerId],
    segments: [
      factual(`${event.playerName}は${severityLabel}で、離脱見込みは${event.days}試合。`, [
        eventRef,
      ]),
      ...(event.seasonLine
        ? [factual(`離脱前までの今季成績は${event.seasonLine}。`, [eventRef])]
        : []),
    ],
  });
}

const ABILITY_LABEL: Partial<Record<string, string>> = {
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

/** Which abilities rose and fell, by name: the rating scale is the game's own and not a
 * newspaper fact, so no numbers. */
function growthSentence(name: string, changes: Array<{ param: string; diff: number }>): string {
  const named = (list: Array<{ param: string }>) =>
    list
      .slice(0, 3)
      .map((change) => ABILITY_LABEL[change.param] ?? change.param)
      .join('・');
  const up = changes.filter((change) => change.diff > 0).sort((a, b) => b.diff - a.diff);
  const down = changes.filter((change) => change.diff < 0).sort((a, b) => a.diff - b.diff);
  if (up.length && down.length) return `${name}は${named(up)}が伸び、${named(down)}が落ちた。`;
  if (up.length) return `${name}は${named(up)}が伸びた。`;
  if (down.length) return `${name}は${named(down)}が落ちた。`;
  return `${name}の能力は大きく変わらなかった。`;
}

function articleFromDevelopment(event: DevelopmentNarrativeEvent): NarrativeArticle {
  const eventRef = ref('DEVELOPMENT', event.id);
  return makeArticle({
    id: narrativeEventArticleId(event),
    kind: 'development',
    year: event.year,
    publishedAt: event.date,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    viewMode: 'archival',
    headline:
      event.developmentKind === 'awakening'
        ? `${event.playerName}が${event.isBreakthrough ? '大覚醒' : '覚醒'}`
        : event.developmentKind === 'growth'
          ? event.newSpecial
            ? `${event.playerName}が「${event.newSpecial}」を習得`
            : `${event.playerName}の能力が変化`
          : `${event.playerName}に成長の兆し`,
    teamKeys: [event.teamKey],
    playerIds: [event.playerId],
    segments: [
      factual(
        event.developmentKind === 'growth'
          ? `${growthSentence(event.playerName, event.changes)}${event.newSpecial ? `一軍での働きから特殊能力「${event.newSpecial}」を身につけた。` : ''}`
          : event.developmentKind === 'awakening'
            ? `${event.playerName}に${event.isBreakthrough ? '大覚醒' : '覚醒'}が発生した。${event.newSpecial ? `特殊能力「${event.newSpecial}」を獲得した。` : ''}`
            : (event.detail ?? ''),
        [eventRef],
      ),
    ],
  });
}

export function articleFromFutureEvent(event: FutureNarrativeEvent): NarrativeArticle {
  switch (event.type) {
    case 'transaction':
      return articleFromTransaction(event);
    case 'draft':
      return articleFromDraft(event);
    case 'career':
      return articleFromCareer(event);
    case 'seasonReview':
      return articleFromSeasonReview(event);
    case 'pennantClinch':
      return articleFromPennantClinch(event);
    case 'injury':
      return articleFromInjury(event);
    case 'development':
      return articleFromDevelopment(event);
  }
}

function gameCandidate(box: GameBoxScore): ArticleCandidate {
  return {
    id: `game:${box.gameId}`,
    kind: 'gameRecap',
    year: box.seasonYear,
    asOfDate: normalizeAsOfDate(box.date, box.seasonYear),
    teamKeys: [box.awayKey, box.homeKey],
    playerIds: unique([
      ...box.batterLines.map((line) => line.playerId),
      ...box.pitcherLines.map((line) => line.playerId),
    ]),
    create: () => articleFromGameBoxScore(box),
  };
}

function achievementCandidate(event: AchievementEvent): ArticleCandidate {
  return {
    id: `achievement:${event.id}`,
    kind: 'achievement',
    year: event.year,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    teamKeys: [event.teamKey],
    playerIds: [event.playerId],
    create: () => articleFromAchievement(event),
  };
}

function championshipCandidate(record: ChampionRecord): ArticleCandidate {
  return {
    id: `championship:${record.year}`,
    kind: 'championship',
    year: record.year,
    asOfDate: `${record.year}-12-31`,
    teamKeys: unique([record.champion, ...(record.runnerUp ? [record.runnerUp] : [])]),
    playerIds: unique((record.lineup ?? []).map((entry) => entry.playerId)),
    create: () => articleFromChampionship(record),
  };
}

function awardCandidates(records: SeasonTitleRecord[]): ArticleCandidate[] {
  const byYear = new Map<number, SeasonTitleRecord[]>();
  for (const record of records) {
    const existing = byYear.get(record.year) ?? [];
    existing.push(record);
    byYear.set(record.year, existing);
  }
  return [...byYear.entries()].map(([year, yearRecords]) => ({
    id: `season-awards:${year}`,
    kind: 'seasonAwards' as const,
    year,
    asOfDate: `${year}-12-31`,
    teamKeys: unique(yearRecords.map((record) => record.teamKey)),
    playerIds: unique(yearRecords.map((record) => record.playerId)),
    create: () => articleFromSeasonAwards(year, yearRecords),
  }));
}

function eventCandidate(event: FutureNarrativeEvent): ArticleCandidate {
  const playerIds =
    event.type === 'seasonReview'
      ? (event.titleHolders ?? []).map((p) => p.playerId)
      : event.type === 'pennantClinch'
        ? []
        : event.type === 'transaction'
          ? [event.playerId, ...(event.movements ?? []).map((m) => m.playerId)]
          : [event.playerId];
  const teamKeys =
    event.type === 'transaction'
      ? [
          event.fromTeamKey,
          event.toTeamKey,
          ...(event.movements ?? []).flatMap((m) => [m.fromTeamKey, m.toTeamKey]),
        ].filter((key): key is TeamKey => Boolean(key))
      : [event.teamKey];
  return {
    id: narrativeEventArticleId(event),
    kind: event.type,
    year: event.year,
    asOfDate: normalizeAsOfDate(event.date, event.year),
    teamKeys: unique(teamKeys),
    playerIds: unique(playerIds),
    create: () => articleFromFutureEvent(event),
  };
}

function candidateMatches(candidate: ArticleCandidate, filter: NarrativeFeedFilter): boolean {
  if (filter.asOfDate && candidate.asOfDate > filter.asOfDate) return false;
  if (filter.kinds?.length && !filter.kinds.includes(candidate.kind)) return false;
  if (filter.teamKey && !candidate.teamKeys.includes(filter.teamKey)) return false;
  if (filter.playerId && !candidate.playerIds.includes(filter.playerId)) return false;
  if (filter.year != null && candidate.year !== filter.year) return false;
  return true;
}

/**
 * Build only the visible page of articles. Long careers can contain tens of thousands
 * of game boxes; filtering/sorting lightweight candidates avoids rendering article text
 * for the entire archive on every UI update.
 */
export function buildNarrativeFeed(
  source: NarrativeSource,
  filter: NarrativeFeedFilter = {},
): NarrativeFeedResult {
  const uniqueIds = new Set<string>();
  const candidates: ArticleCandidate[] = [
    ...Object.values(source.gameBoxScores).map(gameCandidate),
    ...source.achievementHistory.map(achievementCandidate),
    ...source.championHistory.map(championshipCandidate),
    ...awardCandidates(source.awardHistory),
    ...Object.values(source.narrativeEvents ?? {}).flatMap((events) => events.map(eventCandidate)),
  ]
    .filter((candidate) => {
      if (uniqueIds.has(candidate.id) || !candidateMatches(candidate, filter)) return false;
      uniqueIds.add(candidate.id);
      return true;
    })
    .sort((first, second) => {
      const dateOrder = second.asOfDate.localeCompare(first.asOfDate);
      return dateOrder || second.id.localeCompare(first.id);
    });
  const offset = Math.max(0, filter.offset ?? 0);
  const limit = Math.max(1, filter.limit ?? 100);
  return {
    total: candidates.length,
    articles: candidates.slice(offset, offset + limit).map((candidate) => candidate.create()),
  };
}
