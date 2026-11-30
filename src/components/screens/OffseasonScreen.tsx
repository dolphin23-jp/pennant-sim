import { ExtraBanner } from '../newspaper/ExtraBanner';
import { retirePlayers } from '../../engine/offseason';
import type { NarrativeEvent, NarrativeEventContext } from '../../narrative/types';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { FOREIGN_PLAYER_BALANCE, TINFO } from '../../data';
import {
  calcInterleagueStandings,
  canAffordSalary,
  countForeignPlayers,
  cpuAutoSignMarketRounds,
  cpuAutoTradeBetweenTeams,
  draftOrderFromStandings,
  finalizeCpuRosters,
  financeOf,
  genForeignMarket,
  isForeignPlayer,
  openOffseason,
  renewContracts,
  settleFreeAgency,
  signFreeAgent,
  signPlayerToTeam,
  teamPayroll,
} from '../../engine';
import type { Player, TeamKey, Teams } from '../../engine';
import { useGameState } from '../../state/gameState';
import {
  createForeignLifecycleNotices,
  createFreeAgencyNotices,
  createOffseasonDevelopmentNotices,
} from '../../state/notices';
import {
  askText,
  departedPlayers,
  replacePlayerInList,
  replacePlayerInTeams,
  retirementCandidates,
} from '../../state/offseasonView';
import { seasonOutcome } from '../../state/runtime';
import type { Notice } from '../../state/storage';
import {
  applyTrade,
  generateTradeOffers,
  releaseForeignPlayer,
  remainingTradeOffers,
  type TradeOffer,
} from '../../state/offseason';
import { PageShell } from '../ui';
import { DraftScreen } from './DraftScreen';
import { MarketScreen } from './MarketScreen';
import { TradeScreen } from './TradeScreen';
import { GrowthStep } from './offseason/GrowthStep';
import { OffseasonHero, type OffseasonPhase } from './offseason/OffseasonHero';
import { usePublishOffseasonWorkspace } from './offseason/offseasonWorkspace';
import { RetirementStep } from './offseason/RetirementStep';
import { SigningToast, type SigningToastMessage } from './offseason/SigningToast';

type GameStateValue = ReturnType<typeof useGameState>;

export function OffseasonScreen() {
  const game = useGameState();
  if (!game.teams || !game.playerTeam) return null;
  return <OffseasonContent game={game} initialTeams={game.teams} playerTeam={game.playerTeam} />;
}

/** The toast after a signing: the contract, and the player a 人的補償 takes away. */
function signingMessage(player: Player, playerTeam: TeamKey, lost: Player[]): SigningToastMessage {
  const resigned = player.faFrom === playerTeam;
  const terms = askText(player);
  const compensation = lost[0];
  return {
    id: `${player.id}:${Date.now()}`,
    text: `${player.name}と${resigned ? '再契約' : '契約'}しました${terms ? `（${terms}）` : ''}。`,
    detail:
      compensation && player.faFrom
        ? `人的補償で${compensation.name}が${TINFO[player.faFrom].ab}へ移籍します。`
        : undefined,
  };
}

function OffseasonContent({
  game,
  initialTeams,
  playerTeam,
}: {
  game: GameStateValue;
  initialTeams: Teams;
  playerTeam: TeamKey;
}) {
  const [phase, setPhase] = useState<OffseasonPhase>('growth');
  const [outcome] = useState(() => seasonOutcome(game));
  const [preparation] = useState(() => {
    const events: NarrativeEvent[] = [];
    const context: NarrativeEventContext = {
      year: game.season.year,
      date: `${game.season.year}年オフ`,
      emit: (e) => events.push(e),
    };
    const opened = openOffseason(
      initialTeams,
      {
        year: game.season.year,
        seasonStats: game.leagueAccumulated,
        outcome,
        userTeam: playerTeam,
        overseas: game.overseasPlayers,
      },
      context,
    );
    return { opened, events };
  });
  const { opened } = preparation;
  const { foreignReview, growth: growthResult } = opened;
  const [pendingEvents, setPendingEvents] = useState<NarrativeEvent[]>(preparation.events);
  const [retired, setRetired] = useState<Player[]>([]);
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
  const [foreignNotices] = useState<Notice[]>(() => [
    ...createForeignLifecycleNotices(foreignReview.events, playerTeam, game.season.year),
    ...createFreeAgencyNotices(preparation.events, playerTeam, game.season.year),
  ]);
  const [developmentNotices] = useState(() => [
    ...createOffseasonDevelopmentNotices(
      foreignReview.teams[playerTeam],
      growthResult.teams[playerTeam],
      growthResult.awakeEvents,
      playerTeam,
      game.season.year,
    ),
    ...foreignNotices,
  ]);
  const [workTeams, setWorkTeams] = useState<Teams>(opened.teams);
  const [faMarket, setFaMarket] = useState<Player[]>(opened.freeAgentMarket);
  // Players in MLB after this winter: those who stayed, plus returnees nobody signed.
  const [overseas, setOverseas] = useState<Player[]>(opened.overseas);
  const [foreignMarket, setForeignMarket] = useState<Player[]>(() =>
    genForeignMarket(game.season.year + 1),
  );
  const [retireIds, setRetireIds] = useState<string[]>([]);
  const [signed, setSigned] = useState<{ fa: Player[]; foreign: Player[] }>({
    fa: [],
    foreign: [],
  });
  const [toast, setToast] = useState<SigningToastMessage | null>(null);
  // Foreign players the user let go (自由契約) on the foreign step.
  const [released, setReleased] = useState<Player[]>([]);
  // The winter's trade offers, asked for once when the trade step opens: the open ones,
  // the ones made, and the ones a made trade called off. Nothing new comes in.
  const [trades, setTrades] = useState<{
    open: TradeOffer[];
    accepted: TradeOffer[];
    withdrawn: TradeOffer[];
  }>({ open: [], accepted: [], withdrawn: [] });

  // Edits made in the player detail while the offseason is open (コンバート練習, debug
  // edits) belong to the offseason's rosters, which replace the season's at completion.
  const updateWorkPlayer = useCallback((updated: Player) => {
    setWorkTeams((current) => replacePlayerInTeams(current, updated));
    setFaMarket((current) => replacePlayerInList(current, updated));
    setForeignMarket((current) => replacePlayerInList(current, updated));
  }, []);
  const workspace = useMemo(
    () => ({
      teams: workTeams,
      markets: [faMarket, foreignMarket],
      updatePlayer: updateWorkPlayer,
    }),
    [workTeams, faMarket, foreignMarket, updateWorkPlayer],
  );
  usePublishOffseasonWorkspace(workspace);

  // Offseason progress (growth, retirements, FA/foreign signings, trades, the
  // draft) only becomes part of the save when completeOffseason runs at the very
  // end — closing or reloading mid-offseason discards all of it, so warn for as
  // long as this screen is mounted.
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const teamInfo = TINFO[playerTeam];
  // The club's players as the winter found them (growth notices can name a player who
  // has since declared FA), with the current version of everyone still on the roster.
  const ownPlayers = useMemo(
    () =>
      new Map(
        [
          ...growthResult.teams[playerTeam].fielders,
          ...growthResult.teams[playerTeam].pitchers,
          ...workTeams[playerTeam].fielders,
          ...workTeams[playerTeam].pitchers,
        ].map((player) => [player.id, player]),
      ),
    [growthResult.teams, workTeams, playerTeam],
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
    () => retirementCandidates(workTeams[playerTeam]),
    [playerTeam, workTeams],
  );

  const completeRetirements = () => {
    const result = capture((context) => retirePlayers(workTeams, playerTeam, retireIds, context));
    setWorkTeams(result.teams);
    setRetired((current) => [...current, ...result.retiredPlayers]);
    setPhase('fa');
  };

  const unaffordable = (player: Player): string | null =>
    canAffordSalary(workTeams[playerTeam], player.ask ?? 0) ? null : '予算が足りません';
  const foreignFull =
    countForeignPlayers(workTeams[playerTeam]) >= FOREIGN_PLAYER_BALANCE.registeredLimit;
  const signMarketFreeAgent = (player: Player) => {
    if (unaffordable(player)) return;
    const next = capture((context) => signFreeAgent(workTeams, playerTeam, player, context));
    // The engine hands the rosters back untouched when he cannot join.
    if (next === workTeams) return;
    const lost = departedPlayers(workTeams[playerTeam], next[playerTeam]);
    setWorkTeams(next);
    setFaMarket((market) => market.filter((candidate) => candidate.id !== player.id));
    setSigned((current) => ({ ...current, fa: [...current.fa, player] }));
    setToast(signingMessage(player, playerTeam, lost));
  };
  const signForeignPlayer = (player: Player) => {
    if (foreignFull || unaffordable(player)) return;
    const next = capture((context) => signPlayerToTeam(workTeams, playerTeam, player, context));
    if (next === workTeams) return;
    setWorkTeams(next);
    setForeignMarket((market) => market.filter((candidate) => candidate.id !== player.id));
    setSigned((current) => ({ ...current, foreign: [...current.foreign, player] }));
    setToast(signingMessage(player, playerTeam, []));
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
  const finances = {
    payroll: teamPayroll(workTeams[playerTeam]),
    budget: financeOf(workTeams[playerTeam]).budget,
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
      />

      {phase === 'growth' && (
        <GrowthStep
          growth={growthSummary}
          awakenings={awakeningSummary}
          players={ownPlayers}
          onSelectPlayer={game.selectPlayer}
          onNext={() => setPhase('retire')}
          accent={teamInfo.c}
        />
      )}

      {phase === 'retire' && (
        <RetirementStep
          candidates={candidates}
          previous={beforeWinter}
          accumulated={game.leagueAccumulated}
          selectedIds={retireIds}
          onToggle={(playerId) =>
            setRetireIds((current) =>
              current.includes(playerId)
                ? current.filter((id) => id !== playerId)
                : [...current, playerId],
            )
          }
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
          subtitle="FA宣言した選手と自由契約の選手です。提示額（年俸×年数）で獲得できます。自球団から宣言した選手は、ここで再契約しなければ他球団と交渉します。Aランク・Bランクの選手を他球団から獲得すると、人的補償で1人が移籍することがあります。"
          players={faMarket}
          teams={workTeams}
          accent={teamInfo.c}
          playerTeam={playerTeam}
          finances={finances}
          signed={signed.fa}
          unavailableReason={unaffordable}
          onSign={signMarketFreeAgent}
          onSelectPlayer={game.selectPlayer}
          nextLabel={signed.fa.length ? '次へ（外国人補強）' : 'スキップして次へ'}
          onNext={() => {
            const result = capture((context) =>
              settleFreeAgency(workTeams, faMarket, { excludedTeam: playerTeam, outcome }, context),
            );
            setWorkTeams(result.teams);
            setFaMarket(result.remaining);
            setOverseas((current) => [...current, ...result.unsignedReturnees]);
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
          signed={signed.foreign}
          unavailableReason={unaffordable}
          onSign={signForeignPlayer}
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
              ),
            );
            const traded = capture(
              (context) => cpuAutoTradeBetweenTeams(result.teams, playerTeam, 8, context, outcome),
              'before-user-trades',
            );
            setWorkTeams(traded);
            setForeignMarket(result.remaining);
            setTrades({
              open: generateTradeOffers(traded, playerTeam, { outcome }),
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
          playerTeam={playerTeam}
          finances={finances}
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
          order={draftOrderFromStandings(
            game.standings,
            calcInterleagueStandings(game.season.schedule),
          )}
          narrativeYear={game.season.year}
          onSelectPlayer={game.selectPlayer}
          onComplete={(draftedTeams, _picks, draftEvents) => {
            const events = [...pendingEvents, ...draftEvents];
            const finalized = finalizeCpuRosters(
              draftedTeams,
              { excludedTeam: playerTeam, outcome },
              {
                year: game.season.year,
                date: `${game.season.year}年オフ`,
                emit: (e) => events.push(e),
              },
            );
            // Everyone who left a roster this winter keeps a place in the record books.
            const departed = [
              ...foreignReview.exits,
              ...opened.mlb.exits,
              ...opened.prepared.exits,
              ...finalized.exits,
            ].map((exit) => exit.player);
            const offseasonNotices = [
              ...developmentNotices,
              ...createFreeAgencyNotices(
                events.filter((event) => !preparation.events.includes(event)),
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
      <SigningToast message={toast} onDismiss={() => setToast(null)} />
    </PageShell>
  );
}
