/** October and the winter in progress: the postseason so far and the offseason's steps. */
import { POSTSEASON_SERIES_ORDER, settleSeries } from '../../../engine';
import type {
  PostseasonSeries,
  PostseasonSeriesId,
  PostseasonState,
  TeamKey,
  Teams,
} from '../../../engine';
import { migrateNarrativeEventsLenient } from '../../../narrative/ledger';
import type { NarrativeEvent } from '../../../narrative/types';
import type { LotteryOutcome } from '../../draftBoard';
import type { TradeOffer } from '../../offseason';
import {
  OFFSEASON_PHASES,
  type DraftPendingDrawSnapshot,
  type DraftProgressSnapshot,
  type OffseasonOpening,
  type OffseasonProgress,
  type RetirementChoices,
} from '../../offseasonProgress';
import { teamKeys, type GameSaveData } from '../types';
import { migrateTeamsSpecialSchema } from './club';
import { migrateRetiredNumbers } from './history';
import { migrateNotices } from './season';
import {
  isRecord,
  isValidPlayerShape,
  isValidTeamKey,
  migrateGameBoxScores,
  migratePlayerArray,
} from './shapes';

/** One series of a stored postseason; wins and the winner are recomputed from its games. */
function migratePostseasonSeries(
  value: unknown,
  id: PostseasonSeriesId,
  year: number,
): PostseasonSeries | null {
  if (!isRecord(value) || !Array.isArray(value.games)) return null;
  const { first, second, bestOf, startDate, advantage } = value;
  if (!isValidTeamKey(first) || !isValidTeamKey(second) || first === second) return null;
  if (typeof bestOf !== 'number' || bestOf < 1 || typeof startDate !== 'string') return null;
  const rawGames = value.games as unknown[];
  const boxes = migrateGameBoxScores(
    Object.fromEntries(
      rawGames.flatMap((game) =>
        isRecord(game) && typeof game.id === 'string' ? [[game.id, game.box]] : [],
      ),
    ),
  );
  const games: PostseasonSeries['games'] = [];
  for (const game of rawGames) {
    if (!isRecord(game) || typeof game.id !== 'string' || !boxes[game.id]) return null;
    const { home, away, homeScore, awayScore } = game;
    if (!isValidTeamKey(home) || !isValidTeamKey(away)) return null;
    if (typeof homeScore !== 'number' || typeof awayScore !== 'number') return null;
    if (typeof game.game !== 'number' || typeof game.date !== 'string') return null;
    games.push({
      id: game.id,
      game: game.game,
      date: game.date,
      home,
      away,
      homeScore,
      awayScore,
      winner: homeScore === awayScore ? null : homeScore > awayScore ? home : away,
      box: boxes[game.id]!,
    });
  }
  const events = Array.isArray(value.narrativeEvents) ? value.narrativeEvents : [];
  return settleSeries({
    id,
    first,
    second,
    bestOf,
    advantage: typeof advantage === 'number' ? advantage : 0,
    startDate,
    games,
    narrativeEvents: migrateNarrativeEventsLenient({ [year]: events }).ledger[year] ?? [],
    firstWins: 0,
    secondWins: 0,
    winner: null,
    finished: false,
  });
}

/** A postseason in progress; anything unreadable starts the postseason over instead. */
function migratePostseasonState(value: unknown): PostseasonState | undefined {
  if (!isRecord(value) || typeof value.year !== 'number' || !Number.isInteger(value.year))
    return undefined;
  const year = value.year;
  const seeds = (candidate: unknown) =>
    Array.isArray(candidate) &&
    candidate.length === 3 &&
    candidate.every(isValidTeamKey) &&
    new Set(candidate).size === 3
      ? (candidate as [TeamKey, TeamKey, TeamKey])
      : null;
  const central = seeds(value.central);
  const pacific = seeds(value.pacific);
  if (!central || !pacific || !isRecord(value.series)) return undefined;
  const series: PostseasonState['series'] = {};
  for (const id of POSTSEASON_SERIES_ORDER) {
    const entry = value.series[id];
    if (entry === undefined || entry === null) continue;
    const migrated = migratePostseasonSeries(entry, id, year);
    if (!migrated) return undefined;
    series[id] = migrated;
  }
  if (!series.centralFirst || !series.pacificFirst) return undefined;
  return { year, central, pacific, series };
}

const isNarrativeEventShape = (value: unknown): value is NarrativeEvent =>
  isRecord(value) && typeof value.type === 'string' && typeof value.id === 'string';

function migrateTradeOffers(value: unknown): TradeOffer[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((offer: unknown) => {
    if (!isRecord(offer) || typeof offer.id !== 'string' || !isValidTeamKey(offer.fromTeam))
      return [];
    if (!Array.isArray(offer.give) || !Array.isArray(offer.receive)) return [];
    const give = migratePlayerArray(offer.give);
    const receive = migratePlayerArray(offer.receive);
    if (give.length !== offer.give.length || receive.length !== offer.receive.length) return [];
    const { paid, ...rest } = offer;
    return [
      {
        ...rest,
        give,
        receive,
        cash: typeof offer.cash === 'number' ? offer.cash : 0,
        summary: typeof offer.summary === 'string' ? offer.summary : '',
        // 8b: the cash a trade made this winter moved, to return it on 取り消す.
        ...(typeof paid === 'number' && Number.isFinite(paid) ? { paid } : {}),
      } as TradeOffer,
    ];
  });
}

function migrateTrades(value: unknown): OffseasonProgress['trades'] {
  const trades = isRecord(value) ? value : {};
  return {
    open: migrateTradeOffers(trades.open),
    accepted: migrateTradeOffers(trades.accepted),
    withdrawn: migrateTradeOffers(trades.withdrawn),
  };
}

function migrateDraftPicks(value: unknown): DraftProgressSnapshot['picks'] {
  return migratePlayerArray(value).filter((pick) => {
    const raw = pick as Partial<DraftProgressSnapshot['picks'][number]>;
    return isValidTeamKey(raw.teamKey) && typeof raw.round === 'number';
  }) as DraftProgressSnapshot['picks'];
}

function migrateDraftSnapshot(value: unknown): DraftProgressSnapshot | null {
  if (!isRecord(value) || typeof value.round !== 'number' || typeof value.waves !== 'number')
    return null;
  const initialProspects = migratePlayerArray(value.initialProspects);
  if (!initialProspects.length) return null;
  const bids = Array.isArray(value.bids)
    ? value.bids.filter(
        (bid: unknown) =>
          isRecord(bid) &&
          typeof bid.prospectId === 'string' &&
          typeof bid.wave === 'number' &&
          isValidTeamKey(bid.winner) &&
          Array.isArray(bid.bidders),
      )
    : [];
  const lottery =
    isRecord(value.lottery) && typeof value.lottery.headline === 'string'
      ? (value.lottery as unknown as DraftProgressSnapshot['lottery'])
      : null;
  const savedOutcome =
    isRecord(value.ceremony) &&
    isRecord(value.ceremony.outcome) &&
    typeof value.ceremony.outcome.headline === 'string'
      ? (value.ceremony.outcome as unknown as LotteryOutcome)
      : null;
  const pendingDraw = isRecord(value.ceremony)
    ? migratePendingDraw(value.ceremony.pendingDraw, initialProspects)
    : null;
  const ceremony =
    isRecord(value.ceremony) &&
    // A lottery drawn, or one waiting on the user's envelope (not both, not neither).
    (savedOutcome ? !pendingDraw : pendingDraw) &&
    typeof value.ceremony.pickCount === 'number' &&
    typeof value.ceremony.bidCount === 'number' &&
    typeof value.ceremony.round === 'number'
      ? {
          outcome: savedOutcome,
          prospectId:
            typeof value.ceremony.prospectId === 'string' ? value.ceremony.prospectId : null,
          pickCount: value.ceremony.pickCount,
          bidCount: value.ceremony.bidCount,
          prospectIds: stringIds(value.ceremony.prospectIds),
          round: value.ceremony.round,
          ...(pendingDraw ? { pendingDraw } : {}),
        }
      : null;
  const scoutVisits = migrateScoutVisits(value.scoutVisits);
  const order = Array.isArray(value.order) ? value.order.filter(isValidTeamKey) : [];
  const validOrder =
    order.length === teamKeys.length && new Set(order).size === teamKeys.length ? order : undefined;
  return {
    round: value.round,
    ...(validOrder ? { order: validOrder } : {}),
    initialProspects,
    prospects: migratePlayerArray(value.prospects),
    picks: migrateDraftPicks(value.picks),
    pendingFirstRoundTeams: Array.isArray(value.pendingFirstRoundTeams)
      ? value.pendingFirstRoundTeams.filter(isValidTeamKey)
      : [],
    bids: bids as unknown as DraftProgressSnapshot['bids'],
    waves: value.waves,
    lottery,
    finished: Array.isArray(value.finished) ? migrateDraftPicks(value.finished) : null,
    ...(ceremony ? { ceremony } : {}),
    ...(scoutVisits ? { scoutVisits } : {}),
  };
}

/** 8b 抽選箱: the wave waiting on the user's envelope. Its picks must name prospects of the
 * class; anything else drops the wait (the lottery is then not shown again). */
function migratePendingDraw(
  value: unknown,
  initialProspects: readonly { id: string }[],
): DraftPendingDrawSnapshot | null {
  if (!isRecord(value) || typeof value.wave !== 'number' || !Array.isArray(value.picks))
    return null;
  const known = new Set(initialProspects.map((player) => player.id));
  const picks = value.picks.filter(
    (pick: unknown): pick is { id: string; teamKey: TeamKey } =>
      isRecord(pick) && typeof pick.id === 'string' && isValidTeamKey(pick.teamKey),
  );
  if (picks.length !== value.picks.length || picks.some((pick) => !known.has(pick.id))) return null;
  const bids: Record<string, TeamKey[]> = {};
  if (isRecord(value.bids))
    for (const [id, bidders] of Object.entries(value.bids))
      if (Array.isArray(bidders)) bids[id] = bidders.filter(isValidTeamKey);
  return {
    wave: value.wave,
    picks: picks.map((pick) => ({ id: pick.id, teamKey: pick.teamKey })),
    unresolvedTeams: Array.isArray(value.unresolvedTeams)
      ? value.unresolvedTeams.filter(isValidTeamKey)
      : [],
    bids,
  };
}

/** 8b スカウト派遣: visits per prospect, whole numbers from 1 up. */
function migrateScoutVisits(value: unknown): Record<string, number> | null {
  if (!isRecord(value)) return null;
  const visits: Record<string, number> = {};
  for (const [id, count] of Object.entries(value))
    if (typeof count === 'number' && Number.isFinite(count) && count >= 1)
      visits[id] = Math.floor(count);
  return Object.keys(visits).length ? visits : null;
}

/** The offseason's saved progress; anything unreadable reopens the winter instead. */
function migrateOffseasonProgress(value: unknown): OffseasonProgress | undefined {
  if (!isRecord(value) || typeof value.year !== 'number' || !Number.isInteger(value.year))
    return undefined;
  const phase = value.phase as OffseasonProgress['phase'];
  if (!OFFSEASON_PHASES.includes(phase)) return undefined;
  const teams = migrateTeamsSpecialSchema(value.teams as Teams | undefined);
  const opening = value.opening;
  if (!teams || !isRecord(opening) || typeof opening.eventCount !== 'number') return undefined;
  const events = Array.isArray(value.events) ? value.events.filter(isNarrativeEventShape) : [];
  const signed = isRecord(value.signed) ? value.signed : {};
  const migratedOpening: OffseasonOpening = {
    growthPlayers: migratePlayerArray(opening.growthPlayers),
    developmentNotices: migrateNotices(opening.developmentNotices),
    eventCount: Math.max(0, Math.min(events.length, opening.eventCount)),
    exits: migratePlayerArray(opening.exits),
    ...(isRecord(opening.rosters)
      ? {
          rosters: Object.fromEntries(
            Object.entries(opening.rosters).flatMap(([teamKey, ids]) =>
              isValidTeamKey(teamKey) ? [[teamKey, stringIds(ids)]] : [],
            ),
          ),
        }
      : {}),
    ...(Array.isArray(opening.foreignReleases)
      ? { foreignReleases: migratePlayerArray(opening.foreignReleases) }
      : {}),
  };
  return {
    year: value.year,
    phase,
    opening: migratedOpening,
    teams,
    faMarket: migratePlayerArray(value.faMarket),
    foreignMarket: migratePlayerArray(value.foreignMarket),
    overseas: migratePlayerArray(value.overseas),
    retired: migratePlayerArray(value.retired),
    events,
    signed: { fa: migratePlayerArray(signed.fa), foreign: migratePlayerArray(signed.foreign) },
    trades: migrateTrades(value.trades),
    released: migratePlayerArray(value.released),
    draft: value.draft ? migrateDraftSnapshot(value.draft) : null,
    mentorshipLogs: Array.isArray(value.mentorshipLogs)
      ? (value.mentorshipLogs.filter(
          (m: unknown) =>
            isRecord(m) &&
            typeof m.mentorId === 'string' &&
            typeof m.mentorName === 'string' &&
            typeof m.apprenticeId === 'string' &&
            typeof m.apprenticeName === 'string' &&
            typeof m.summary === 'string' &&
            typeof m.prose === 'string',
        ) as OffseasonProgress['mentorshipLogs'])
      : [],
    skillLabLogs: Array.isArray(value.skillLabLogs)
      ? (value.skillLabLogs.filter(
          (s: unknown) =>
            isRecord(s) &&
            typeof s.playerId === 'string' &&
            typeof s.playerName === 'string' &&
            typeof s.label === 'string' &&
            typeof s.summary === 'string' &&
            typeof s.prose === 'string',
        ) as OffseasonProgress['skillLabLogs'])
      : [],
    coachingNotes: Array.isArray(value.coachingNotes)
      ? value.coachingNotes.filter((c: unknown): c is string => typeof c === 'string')
      : [],
    refused: Array.isArray(value.refused)
      ? value.refused.filter((id: unknown): id is string => typeof id === 'string')
      : [],
    postingRequests: Array.isArray(value.postingRequests)
      ? value.postingRequests.flatMap((request: unknown) =>
          isRecord(request) && isValidPlayerShape(request.player)
            ? [
                {
                  player: request.player,
                  ...(request.decision === 'posted' || request.decision === 'refused'
                    ? { decision: request.decision }
                    : {}),
                },
              ]
            : [],
        )
      : [],
    ...(Array.isArray(value.protectedIds)
      ? {
          protectedIds: value.protectedIds.filter(
            (id: unknown): id is string => typeof id === 'string',
          ),
        }
      : {}),
    ...(isRecord(value.retirement)
      ? { retirement: migrateRetirementChoices(value.retirement) }
      : {}),
    ...(Array.isArray(value.resignedForeign)
      ? { resignedForeign: stringIds(value.resignedForeign) }
      : {}),
    ...(value.marketRevisit === true ? { marketRevisit: true } : {}),
    pendingCompensations: Array.isArray(value.pendingCompensations)
      ? value.pendingCompensations.flatMap((pending: unknown) =>
          isRecord(pending) &&
          isValidTeamKey(pending.formerTeam) &&
          isValidTeamKey(pending.signingTeam) &&
          isValidPlayerShape(pending.freeAgent)
            ? [
                {
                  formerTeam: pending.formerTeam,
                  signingTeam: pending.signingTeam,
                  freeAgent: pending.freeAgent,
                },
              ]
            : [],
        )
      : [],
  };
}

const stringIds = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

const COACH_ROLES = new Set(['batting', 'pitching', 'farm']);

function migrateRetirementChoices(value: Record<string, unknown>): RetirementChoices {
  return {
    retireIds: stringIds(value.retireIds),
    releaseIds: stringIds(value.releaseIds),
    coachOffers: Array.isArray(value.coachOffers)
      ? value.coachOffers.flatMap((offer: unknown) =>
          isRecord(offer) &&
          typeof offer.playerId === 'string' &&
          COACH_ROLES.has(String(offer.role))
            ? [
                {
                  role: offer.role as RetirementChoices['coachOffers'][number]['role'],
                  playerId: offer.playerId,
                },
              ]
            : [],
        )
      : [],
    jerseys: migrateRetiredNumbers(value.jerseys) ?? [],
  };
}

/** The postseason and offseason in progress, kept only for the save's own year. */
export function currentYearProgress(
  legacy: Partial<GameSaveData>,
  year: number,
): Pick<GameSaveData, 'postseason' | 'offseason'> {
  const postseason = migratePostseasonState(legacy.postseason);
  const offseason = migrateOffseasonProgress(legacy.offseason);
  return {
    ...(postseason?.year === year ? { postseason } : {}),
    ...(offseason?.year === year ? { offseason } : {}),
  };
}
