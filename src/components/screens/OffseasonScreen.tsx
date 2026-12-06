import { ExtraBanner } from '../newspaper/ExtraBanner';
import { retirePlayers } from '../../engine/offseason';
import type { NarrativeEvent, NarrativeEventContext } from '../../narrative/types';
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  FOREIGN_PLAYER_BALANCE,
  FREE_AGENCY_BALANCE,
  NEGOTIATION_BALANCE,
  TINFO,
} from '../../data';
import {
  applyMentorshipPair,
  applySkillLabChallenge,
  assignPlayerJerseyNumber,
  calcInterleagueStandings,
  canAffordSalary,
  countForeignPlayers,
  cpuAutoSignMarketRounds,
  cpuAutoTradeBetweenTeams,
  draftOrderFromStandings,
  effectiveBudget,
  effectiveScoutingPower,
  isScoutedForeignPlayer,
  normalizeClubFacilitiesMap,
  scoutForeignPlayerForClub,
  scoutProspectForClub,
  type ClubProspectScoutView,
  finalizeCpuRosters,
  financeOf,
  isForeignPlayer,
  MAX_MENTORSHIP_PAIRS_PER_OFFSEASON,
  MAX_SKILL_LAB_USES_PER_OFFSEASON,
  renewContracts,
  settleFreeAgency,
  winterRosterRoom,
  signFreeAgent,
  signPlayerToTeam,
  welcomeJerseyNumber,
  teamPayroll,
  contractTerms,
  difficultyRules,
  negotiationOutlook,
  offerAt,
  resolveNegotiation,
  withOffer,
  compensationCandidates,
  defaultProtectedIds,
  formatManYen,
  monetaryCompensation,
  owesCompensation,
  payMonetaryCompensation,
  postPlayerToMlb,
  refusePosting,
  takeCompensation,
  userScoutingPower,
} from '../../engine';
import { describeMentorshipStory, describeSkillLabStory } from '../../presentation/prose';
import type {
  ClubOffer,
  MarketKind,
  NegotiationContext,
  PendingCompensation,
  Player,
  SigningOffer,
  TeamKey,
  Teams,
} from '../../engine';
import { useGameState } from '../../state/gameState';
import { createFreeAgencyNotices } from '../../state/notices';
import {
  emptyRetirementChoices,
  openOffseasonProgress,
  type DraftProgressSnapshot,
  type MentorshipSessionLog,
  type OffseasonProgress,
  type PostingRequest,
  type RetirementChoices,
  type SkillLabSessionLog,
} from '../../state/offseasonProgress';
import {
  askText,
  departedPlayers,
  releaseCandidates,
  replacePlayerInList,
  replacePlayerInTeams,
  retirementCandidates,
} from '../../state/offseasonView';
import { seasonOutcome } from '../../state/runtime';
import {
  applyTrade,
  generateTradeOffers,
  MINIMUM_DOMESTIC_FIELDERS,
  MINIMUM_DOMESTIC_PITCHERS,
  releaseDomesticPlayers,
  releaseForeignPlayer,
  resignForeignPlayer,
  remainingTradeOffers,
  type TradeOffer,
} from '../../state/offseason';
import {
  countUserTradesInYear,
  TRADE_INQUIRY_LIMIT,
  winterInquiryDay,
} from '../../state/tradeProposal';
import { useSettings } from '../../state/settings';
import { PageShell } from '../ui';
import { ReadOnlyFence } from '../widgets/ReadOnlyFence';
import { DraftScreen } from './DraftScreen';
import { MarketScreen } from './MarketScreen';
import { TradeScreen } from './TradeScreen';
import { GrowthStep } from './offseason/GrowthStep';
import { OffseasonHero, type OffseasonPhase } from './offseason/OffseasonHero';
import { usePublishOffseasonWorkspace } from './offseason/offseasonWorkspace';
import {
  PressConferenceModal,
  type PressConferenceSigning,
} from './offseason/PressConferenceModal';
import { CompensationChoiceModal } from './offseason/CompensationChoiceModal';
import { PostingRequestsPanel } from './offseason/PostingRequestsPanel';
import { ProtectionListPanel } from './offseason/ProtectionListPanel';
import { RetirementStep } from './offseason/RetirementStep';
import { ContractDesk } from './offseason/ContractDesk';
import { buildContractDesk } from '../../state/contractDesk';
import { SigningToast, type SigningToastMessage } from './offseason/SigningToast';

type GameStateValue = ReturnType<typeof useGameState>;

export function OffseasonScreen() {
  const game = useGameState();
  if (!game.teams || !game.playerTeam) return null;
  return (
    <OffseasonContent
      game={game}
      initialTeams={game.teams}
      playerTeam={game.playerTeam}
      resume={game.offseason?.year === game.season.year ? game.offseason : null}
    />
  );
}

/** The toast after a signing: the contract, and the player a 人的補償 takes away (or the
 * 金銭補償 paid instead). */
function signingMessage(player: Player, playerTeam: TeamKey, lost: Player[]): SigningToastMessage {
  const resigned = player.faFrom === playerTeam;
  const terms = askText(player);
  const compensation = lost[0];
  const former = player.faFrom ? TINFO[player.faFrom].ab : null;
  return {
    id: `${player.id}:${Date.now()}`,
    text: `${player.name}と${resigned ? '再契約' : '契約'}しました${terms ? `（${terms}）` : ''}。`,
    detail: !former
      ? undefined
      : compensation
        ? `人的補償で${compensation.name}が${former}へ移籍します。`
        : owesCompensation(player, playerTeam)
          ? `${former}へ金銭補償${formatManYen(monetaryCompensation(player))}を支払いました。`
          : undefined,
  };
}

function OffseasonContent({
  game,
  initialTeams,
  playerTeam,
  resume,
}: {
  game: GameStateValue;
  initialTeams: Teams;
  playerTeam: TeamKey;
  /** This winter's saved progress, resumed as it was; null opens the winter. */
  resume: OffseasonProgress | null;
}) {
  const [outcome] = useState(() => seasonOutcome(game));
  // The winter opens once (growth, markets, offers) and is saved from then on, so a reload
  // or a trip to the title resumes it instead of drawing a new one.
  const [initial] = useState<OffseasonProgress>(
    () =>
      resume ??
      openOffseasonProgress({
        teams: initialTeams,
        year: game.season.year,
        seasonStats: game.leagueAccumulated,
        farmStats: game.farm?.stats,
        outcome,
        playerTeam,
        overseas: game.overseasPlayers,
        coachingStaff: game.coachingStaff,
        retiredNumbers: game.retiredNumbers,
        clubFacilities: game.clubFacilities,
        cpuTraining: difficultyRules(game.manager.difficulty).cpuWinterTraining,
        difficulty: game.manager.difficulty,
      }),
  );
  const { opening } = initial;
  const [phase, setPhase] = useState<OffseasonPhase>(initial.phase);
  const [pendingEvents, setPendingEvents] = useState<NarrativeEvent[]>(initial.events);
  const [retired, setRetired] = useState<Player[]>(initial.retired);
  const [mentorshipLogs, setMentorshipLogs] = useState<MentorshipSessionLog[]>(
    initial.mentorshipLogs ?? [],
  );
  const [skillLabLogs, setSkillLabLogs] = useState<SkillLabSessionLog[]>(
    initial.skillLabLogs ?? [],
  );
  const coachingNotes = useMemo(() => initial.coachingNotes ?? [], [initial.coachingNotes]);
  // Collect facts alongside the staged roster; publish only at offseason completion.
  const capture = <T,>(operation: (context: NarrativeEventContext) => T, scope?: string): T => {
    const events: NarrativeEvent[] = [];
    const value = operation({
      year: game.season.year,
      date: `${game.season.year}年オフ`,
      scope,
      emit: (e) => events.push(e),
    });
    setPendingEvents((current) => [...current, ...events]);
    return value;
  };
  // 8b 契約デスク: foreign players the staff did not renew whom the user kept after all.
  const [resignedForeign, setResignedForeign] = useState<string[]>(
    () => initial.resignedForeign ?? [],
  );
  const keptAfterAll = useMemo(() => new Set(resignedForeign), [resignedForeign]);
  // Everyone who left as the winter opened, but for the players kept after all.
  const openingExits = useMemo(
    () => opening.exits.filter((player) => !keptAfterAll.has(player.id)),
    [opening.exits, keptAfterAll],
  );
  // A foreign player kept after all at the 契約デスク is not reported as leaving.
  const developmentNotices = useMemo(
    () =>
      opening.developmentNotices.filter(
        (notice) =>
          !resignedForeign.some(
            (playerId) => notice.id === `foreign:${game.season.year}:${playerId}:released`,
          ),
      ),
    [opening.developmentNotices, resignedForeign, game.season.year],
  );
  const [workTeams, setWorkTeams] = useState<Teams>(initial.teams);
  const [faMarket, setFaMarket] = useState<Player[]>(initial.faMarket);
  // Players in MLB after this winter: those who stayed, plus returnees nobody signed.
  const [overseas, setOverseas] = useState<Player[]>(initial.overseas);
  const [foreignMarket, setForeignMarket] = useState<Player[]>(initial.foreignMarket);
  // The retirement step's choices are part of the winter's state: a reload keeps them, and a
  // coaching post or retired number offered to a player takes effect when the player retires.
  const [retirement, setRetirement] = useState<RetirementChoices>(
    () => initial.retirement ?? emptyRetirementChoices(),
  );
  const { retireIds, releaseIds } = retirement;
  const setRetireIds = (update: (current: string[]) => string[]) =>
    setRetirement((current) => {
      const retireIds = update(current.retireIds);
      const staying = (playerId: string) => !retireIds.includes(playerId);
      return {
        ...current,
        retireIds,
        // A player taken off the list keeps playing: what went with the retirement goes too.
        coachOffers: current.coachOffers.filter((offer) => !staying(offer.playerId)),
        jerseys: current.jerseys.filter((record) => !staying(record.playerId)),
      };
    });
  const setReleaseIds = (update: (current: string[]) => string[]) =>
    setRetirement((current) => ({ ...current, releaseIds: update(current.releaseIds) }));
  const [signed, setSigned] = useState<{ fa: Player[]; foreign: Player[] }>(initial.signed);
  const [toast, setToast] = useState<SigningToastMessage | null>(null);
  // Players who turned the user's offer down: their answer stands for the winter.
  const [refused, setRefused] = useState<string[]>(initial.refused ?? []);
  // The club's players who asked to be posted to MLB, and the club's answers.
  const [postingRequests, setPostingRequests] = useState<PostingRequest[]>(
    initial.postingRequests ?? [],
  );
  // The 人的補償 protected list, once the user edits it (until then, the default one).
  const [protectedIds, setProtectedIds] = useState<string[] | undefined>(initial.protectedIds);
  // The user's free agents other clubs signed: a player or cash, for the user to choose.
  const [pendingCompensations, setPendingCompensations] = useState<PendingCompensation[]>(
    initial.pendingCompensations ?? [],
  );
  // Foreign or domestic players the user let go (自由契約 / 戦力外通告) this winter.
  const [released, setReleased] = useState<Player[]>(initial.released);
  // The winter's trade offers, asked for once when the trade step opens: the open ones,
  // the ones made, and the ones a made trade called off. Nothing new comes in.
  const [trades, setTrades] = useState<OffseasonProgress['trades']>(initial.trades);
  const [draft, setDraft] = useState<DraftProgressSnapshot | null>(initial.draft);
  const [frozenDraftOrder] = useState<TeamKey[]>(
    () =>
      initial.draft?.order ??
      draftOrderFromStandings(game.standings, calcInterleagueStandings(game.season.schedule)),
  );
  const draftOrder = draft?.order ?? frozenDraftOrder;

  // Every step reaches the save: the winter so far, its markets and offers, the draft.
  const { saveOffseasonProgress } = game;
  const year = game.season.year;
  useEffect(() => {
    saveOffseasonProgress({
      year,
      phase,
      opening,
      teams: workTeams,
      faMarket,
      foreignMarket,
      overseas,
      retired,
      events: pendingEvents,
      signed,
      trades,
      released,
      draft,
      mentorshipLogs,
      skillLabLogs,
      coachingNotes,
      refused,
      postingRequests,
      ...(protectedIds ? { protectedIds } : {}),
      pendingCompensations,
      retirement,
      ...(resignedForeign.length ? { resignedForeign } : {}),
    });
  }, [
    saveOffseasonProgress,
    year,
    phase,
    opening,
    workTeams,
    faMarket,
    foreignMarket,
    overseas,
    retired,
    pendingEvents,
    signed,
    trades,
    released,
    draft,
    mentorshipLogs,
    skillLabLogs,
    coachingNotes,
    refused,
    postingRequests,
    protectedIds,
    pendingCompensations,
    retirement,
    resignedForeign,
  ]);

  // Edits made in the player detail while the offseason is open (コンバート練習, debug
  // edits) belong to the offseason's rosters, markets and draft class, which replace the
  // season's at completion.
  const updateWorkPlayer = useCallback((updated: Player) => {
    setWorkTeams((current) => replacePlayerInTeams(current, updated));
    setFaMarket((current) => replacePlayerInList(current, updated));
    setForeignMarket((current) => replacePlayerInList(current, updated));
    setDraft((current) => {
      if (!current) return current;
      const replacePick = <T extends Player>(list: T[]): T[] =>
        list.some((item) => item.id === updated.id)
          ? list.map((item) => (item.id === updated.id ? ({ ...item, ...updated } as T) : item))
          : list;
      const initialProspects = replacePlayerInList(current.initialProspects, updated);
      const prospects = replacePlayerInList(current.prospects, updated);
      const picks = replacePick(current.picks);
      const finished = current.finished ? replacePick(current.finished) : null;
      if (
        initialProspects === current.initialProspects &&
        prospects === current.prospects &&
        picks === current.picks &&
        finished === current.finished
      ) {
        return current;
      }
      return { ...current, initialProspects, prospects, picks, finished };
    });
  }, []);
  // What the club's scouts make of the players it can only estimate: new foreign players
  // (before they play in Japan) and draft prospects not yet picked. The detail shows these
  // estimates instead of the true abilities.
  const difficulty = game.manager.difficulty;
  const scoutingPower = useMemo(
    () =>
      userScoutingPower(
        effectiveScoutingPower(
          workTeams[playerTeam],
          normalizeClubFacilitiesMap(game.clubFacilities, workTeams)[playerTeam],
        ),
        difficulty,
      ),
    [workTeams, playerTeam, game.clubFacilities, difficulty],
  );
  const foreignScouting = useMemo(() => {
    const views = new Map<string, ClubProspectScoutView>();
    for (const player of foreignMarket)
      if (isScoutedForeignPlayer(player))
        views.set(
          player.id,
          scoutForeignPlayerForClub(player, playerTeam, scoutingPower, game.season.year),
        );
    return (player: Player) => views.get(player.id) ?? null;
  }, [foreignMarket, playerTeam, scoutingPower, game.season.year]);
  const scoutingFor = useCallback(
    (player: Player): ClubProspectScoutView | null => {
      const foreign = foreignScouting(player);
      if (foreign) return foreign;
      return draft?.prospects.some((prospect) => prospect.id === player.id)
        ? scoutProspectForClub(player, playerTeam, scoutingPower, game.season.year)
        : null;
    },
    [foreignScouting, draft, playerTeam, scoutingPower, game.season.year],
  );
  const workspace = useMemo(() => {
    const draftPicks = draft?.finished ?? draft?.picks ?? [];
    const ownDraftIds = new Set(
      draftPicks.filter((pick) => pick.teamKey === playerTeam).map((pick) => pick.id),
    );
    return {
      teams: workTeams,
      markets: [
        faMarket,
        foreignMarket,
        ...(draft ? [draftPicks as readonly Player[], draft.prospects] : []),
      ],
      retired: [...retired, ...released, ...openingExits],
      overseas,
      ownDraftIds,
      scoutingFor,
      updatePlayer: updateWorkPlayer,
    };
  }, [
    workTeams,
    faMarket,
    foreignMarket,
    draft,
    playerTeam,
    retired,
    released,
    openingExits,
    overseas,
    scoutingFor,
    updateWorkPlayer,
  ]);
  usePublishOffseasonWorkspace(workspace);

  const teamInfo = TINFO[playerTeam];
  // The club's players as the winter found them (growth notices can name a player who
  // has since declared FA), with the current version of everyone still on the roster.
  const ownPlayers = useMemo(
    () =>
      new Map(
        [
          ...opening.growthPlayers,
          ...workTeams[playerTeam].fielders,
          ...workTeams[playerTeam].pitchers,
        ].map((player) => [player.id, player]),
      ),
    [opening.growthPlayers, workTeams, playerTeam],
  );
  const beforeWinter = useMemo(
    () =>
      new Map(
        [...initialTeams[playerTeam].fielders, ...initialTeams[playerTeam].pitchers].map(
          (player) => [player.id, player],
        ),
      ),
    [initialTeams, playerTeam],
  );
  const growthSummary = developmentNotices.filter((notice) => notice.kind === 'growth');
  const awakeningSummary = developmentNotices.filter((notice) => notice.kind === 'awakening');
  const candidates = useMemo(
    () => retirementCandidates(workTeams[playerTeam], beforeWinter),
    [playerTeam, workTeams, beforeWinter],
  );
  const releasePool = useMemo(
    () => releaseCandidates(workTeams[playerTeam]),
    [playerTeam, workTeams],
  );
  const toggleRetire = (playerId: string) =>
    setRetireIds((current) =>
      current.includes(playerId) ? current.filter((id) => id !== playerId) : [...current, playerId],
    );
  const toggleRelease = (playerId: string) =>
    setReleaseIds((current) =>
      current.includes(playerId) ? current.filter((id) => id !== playerId) : [...current, playerId],
    );
  const retireCandidateIds = useMemo(
    () => new Set(candidates.map((player) => player.id)),
    [candidates],
  );
  const releaseCandidateIds = useMemo(
    () => new Set(releasePool.map((player) => player.id)),
    [releasePool],
  );
  const contractDesk = useMemo(
    () =>
      buildContractDesk({
        team: workTeams[playerTeam],
        teamKey: playerTeam,
        faMarket,
        foreignReleases: opening.foreignReleases,
        leavingIds: [...retireIds, ...releaseIds],
      }),
    [workTeams, playerTeam, faMarket, opening.foreignReleases, retireIds, releaseIds],
  );

  const decidePosting = (request: PostingRequest, decision: PostingRequest['decision']) =>
    setPostingRequests((current) =>
      current.map((entry) =>
        entry.player.id === request.player.id ? { ...entry, decision } : entry,
      ),
    );
  /** Consent: the player signs with an MLB club, and the transfer fee is banked. */
  const postPlayer = (request: PostingRequest) => {
    const result = capture((context) =>
      postPlayerToMlb(workTeams, playerTeam, request.player.id, year, context),
    );
    if (!result) return;
    setWorkTeams(result.teams);
    setOverseas((current) => [...current, result.abroad]);
    // Kept in the record books, like everyone who leaves a roster this winter.
    setReleased((current) => [...current, result.exit.player]);
    setRetireIds((current) => current.filter((id) => id !== request.player.id));
    setReleaseIds((current) => current.filter((id) => id !== request.player.id));
    decidePosting(request, 'posted');
    setToast({
      id: `posting:${request.player.id}`,
      text: `${request.player.name}のポスティングを容認しました。`,
      detail: `MLB球団と契約し、譲渡金${formatManYen(result.fee)}が内部留保に入りました。`,
    });
  };
  /** Refusal: the player stays, and opens the season out of sorts. */
  const refusePlayerPosting = (request: PostingRequest) => {
    setWorkTeams((current) => refusePosting(current, playerTeam, request.player.id));
    decidePosting(request, 'refused');
    setToast({
      id: `posting:${request.player.id}`,
      text: `${request.player.name}のポスティングを認めませんでした。`,
      detail: '残留しますが、不満から調子を落として来季の開幕を迎えます。',
    });
  };

  const completeRetirements = () => {
    // A request left unanswered is turned down.
    const unanswered = postingRequests.filter((request) => !request.decision);
    const kept = unanswered.reduce(
      (teams, request) => refusePosting(teams, playerTeam, request.player.id),
      workTeams,
    );
    if (unanswered.length)
      setPostingRequests((current) =>
        current.map((entry) => (entry.decision ? entry : { ...entry, decision: 'refused' })),
      );
    const retiredResult = capture((context) => retirePlayers(kept, playerTeam, retireIds, context));
    const releasedResult = capture((context) =>
      releaseDomesticPlayers(retiredResult.teams, playerTeam, releaseIds, context),
    );
    // The coaching posts and retired numbers that went with a retirement take effect now.
    const retiredById = new Map(retiredResult.retiredPlayers.map((player) => [player.id, player]));
    for (const offer of retirement.coachOffers) {
      const player = retiredById.get(offer.playerId);
      if (player) game.appointCoach(offer.role, player);
    }
    for (const record of retirement.jerseys)
      if (retiredById.has(record.playerId)) game.retireJerseyNumber(record);
    setRetirement(emptyRetirementChoices());
    setWorkTeams(releasedResult.teams);
    if (retiredResult.retiredPlayers.length) {
      setRetired((current) => [...current, ...retiredResult.retiredPlayers]);
    }
    if (releasedResult.released.length) {
      setReleased((current) => [...current, ...releasedResult.released]);
    }
    setPhase('fa');
  };

  const { reduceEffects } = useSettings();
  const [pressConf, setPressConf] = useState<PressConferenceSigning | null>(null);

  // A player is out of reach when even the lowest offer is over budget, or has already
  // turned the user down.
  const unaffordable = (player: Player): string | null =>
    refused.includes(player.id)
      ? '交渉決裂'
      : canAffordSalary(
            workTeams[playerTeam],
            offerAt(player, NEGOTIATION_BALANCE.minimumOfferShare, 1).salary,
          )
        ? null
        : '予算が足りません';
  const foreignFull =
    countForeignPlayers(workTeams[playerTeam]) >= FOREIGN_PLAYER_BALANCE.registeredLimit;
  // How hard the other clubs bid for the players the user wants (難易度).
  const competition = difficultyRules(difficulty).faCompetition;
  const negotiationContext = (kind: MarketKind): NegotiationContext => ({
    kind,
    year,
    outcome,
    competition,
  });
  const outlookFa = useCallback(
    (player: Player, offer: SigningOffer) =>
      negotiationOutlook(workTeams, playerTeam, player, offer, {
        kind: 'fa',
        year,
        outcome,
        competition,
      }),
    [workTeams, playerTeam, year, outcome, competition],
  );
  const outlookForeign = useCallback(
    (player: Player, offer: SigningOffer) =>
      negotiationOutlook(workTeams, playerTeam, player, offer, {
        kind: 'foreign',
        year,
        outcome,
        competition,
      }),
    [workTeams, playerTeam, year, outcome, competition],
  );
  const removeFromMarket = (kind: MarketKind, player: Player) =>
    (kind === 'fa' ? setFaMarket : setForeignMarket)((market) =>
      market.filter((candidate) => candidate.id !== player.id),
    );
  /** The player took another club's offer: that club signs them now. */
  const loseToRival = (kind: MarketKind, player: Player, rival: ClubOffer) => {
    const contracted = withOffer(player, rival);
    const next = capture((context) =>
      kind === 'fa'
        ? signFreeAgent(workTeams, rival.teamKey, contracted, context, rival.salary, {
            deferCompensationFor: playerTeam,
          })
        : signPlayerToTeam(workTeams, rival.teamKey, contracted, context, rival.salary),
    );
    // The user's own free agent leaving: the club chooses its compensation.
    const owed =
      kind === 'fa' &&
      next !== workTeams &&
      player.faFrom === playerTeam &&
      owesCompensation(player, rival.teamKey);
    setWorkTeams(next);
    removeFromMarket(kind, player);
    if (owed)
      setPendingCompensations((current) => [
        ...current,
        { formerTeam: playerTeam, signingTeam: rival.teamKey, freeAgent: contracted },
      ]);
    const club = TINFO[rival.teamKey].press;
    setToast({
      id: `${player.id}:lost`,
      text: `${player.name}は${club}を選びました。`,
      detail: [
        `${club}が${contractTerms(rival.salary, rival.years)}で獲得しました。`,
        owed ? '補償を選んでください。' : '',
      ].join(''),
    });
  };
  /**
   * Make an offer. The player answers once: signed, gone to a rival, or (with nobody else
   * bidding) not interested, and then not to be asked again this winter.
   */
  const negotiate = (kind: MarketKind, player: Player, offer: SigningOffer): boolean => {
    const answer = resolveNegotiation(
      workTeams,
      playerTeam,
      player,
      offer,
      negotiationContext(kind),
    );
    if (answer.outcome === 'rival') {
      loseToRival(kind, player, answer.rival);
      return false;
    }
    if (answer.outcome === 'declined') {
      setRefused((current) => [...current, player.id]);
      setToast({
        id: `${player.id}:declined`,
        text: `${player.name}は条件に納得せず、交渉は決裂しました。`,
        detail: '今オフ、この選手との交渉はもうできません。',
      });
      return false;
    }
    return true;
  };
  /** 8b: the newcomer takes a number at the club as the player joins, so the presser and
   * the roster agree on it. */
  const withWelcomeNumber = (teams: Teams, newcomer: Player) => {
    const team = welcomeJerseyNumber(teams[playerTeam], newcomer.id, [
      ...game.retiredNumbers,
      ...retirement.jerseys,
    ]);
    const player =
      [...team.pitchers, ...team.fielders].find((entry) => entry.id === newcomer.id) ?? newcomer;
    return { teams: { ...teams, [playerTeam]: team }, player };
  };
  const signMarketFreeAgent = (player: Player, offer: SigningOffer) => {
    if (unaffordable(player) || !negotiate('fa', player, offer)) return;
    const contracted = withOffer(player, offer);
    const next = capture((context) =>
      signFreeAgent(workTeams, playerTeam, contracted, context, offer.salary, { protectedIds }),
    );
    // The engine hands the rosters back untouched when the player cannot join.
    if (next === workTeams) return;
    const lost = departedPlayers(workTeams[playerTeam], next[playerTeam]);
    const joined = withWelcomeNumber(next, contracted);
    setWorkTeams(joined.teams);
    removeFromMarket('fa', player);
    setSigned((current) => ({ ...current, fa: [...current.fa, joined.player] }));
    setToast(signingMessage(joined.player, playerTeam, lost));
    if (!reduceEffects) {
      setPressConf({ player: joined.player, kind: 'fa', compensationLost: lost[0] ?? null });
    }
  };
  const signForeignPlayer = (player: Player, offer: SigningOffer) => {
    if (foreignFull || unaffordable(player) || !negotiate('foreign', player, offer)) return;
    const contracted = withOffer(player, offer);
    const next = capture((context) =>
      signPlayerToTeam(workTeams, playerTeam, contracted, context, offer.salary),
    );
    if (next === workTeams) return;
    const joined = withWelcomeNumber(next, contracted);
    setWorkTeams(joined.teams);
    removeFromMarket('foreign', player);
    setSigned((current) => ({ ...current, foreign: [...current.foreign, joined.player] }));
    setToast(signingMessage(joined.player, playerTeam, []));
    if (!reduceEffects) {
      setPressConf({ player: joined.player, kind: 'foreign', compensationLost: null });
    }
  };
  // The protected list: the user's own, kept to the domestic players still on the roster.
  const ownDomesticIds = useMemo(
    () =>
      [...workTeams[playerTeam].pitchers, ...workTeams[playerTeam].fielders]
        .filter((player) => !isForeignPlayer(player))
        .map((player) => player.id),
    [workTeams, playerTeam],
  );
  const shownProtection = useMemo(() => {
    if (!protectedIds) return defaultProtectedIds(workTeams[playerTeam]);
    const onRoster = new Set(ownDomesticIds);
    return protectedIds.filter((id) => onRoster.has(id));
  }, [protectedIds, ownDomesticIds, workTeams, playerTeam]);
  const toggleProtection = (playerId: string) =>
    setProtectedIds(() =>
      shownProtection.includes(playerId)
        ? shownProtection.filter((id) => id !== playerId)
        : shownProtection.length >= FREE_AGENCY_BALANCE.protectedPlayers
          ? shownProtection
          : [...shownProtection, playerId],
    );
  // Another club's A/B-rank free agent is on the market: the list matters.
  const compensationAtStake = faMarket.some((player) => owesCompensation(player, playerTeam));

  // The compensation to choose now (the user's free agent who signed elsewhere).
  const owedCompensation = pendingCompensations[0] ?? null;
  const owedCandidates = useMemo(
    () =>
      owedCompensation
        ? compensationCandidates(
            workTeams,
            owedCompensation.formerTeam,
            owedCompensation.signingTeam,
            owedCompensation.freeAgent,
          )
        : [],
    [owedCompensation, workTeams],
  );
  const settleCompensation = (choice: Player | null) => {
    if (!owedCompensation) return;
    const { formerTeam, signingTeam, freeAgent } = owedCompensation;
    const next = choice
      ? capture((context) =>
          takeCompensation(workTeams, formerTeam, signingTeam, freeAgent, context, {
            pickId: choice.id,
          }),
        )
      : payMonetaryCompensation(workTeams, formerTeam, signingTeam, freeAgent);
    setWorkTeams(next);
    setPendingCompensations((current) => current.slice(1));
    setToast({
      id: `compensation:${freeAgent.id}`,
      text: choice
        ? `人的補償で${choice.name}を獲得しました。`
        : `金銭補償${formatManYen(monetaryCompensation(freeAgent))}を受け取りました。`,
      detail: `${freeAgent.name}の${TINFO[signingTeam].press}へのFA移籍に伴う補償です。`,
    });
  };

  const ownForeignPlayers = [
    ...workTeams[playerTeam].pitchers,
    ...workTeams[playerTeam].fielders,
  ].filter(isForeignPlayer);
  const releaseForeign = (player: Player) => {
    const result = capture((context) =>
      releaseForeignPlayer(workTeams, playerTeam, player.id, context),
    );
    if (!result.released) return;
    setWorkTeams(result.teams);
    setReleased((current) => [...current, player]);
    // A player signed this winter and let go again is no longer one of the signings.
    setSigned((current) => ({
      ...current,
      foreign: current.foreign.filter((candidate) => candidate.id !== player.id),
    }));
    setToast({
      id: `release:${player.id}`,
      text: `${player.name}を自由契約にしました。`,
      detail: `外国人登録 ${countForeignPlayers(result.teams[playerTeam])}/${FOREIGN_PLAYER_BALANCE.registeredLimit}人`,
    });
  };
  // 8b 契約デスク: keep a foreign player the staff did not renew, on a one-year deal. The
  // ledger's 退団 becomes the 再契約 in its place (the opening's events keep their count).
  const resignForeign = (player: Player) => {
    const result = resignForeignPlayer(workTeams, playerTeam, player);
    if (!result.signed) return;
    const joined = withWelcomeNumber(result.teams, result.signed);
    setWorkTeams(joined.teams);
    setResignedForeign((current) => [...current, player.id]);
    const releaseId = `transaction:release:${year}:${playerTeam}:${player.id}`;
    setPendingEvents((current) =>
      current.map((event): NarrativeEvent =>
        event.id === releaseId
          ? {
              type: 'transaction',
              id: `transaction:foreignSigning:${year}:${playerTeam}:${player.id}`,
              year,
              date: `${year}年オフ`,
              transactionKind: 'foreignSigning',
              playerId: player.id,
              playerName: player.name,
              fromTeamKey: playerTeam,
              toTeamKey: playerTeam,
              terms: '再契約・1年',
            }
          : event,
      ),
    );
    setToast({
      id: `resign:${player.id}`,
      text: `${player.name}と1年の再契約を結びました。`,
      detail: `外国人登録 ${countForeignPlayers(joined.teams[playerTeam])}/${FOREIGN_PLAYER_BALANCE.registeredLimit}人`,
    });
  };
  const acceptTrade = (offer: TradeOffer) => {
    const next = capture((context) => applyTrade(workTeams, playerTeam, offer, context));
    const others = trades.open.filter((candidate) => candidate.id !== offer.id);
    // A stale offer (its players already moved) is dropped without a trade.
    const accepted = next === workTeams ? trades.accepted : [...trades.accepted, offer];
    const open = remainingTradeOffers(next, playerTeam, others);
    setWorkTeams(next);
    setTrades({
      open,
      accepted,
      withdrawn: [
        ...trades.withdrawn,
        ...(next === workTeams ? [offer] : []),
        ...others.filter((candidate) => !open.includes(candidate)),
      ],
    });
  };
  const fin = financeOf(workTeams[playerTeam]);
  const finances = {
    payroll: teamPayroll(workTeams[playerTeam]),
    budget: effectiveBudget(workTeams[playerTeam]),
    reserve: fin.reserve ?? 0,
    compensation: fin.compensation ?? 0,
  };
  const tradesUsedThisYear = countUserTradesInYear(
    game.narrativeEvents,
    game.season.year,
    playerTeam,
    trades.accepted.length,
  );

  const handleApplyMentorship = (mentorId: string, apprenticeId: string) => {
    if (mentorshipLogs.length >= MAX_MENTORSHIP_PAIRS_PER_OFFSEASON) return;
    const club = workTeams[playerTeam];
    const all = [...club.fielders, ...club.pitchers];
    const mentor = all.find((p) => p.id === mentorId);
    const apprentice = all.find((p) => p.id === apprenticeId);
    if (!mentor || !apprentice) return;
    const result = applyMentorshipPair(mentor, apprentice, year);
    if (!result) return;
    const prose = describeMentorshipStory(mentor.name, apprentice.name, result.entry);
    updateWorkPlayer(result.apprentice);
    setMentorshipLogs((cur) => [
      ...cur,
      {
        mentorId: mentor.id,
        mentorName: mentor.name,
        apprenticeId: apprentice.id,
        apprenticeName: apprentice.name,
        summary: result.entry.summary,
        prose,
      },
    ]);
    setToast({
      id: `mentor:${mentor.id}:${apprentice.id}`,
      text: `${mentor.name}×${apprentice.name}の師弟自主トレ完了！（${result.entry.summary}）`,
    });
  };

  const handleApplySkillLab = (playerId: string, optionId: string) => {
    if (skillLabLogs.length >= MAX_SKILL_LAB_USES_PER_OFFSEASON) return;
    const club = workTeams[playerTeam];
    const target = [...club.fielders, ...club.pitchers].find((p) => p.id === playerId);
    if (!target) return;
    const result = applySkillLabChallenge(target, optionId, year);
    if (!result) return;
    const prose = describeSkillLabStory(result.player, result.entry);
    updateWorkPlayer(result.player);
    setSkillLabLogs((cur) => [
      ...cur,
      {
        playerId: target.id,
        playerName: target.name,
        label: result.entry.label,
        summary: result.entry.summary,
        prose,
      },
    ]);
    setToast({
      id: `lab:${target.id}:${optionId}`,
      text: `${target.name}が「${result.entry.label}」完了！（${result.entry.summary}）`,
    });
  };

  const handleAcceptJerseyInheritance = (playerId: string, newNumber: number) => {
    setWorkTeams((cur) => ({
      ...cur,
      [playerTeam]: assignPlayerJerseyNumber(
        cur[playerTeam],
        playerId,
        newNumber,
        game.retiredNumbers,
      ),
    }));
    const target = [...workTeams[playerTeam].fielders, ...workTeams[playerTeam].pitchers].find(
      (p) => p.id === playerId,
    );
    if (target) {
      setToast({
        id: `jersey:${playerId}:${newNumber}`,
        text: `${target.name}が背番号「${newNumber}」を継承しました！`,
      });
    }
  };

  return (
    <PageShell>
      <div className="offseason-banner">
        <ExtraBanner />
      </div>
      <OffseasonHero
        year={game.season.year}
        phase={phase}
        onStartNewGame={game.startNewGame}
        onGoToTitle={() => game.setScreen('welcome')}
        atRisk={game.progressAtRisk}
      />

      <ReadOnlyFence readOnly={game.readOnly} what="オフシーズンの手続き">
        {phase === 'growth' && (
          <GrowthStep
            growth={growthSummary}
            awakenings={awakeningSummary}
            players={ownPlayers}
            previous={beforeWinter}
            year={year}
            team={workTeams[playerTeam]}
            retiredNumbers={game.retiredNumbers}
            mentorshipLogs={mentorshipLogs}
            skillLabLogs={skillLabLogs}
            coachingNotes={coachingNotes}
            onApplyMentorship={handleApplyMentorship}
            onApplySkillLab={handleApplySkillLab}
            onAcceptJerseyInheritance={handleAcceptJerseyInheritance}
            onSelectPlayer={game.selectPlayer}
            onNext={() => setPhase('retire')}
            accent={teamInfo.c}
          />
        )}

        {phase === 'retire' && (
          <ContractDesk
            desk={contractDesk}
            retireIds={retireIds}
            releaseIds={releaseIds}
            retireCandidateIds={retireCandidateIds}
            releaseCandidateIds={releaseCandidateIds}
            foreignFull={foreignFull}
            onToggleRetire={toggleRetire}
            onToggleRelease={toggleRelease}
            onReleaseForeign={releaseForeign}
            onResignForeign={resignForeign}
            onSelectPlayer={game.selectPlayer}
            accent={teamInfo.c}
          />
        )}
        {phase === 'retire' && (
          <PostingRequestsPanel
            requests={postingRequests}
            team={workTeams[playerTeam]}
            onPost={postPlayer}
            onRefuse={refusePlayerPosting}
            onSelectPlayer={game.selectPlayer}
          />
        )}
        {phase === 'retire' && (
          <RetirementStep
            candidates={candidates}
            previous={beforeWinter}
            accumulated={game.leagueAccumulated}
            careerAccumulated={game.leagueCareerAccumulated}
            awardHistory={game.awardHistory}
            yearlyStats={game.yearlyStats}
            year={year}
            playerTeam={playerTeam}
            coachingStaff={game.coachingStaff}
            coachOffers={retirement.coachOffers}
            retiredNumbers={[...game.retiredNumbers, ...retirement.jerseys]}
            onAppointCoach={(role, player) =>
              setRetirement((current) => ({
                ...current,
                // One offer per post, and one post per player.
                coachOffers: [
                  ...current.coachOffers.filter(
                    (offer) => offer.role !== role && offer.playerId !== player.id,
                  ),
                  { role, playerId: player.id },
                ],
              }))
            }
            onRetireJersey={(record) =>
              setRetirement((current) => ({
                ...current,
                jerseys: [
                  ...current.jerseys.filter(
                    (entry) =>
                      !(entry.teamKey === record.teamKey && entry.number === record.number),
                  ),
                  record,
                ],
              }))
            }
            selectedIds={retireIds}
            onToggle={toggleRetire}
            releasePool={releasePool}
            releaseIds={releaseIds}
            onToggleRelease={toggleRelease}
            rosterCounts={{
              pitchers: workTeams[playerTeam].pitchers.length,
              fielders: workTeams[playerTeam].fielders.length,
              minPitchers: MINIMUM_DOMESTIC_PITCHERS,
              minFielders: MINIMUM_DOMESTIC_FIELDERS,
            }}
            onSelectPlayer={game.selectPlayer}
            onBack={() => setPhase('growth')}
            onConfirm={completeRetirements}
            accent={teamInfo.c}
          />
        )}

        {phase === 'fa' && (
          <MarketScreen
            kind="fa"
            title="FA市場"
            subtitle="FA宣言した選手と自由契約の選手です。年俸と年数を提示して交渉します。獲得を狙う他球団があれば、選手は条件・球団の勢い・出場機会などを比べて選び、断られた選手とは今オフ再交渉できません。自球団から宣言した選手は、ここで再契約しなければ他球団と交渉し、移籍すれば補償（選手か金銭）を選べます。Aランク・Bランクの選手を他球団から獲得すると、プロテクト外から1人が人的補償で移籍します（対象がいなければ金銭補償）。"
            players={faMarket}
            teams={workTeams}
            accent={teamInfo.c}
            playerTeam={playerTeam}
            finances={finances}
            signed={signed.fa}
            unavailableReason={unaffordable}
            onSign={signMarketFreeAgent}
            negotiate={outlookFa}
            protectedIds={protectedIds}
            panel={
              compensationAtStake ? (
                <ProtectionListPanel
                  team={workTeams[playerTeam]}
                  protectedIds={shownProtection}
                  custom={protectedIds != null}
                  onToggle={toggleProtection}
                  onReset={() => setProtectedIds(undefined)}
                  onSelectPlayer={game.selectPlayer}
                />
              ) : null
            }
            onSelectPlayer={game.selectPlayer}
            nextLabel={signed.fa.length ? '次へ（外国人補強）' : 'スキップして次へ'}
            onNext={() => {
              const result = capture((context) =>
                settleFreeAgency(
                  workTeams,
                  faMarket,
                  {
                    excludedTeam: playerTeam,
                    outcome,
                    deferCompensationFor: playerTeam,
                    hasRoom: winterRosterRoom({ outcome, openingRosters: opening.rosters }),
                  },
                  context,
                ),
              );
              setWorkTeams(result.teams);
              setFaMarket(result.remaining);
              setOverseas((current) => [...current, ...result.unsignedReturnees]);
              setPendingCompensations((current) => [...current, ...result.pendingCompensations]);
              setToast(null);
              setPhase('foreign');
            }}
          />
        )}

        {phase === 'foreign' && (
          <MarketScreen
            kind="foreign"
            title="外国人補強"
            subtitle="外国人候補です。長打力や救援の即戦力が多い市場です。"
            players={foreignMarket}
            teams={workTeams}
            accent={teamInfo.c}
            playerTeam={playerTeam}
            finances={finances}
            foreignRoster={{
              count: countForeignPlayers(workTeams[playerTeam]),
              limit: FOREIGN_PLAYER_BALANCE.registeredLimit,
            }}
            ownForeign={{ players: ownForeignPlayers, onRelease: releaseForeign }}
            scouting={foreignScouting}
            signed={signed.foreign}
            unavailableReason={unaffordable}
            onSign={signForeignPlayer}
            negotiate={outlookForeign}
            onSelectPlayer={game.selectPlayer}
            signDisabled={foreignFull}
            signDisabledReason={`外国人登録枠（${FOREIGN_PLAYER_BALANCE.registeredLimit}人）が満員です`}
            nextLabel={signed.foreign.length ? '次へ（トレード）' : 'スキップして次へ'}
            onNext={() => {
              const result = capture((context) =>
                cpuAutoSignMarketRounds(
                  workTeams,
                  foreignMarket,
                  'foreign',
                  4,
                  playerTeam,
                  context,
                  outcome,
                  { hasRoom: winterRosterRoom({ outcome, openingRosters: opening.rosters }) },
                ),
              );
              const traded = capture(
                (context) =>
                  cpuAutoTradeBetweenTeams(result.teams, playerTeam, 8, context, outcome),
                'before-user-trades',
              );
              setWorkTeams(traded);
              setForeignMarket(result.remaining);
              setTrades({
                open: generateTradeOffers(traded, playerTeam, {
                  outcome,
                  seasonStats: game.leagueAccumulated,
                }),
                accepted: [],
                withdrawn: [],
              });
              setToast(null);
              setPhase('trade');
            }}
          />
        )}

        {phase === 'trade' && (
          <TradeScreen
            offers={trades.open}
            accepted={trades.accepted}
            withdrawn={trades.withdrawn}
            team={workTeams[playerTeam]}
            teams={workTeams}
            outcome={outcome}
            seasonStats={game.leagueAccumulated}
            tradesUsedThisYear={tradesUsedThisYear}
            playerTeam={playerTeam}
            finances={finances}
            inquiry={{
              day: winterInquiryDay(year),
              limit: TRADE_INQUIRY_LIMIT.winter,
              log: game.tradeInquiries,
              onInquire: (partner, offerId) =>
                game.recordTradeInquiry(partner, winterInquiryDay(year), offerId),
            }}
            onSelectPlayer={game.selectPlayer}
            onAccept={acceptTrade}
            onSkip={() => {
              setWorkTeams(
                capture(
                  (context) => cpuAutoTradeBetweenTeams(workTeams, playerTeam, 3, context, outcome),
                  'after-user-trades',
                ),
              );
              setPhase('draft');
            }}
          />
        )}

        {phase === 'draft' && (
          <DraftScreen
            teams={workTeams}
            playerTeam={playerTeam}
            order={draftOrder}
            narrativeYear={game.season.year}
            clubFacilities={game.clubFacilities}
            difficulty={difficulty}
            onSelectPlayer={game.selectPlayer}
            resume={draft}
            onProgress={setDraft}
            onComplete={(draftedTeams, _picks, draftEvents) => {
              const events = [...pendingEvents, ...draftEvents];
              const finalized = finalizeCpuRosters(
                draftedTeams,
                { excludedTeam: playerTeam, outcome, openingRosters: opening.rosters },
                {
                  year: game.season.year,
                  date: `${game.season.year}年オフ`,
                  emit: (e) => events.push(e),
                },
              );
              // Everyone who left a roster this winter keeps a place in the record books.
              const departed = [...openingExits, ...finalized.exits.map((exit) => exit.player)];
              const offseasonNotices = [
                ...developmentNotices,
                // The opening's own FA facts were announced with the development notices.
                ...createFreeAgencyNotices(
                  events.slice(opening.eventCount),
                  playerTeam,
                  game.season.year,
                ),
              ];
              game.completeOffseason(
                renewContracts(finalized.teams, game.leagueAccumulated),
                offseasonNotices,
                events,
                [...retired, ...released, ...departed],
                overseas,
              );
            }}
          />
        )}
      </ReadOnlyFence>
      {pressConf && (
        <PressConferenceModal
          key={pressConf.player.id}
          signing={pressConf}
          playerTeam={playerTeam}
          onClose={() => setPressConf(null)}
        />
      )}
      {owedCompensation && !pressConf && (
        <CompensationChoiceModal
          key={owedCompensation.freeAgent.id}
          pending={owedCompensation}
          candidates={owedCandidates}
          cash={monetaryCompensation(owedCompensation.freeAgent)}
          remaining={pendingCompensations.length - 1}
          onChoosePlayer={settleCompensation}
          onChooseCash={() => settleCompensation(null)}
        />
      )}
      <SigningToast message={toast} onDismiss={() => setToast(null)} />
    </PageShell>
  );
}
