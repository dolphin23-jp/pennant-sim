import type { NarrativeEvent, NarrativeEventContext } from '../../narrative/types';
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';

import { sound } from '../../audio/sound';
import { CENTRAL, PACIFIC, TINFO } from '../../data';
import {
  applyDraftPicks,
  applyProEntryAdaptation,
  cpuDraftPick,
  draftRoundOrder,
  effectiveScoutingPower,
  generateDraftProspects,
  normalizeClubFacilitiesMap,
  resolveFirstRoundWave,
  scoutProspectForClub,
  scoutingRankLabel,
  userScoutingPower as userScoutingAtDifficulty,
  type ClubFacilitiesMap,
  type Difficulty,
  type DraftPick,
  type FirstRoundWaveResult,
  type Player,
  type TeamKey,
  type Teams,
} from '../../engine';
import { describeDraftPoolOverview } from '../../presentation/prose';
import { userAutoDraftPick } from '../../state/draftPick';
import {
  automaticEnvelope,
  DRAFT_ROUNDS,
  drawLotteryEnvelope,
  firstRoundBids,
  latestRound,
  lotteryKey,
  userLotteryOutcome,
  withLotteryWinner,
  withScoutVisit,
  type FirstRoundBid,
  type LotteryDraw,
  type LotteryOutcome,
} from '../../state/draftBoard';
import type {
  DraftCeremonySnapshot,
  DraftPendingDrawSnapshot,
  DraftProgressSnapshot,
} from '../../state/offseasonProgress';
import { useSettings } from '../../state/settings';
import { Button, EmptyState, SectionTitle } from '../ui';
import { DraftBoard } from './draft/DraftBoard';
import { DraftClassSummary } from './draft/DraftClassSummary';
import { DraftLotteryModal } from './draft/DraftLotteryModal';
import { LotteryBanner } from './draft/LotteryBanner';
import { DraftPickReveal } from './draft/DraftPickReveal';
import { PastDraftsPanel } from './draft/PastDraftsPanel';
import { ProspectPanel } from './draft/ProspectPanel';

interface DraftProgress {
  teams: Teams;
  prospects: Player[];
  picks: DraftPick[];
}

/** CPU clubs pick by their own scouted perception & needs; the user's club, when it hands its picks
 * over (以降を自動指名), uses its own scouting perception. */
function automaticPick(
  teams: Teams,
  teamKey: TeamKey,
  prospects: Player[],
  autoUser: TeamKey | null,
  round = 1,
  scoutingByTeam?: Partial<Record<TeamKey, number>>,
  year = 2026,
): Player | undefined {
  return teamKey === autoUser
    ? (cpuDraftPick(teams[teamKey], prospects, {
        teams,
        round,
        scoutingPower: scoutingByTeam?.[teamKey],
        year,
      }) ?? userAutoDraftPick(teams[teamKey], prospects))
    : cpuDraftPick(teams[teamKey], prospects, {
        teams,
        round,
        scoutingPower: scoutingByTeam?.[teamKey],
        year,
      });
}

function runSequentialCpuPicks(
  progress: DraftProgress,
  teamKeys: readonly TeamKey[],
  round: number,
  autoUser: TeamKey | null = null,
  scoutingByTeam?: Partial<Record<TeamKey, number>>,
  year = 2026,
): DraftProgress {
  let nextTeams = progress.teams;
  let remaining = [...progress.prospects];
  const nextPicks = [...progress.picks];
  for (const teamKey of teamKeys) {
    const selected = automaticPick(
      nextTeams,
      teamKey,
      remaining,
      autoUser,
      round,
      scoutingByTeam,
      year,
    );
    if (!selected) continue;
    const pick: DraftPick = { ...selected, teamKey, round };
    nextPicks.push(pick);
    nextTeams = applyDraftPicks(nextTeams, [pick]);
    remaining = remaining.filter((prospect) => prospect.id !== selected.id);
  }
  return { teams: nextTeams, prospects: remaining, picks: nextPicks };
}

function prepareUserTurn(
  progress: DraftProgress,
  order: TeamKey[],
  playerTeam: TeamKey,
  round: number,
  scoutingByTeam?: Partial<Record<TeamKey, number>>,
  year = 2026,
): DraftProgress {
  const roundOrder = draftRoundOrder(order, round);
  const userIndex = roundOrder.indexOf(playerTeam);
  if (userIndex < 0) return progress;
  return runSequentialCpuPicks(
    progress,
    roundOrder.slice(0, userIndex),
    round,
    null,
    scoutingByTeam,
    year,
  );
}

/** The 指名済み and 指名一覧 panels beside the prospects: open on wide screens, folded
 * under the long list on phones. */
function DraftSidePanel({
  label,
  defaultOpen,
  children,
}: {
  label: string;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      className="card draft-picked"
      aria-label={label}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="draft-picked__summary">
        <span className="section-title">{label}</span>
      </summary>
      {children}
    </details>
  );
}

/** 8b 抽選箱: a first-round wave decided but for the user's own lot, which the envelope the
 * user draws decides. Nothing of the wave is in the picks until then. */
interface PendingDraw {
  wave: number;
  result: FirstRoundWaveResult;
  bidders: TeamKey[];
}

/** A lottery the user is drawing: the board shows the draft as it stood before it. */
interface DraftCeremony {
  /** Null while the user has still to choose an envelope. */
  outcome: LotteryOutcome | null;
  prospect: Player | null;
  beforePicks: DraftPick[];
  beforeBids: FirstRoundBid[];
  beforeProspects: Player[];
  beforeRound: number;
  pendingDraw?: PendingDraw;
}

/** The lottery a saved draft was waiting on, rebuilt from the class and the picks. */
function ceremonyFromSnapshot(
  saved: DraftCeremonySnapshot,
  draft: DraftProgressSnapshot,
): DraftCeremony | null {
  const byId = new Map(draft.initialProspects.map((player) => [player.id, player]));
  const prospect = saved.prospectId ? (byId.get(saved.prospectId) ?? null) : null;
  const pendingDraw = saved.pendingDraw
    ? pendingDrawFromSnapshot(saved.pendingDraw, byId, prospect?.id)
    : undefined;
  // A wait that cannot be rebuilt is dropped: the user nominates again.
  if (!saved.outcome && !pendingDraw) return null;
  return {
    outcome: saved.outcome,
    prospect,
    beforePicks: draft.picks.slice(0, saved.pickCount),
    beforeBids: draft.bids.slice(0, saved.bidCount),
    beforeProspects: saved.prospectIds
      .map((id) => byId.get(id))
      .filter((player): player is Player => Boolean(player)),
    beforeRound: saved.round,
    ...(pendingDraw ? { pendingDraw } : {}),
  };
}

function pendingDrawFromSnapshot(
  saved: DraftPendingDrawSnapshot,
  byId: ReadonlyMap<string, Player>,
  prospectId: string | undefined,
): PendingDraw | undefined {
  const picks: DraftPick[] = [];
  for (const pick of saved.picks) {
    const player = byId.get(pick.id);
    if (!player) return undefined;
    picks.push({ ...player, teamKey: pick.teamKey, round: 1 });
  }
  const bidders = prospectId ? (saved.bids[prospectId] ?? []) : [];
  if (bidders.length < 2) return undefined;
  return {
    wave: saved.wave,
    result: { picks, unresolvedTeams: [...saved.unresolvedTeams], bids: saved.bids },
    bidders,
  };
}

/** The pending wave as a save keeps it (the picks by id: the class holds the players). */
function pendingDrawSnapshot(pending: PendingDraw): DraftPendingDrawSnapshot {
  return {
    wave: pending.wave,
    picks: pending.result.picks.map((pick) => ({ id: pick.id, teamKey: pick.teamKey })),
    unresolvedTeams: [...pending.result.unresolvedTeams],
    bids: pending.result.bids,
  };
}

export function DraftScreen({
  teams,
  playerTeam,
  order,
  onComplete,
  onSelectPlayer,
  narrativeYear,
  clubFacilities,
  difficulty,
  resume = null,
  onProgress,
}: {
  teams: Teams;
  playerTeam: TeamKey;
  order: TeamKey[];
  onComplete(teams: Teams, picks: DraftPick[], events: NarrativeEvent[]): void;
  onSelectPlayer(player: Player): void;
  narrativeYear?: number;
  clubFacilities?: ClubFacilitiesMap;
  /** The user's 難易度: it shifts how well the user's own scouts read the class. */
  difficulty?: Difficulty;
  /** The draft as saved after its last pick; it resumes there with the same class and
   * lotteries instead of drawing new ones. */
  resume?: DraftProgressSnapshot | null;
  /** Called after every change worth saving (the class, each pick, each lottery). */
  onProgress?(snapshot: DraftProgressSnapshot): void;
}) {
  const { reduceEffects } = useSettings();
  const draftYear = narrativeYear ?? 2026;
  const normalizedFacilities = normalizeClubFacilitiesMap(clubFacilities, teams);
  const scoutingByTeam: Record<TeamKey, number> = Object.fromEntries(
    ([...CENTRAL, ...PACIFIC] as TeamKey[]).map((tk) => [
      tk,
      tk === playerTeam
        ? userScoutingAtDifficulty(
            effectiveScoutingPower(teams[tk], normalizedFacilities[tk]),
            difficulty,
          )
        : effectiveScoutingPower(teams[tk], normalizedFacilities[tk]),
    ]),
  ) as Record<TeamKey, number>;
  const userScoutingPower = scoutingByTeam[playerTeam];
  const userScoutRank = scoutingRankLabel(userScoutingPower);

  const [round, setRound] = useState(resume?.round ?? 1);
  const [initialProspects] = useState<Player[]>(
    () => resume?.initialProspects ?? generateDraftProspects(),
  );
  const [prospects, setProspects] = useState<Player[]>(
    () => resume?.prospects ?? [...initialProspects],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picks, setPicks] = useState<DraftPick[]>(resume?.picks ?? []);
  const [pendingFirstRoundTeams, setPendingFirstRoundTeams] = useState<TeamKey[]>(
    () => resume?.pendingFirstRoundTeams ?? [...order],
  );
  // First-round nominations so far, wave by wave, and the latest result of the user's own.
  const [bids, setBids] = useState<FirstRoundBid[]>(resume?.bids ?? []);
  const [waves, setWaves] = useState(resume?.waves ?? 0);
  const [lottery, setLottery] = useState<LotteryOutcome | null>(resume?.lottery ?? null);
  // A lottery still to be drawn when the draft was saved is drawn again on resume.
  const [ceremony, setCeremony] = useState<DraftCeremony | null>(() =>
    resume?.ceremony ? ceremonyFromSnapshot(resume.ceremony, resume) : null,
  );
  // 8b スカウト派遣: visits made this draft, per prospect.
  const [scoutVisits, setScoutVisits] = useState<Record<string, number>>(
    () => resume?.scoutVisits ?? {},
  );
  const [firstRoundMessage, setFirstRoundMessage] = useState('');
  // Every pick made: shown as the class summary until the user moves on to the season.
  const [finished, setFinished] = useState<DraftPick[] | null>(resume?.finished ?? null);
  /** The pick being announced on the hall's screen (DraftPickReveal); `seq` keys each one. */
  const [reveal, setReveal] = useState<{ player: Player; round: number; seq: number } | null>(null);
  const clearReveal = useCallback(() => setReveal(null), []);
  const announce = (player: Player, pickRound: number) => {
    if (reduceEffects) return;
    setReveal((current) => ({ player, round: pickRound, seq: (current?.seq ?? 0) + 1 }));
  };
  useEffect(() => {
    onProgress?.({
      round,
      order,
      initialProspects,
      prospects,
      picks,
      pendingFirstRoundTeams,
      bids,
      waves,
      lottery,
      finished,
      ceremony: ceremony
        ? {
            outcome: ceremony.outcome,
            prospectId: ceremony.prospect?.id ?? null,
            pickCount: ceremony.beforePicks.length,
            bidCount: ceremony.beforeBids.length,
            prospectIds: ceremony.beforeProspects.map((player) => player.id),
            round: ceremony.beforeRound,
            ...(ceremony.pendingDraw
              ? { pendingDraw: pendingDrawSnapshot(ceremony.pendingDraw) }
              : {}),
          }
        : null,
      ...(Object.keys(scoutVisits).length ? { scoutVisits } : {}),
    });
  }, [
    ceremony,
    scoutVisits,
    onProgress,
    round,
    order,
    initialProspects,
    prospects,
    picks,
    pendingFirstRoundTeams,
    bids,
    waves,
    lottery,
    finished,
  ]);
  // The side panels sit beside the prospects on wide screens; on a phone they fall below a
  // long list, so they start collapsed there.
  const [wide] = useState(() => !window.matchMedia?.('(max-width: 760px)').matches);
  const selected = prospects.find((player) => player.id === selectedId) ?? null;

  const complete = (finalPicks: DraftPick[]) => {
    const events: NarrativeEvent[] = [];
    const context: NarrativeEventContext | undefined =
      narrativeYear == null
        ? undefined
        : {
            year: narrativeYear,
            date: `${narrativeYear}年オフ`,
            emit: (event) => events.push(event),
          };
    const adapted = applyProEntryAdaptation(finalPicks, draftYear);
    onComplete(
      applyDraftPicks(teams, adapted.picks, context, initialProspects),
      adapted.picks,
      events,
    );
  };

  const finish = (progress: DraftProgress) => {
    setProspects(progress.prospects);
    setPicks(progress.picks);
    setSelectedId(null);
    setFinished(progress.picks);
  };

  /**
   * Puts one first-round wave into the draft: its picks and bids, the result of the user's
   * nomination (with the lottery box drawn, if there was one), and, when the user's club has
   * its first-round pick, the CPU waves after it and the user's turn in round 2.
   */
  const settleFirstRoundWave = (
    result: FirstRoundWaveResult,
    wave: number,
    nominated: Player,
    draw: LotteryDraw | undefined,
    showCeremony: boolean,
  ) => {
    const beforePicks = picks;
    const beforeBids = bids;
    const beforeProspects = prospects;
    let draftTeams = applyDraftPicks(applyDraftPicks(teams, picks), result.picks);
    let nextWave = wave;
    const nextBids = [...bids, ...firstRoundBids(result, wave)];
    const drawn = userLotteryOutcome(nextBids, playerTeam, wave);
    const outcome = drawn && draw ? { ...drawn, draw } : drawn;
    let nextPicks = [...picks, ...result.picks];
    const wonIds = new Set(result.picks.map((pick) => pick.id));
    let remaining = prospects.filter((prospect) => !wonIds.has(prospect.id));
    let pending = result.unresolvedTeams;
    const userWon = result.picks.some((pick) => pick.teamKey === playerTeam);
    setLottery(outcome);
    setFirstRoundMessage(outcome ? '' : '指名を確定できませんでした。候補を選び直してください。');
    if (outcome?.contested && showCeremony) {
      setCeremony({
        outcome,
        prospect: nominated,
        beforePicks,
        beforeBids,
        beforeProspects,
        beforeRound: 1,
      });
    } else {
      setCeremony(null);
      if (outcome?.won) {
        sound.play('stamp');
        announce(nominated, 1);
      }
    }
    if (!userWon) {
      setProspects(remaining);
      setPicks(nextPicks);
      setBids(nextBids);
      setWaves(wave);
      setPendingFirstRoundTeams(pending);
      setSelectedId(null);
      return;
    }

    while (pending.length) {
      const cpuWave = resolveFirstRoundWave(draftTeams, remaining, pending, null, null, {
        scoutingByTeam,
        year: draftYear,
      });
      if (!cpuWave.picks.length) break;
      nextWave += 1;
      nextBids.push(...firstRoundBids(cpuWave, nextWave));
      nextPicks = [...nextPicks, ...cpuWave.picks];
      draftTeams = applyDraftPicks(draftTeams, cpuWave.picks);
      const cpuWonIds = new Set(cpuWave.picks.map((pick) => pick.id));
      remaining = remaining.filter((prospect) => !cpuWonIds.has(prospect.id));
      pending = cpuWave.unresolvedTeams;
    }

    const prepared = prepareUserTurn(
      { teams: draftTeams, prospects: remaining, picks: nextPicks },
      order,
      playerTeam,
      2,
      scoutingByTeam,
      draftYear,
    );
    setProspects(prepared.prospects);
    setPicks(prepared.picks);
    setBids(nextBids);
    setWaves(nextWave);
    setPendingFirstRoundTeams([]);
    setSelectedId(null);
    setRound(2);
  };

  /** Draws the user's lot with `envelope` and puts the wave into the draft. */
  const drawAndSettle = (
    pendingDraw: PendingDraw,
    nominated: Player,
    envelope: number,
    showCeremony: boolean,
  ) => {
    const key = lotteryKey(draftYear, pendingDraw.wave, nominated.id);
    const draw = drawLotteryEnvelope(pendingDraw.bidders, playerTeam, envelope, key);
    settleFirstRoundWave(
      withLotteryWinner(pendingDraw.result, nominated.id, draw.winner),
      pendingDraw.wave,
      nominated,
      draw,
      showCeremony,
    );
  };

  const makePick = () => {
    if (!selected) return;
    sound.unlock();
    if (round === 1) {
      const wave = waves + 1;
      const result = resolveFirstRoundWave(
        applyDraftPicks(teams, picks),
        [...prospects],
        pendingFirstRoundTeams,
        playerTeam,
        selected,
        { scoutingByTeam, year: draftYear },
      );
      const bidders = result.bids[selected.id] ?? [];
      // A contested nomination: the user's lot is decided by the envelope the user draws.
      if (bidders.length > 1 && bidders.includes(playerTeam)) {
        if (reduceEffects) {
          const key = lotteryKey(draftYear, wave, selected.id);
          drawAndSettle(
            { wave, result, bidders },
            selected,
            automaticEnvelope(bidders, key),
            false,
          );
          return;
        }
        setCeremony({
          outcome: null,
          prospect: selected,
          beforePicks: picks,
          beforeBids: bids,
          beforeProspects: prospects,
          beforeRound: 1,
          pendingDraw: { wave, result, bidders },
        });
        return;
      }
      settleFirstRoundWave(result, wave, selected, undefined, false);
      return;
    }

    sound.play('chime');
    announce(selected, round);

    const draftTeams = applyDraftPicks(teams, picks);
    const userPick: DraftPick = { ...selected, teamKey: playerTeam, round };
    let progress: DraftProgress = {
      teams: applyDraftPicks(draftTeams, [userPick]),
      prospects: prospects.filter((prospect) => prospect.id !== selected.id),
      picks: [...picks, userPick],
    };
    const roundOrder = draftRoundOrder(order, round);
    const userIndex = roundOrder.indexOf(playerTeam);
    progress = runSequentialCpuPicks(
      progress,
      roundOrder.slice(userIndex + 1),
      round,
      null,
      scoutingByTeam,
      draftYear,
    );
    setLottery(null);
    if (round >= DRAFT_ROUNDS) {
      finish(progress);
      return;
    }
    const nextRound = round + 1;
    progress = prepareUserTurn(progress, order, playerTeam, nextRound, scoutingByTeam, draftYear);
    setProspects(progress.prospects);
    setPicks(progress.picks);
    setSelectedId(null);
    setRound(nextRound);
  };

  const autoFinish = () => {
    let remaining = [...prospects];
    let nextPicks = [...picks];
    let draftTeams = applyDraftPicks(teams, nextPicks);
    let currentRound = round;
    const nextBids = [...bids];
    let wave = waves;
    if (currentRound === 1) {
      let pending = [...pendingFirstRoundTeams];
      while (pending.length) {
        const userChoice = pending.includes(playerTeam)
          ? (automaticPick(
              draftTeams,
              playerTeam,
              remaining,
              playerTeam,
              1,
              scoutingByTeam,
              draftYear,
            ) ?? null)
          : null;
        const result = resolveFirstRoundWave(
          draftTeams,
          remaining,
          pending,
          playerTeam,
          userChoice,
          { scoutingByTeam, year: draftYear },
        );
        if (!result.picks.length) break;
        wave += 1;
        nextBids.push(...firstRoundBids(result, wave));
        nextPicks = [...nextPicks, ...result.picks];
        draftTeams = applyDraftPicks(draftTeams, result.picks);
        const wonIds = new Set(result.picks.map((pick) => pick.id));
        remaining = remaining.filter((prospect) => !wonIds.has(prospect.id));
        pending = result.unresolvedTeams;
      }
      currentRound = 2;
    } else {
      const roundOrder = draftRoundOrder(order, currentRound);
      const userIndex = roundOrder.indexOf(playerTeam);
      const current = runSequentialCpuPicks(
        { teams: draftTeams, prospects: remaining, picks: nextPicks },
        roundOrder.slice(Math.max(0, userIndex)),
        currentRound,
        playerTeam,
        scoutingByTeam,
        draftYear,
      );
      draftTeams = current.teams;
      remaining = current.prospects;
      nextPicks = current.picks;
      currentRound += 1;
    }
    for (; currentRound <= DRAFT_ROUNDS; currentRound += 1) {
      for (const teamKey of draftRoundOrder(order, currentRound)) {
        if (!remaining.length) break;
        const cpuSelected = automaticPick(
          draftTeams,
          teamKey,
          remaining,
          playerTeam,
          currentRound,
          scoutingByTeam,
          draftYear,
        );
        if (!cpuSelected) continue;
        const pick: DraftPick = { ...cpuSelected, teamKey, round: currentRound };
        nextPicks.push(pick);
        draftTeams = applyDraftPicks(draftTeams, [pick]);
        remaining = remaining.filter((player) => player.id !== cpuSelected.id);
      }
    }
    setBids(nextBids);
    setWaves(wave);
    setLottery(null);
    setFirstRoundMessage('');
    setPendingFirstRoundTeams([]);
    setRound(DRAFT_ROUNDS);
    finish({ teams: draftTeams, prospects: remaining, picks: nextPicks });
  };

  const shownPicks = ceremony ? ceremony.beforePicks : picks;
  const shownBids = ceremony ? ceremony.beforeBids : bids;
  const shownProspects = ceremony ? ceremony.beforeProspects : prospects;
  const shownRound = ceremony ? ceremony.beforeRound : round;
  const userPicks = shownPicks.filter((pick) => pick.teamKey === playerTeam);
  const accent = TINFO[playerTeam].c;
  const poolOverview = describeDraftPoolOverview(initialProspects, draftYear);
  const board = (
    <DraftBoard
      picks={shownPicks}
      order={order}
      bids={shownBids}
      currentRound={finished ? 1 : latestRound(shownPicks)}
      playerTeam={playerTeam}
      onSelectPlayer={onSelectPlayer}
    />
  );
  return (
    <section
      aria-labelledby="draft-title"
      className="draft-screen"
      style={{ '--draft-team-color': accent } as CSSProperties}
    >
      <div className="draft-hero">
        <div>
          <h2 id="draft-title" className="draft-hero__title">
            ドラフト会議
          </h2>
          <div className="draft-hero__round">
            {finished
              ? `全${DRAFT_ROUNDS}巡の指名が終わりました`
              : shownRound === 1
                ? '第1巡 入札・競合抽選'
                : `第${shownRound}巡指名`}
          </div>
          <div className="draft-scout-power-banner">
            <span
              className={`scout-rank-badge scout-rank-badge--${userScoutRank.rank.toLowerCase()}`}
            >
              自球団スカウト力 {userScoutingPower}（{userScoutRank.rank}評価）
            </span>
            <span>
              {userScoutRank.label}・各球団の調査力に応じて能力・将来性の見立てが分かれます
            </span>
          </div>
        </div>
        {!finished && (
          <div className="draft-hero__auto">
            <Button
              onClick={autoFinish}
              color="var(--color-surface-muted)"
              ariaLabel="以降を自動指名（自球団スカウト評価と補強ポイントから指名）"
            >
              以降を自動指名
            </Button>
            <span className="draft-hero__auto-note">
              <span>自球団スカウトの推定評価と将来性から指名します。</span>
              <span>手薄な守備位置の選手は少し優先します。</span>
            </span>
          </div>
        )}
      </div>
      {!finished && (
        <div className="prose-draft-pool-overview" aria-label="チーフスカウト候補総括">
          <span className="prose-draft-pool-overview__badge">{poolOverview.badge}</span>
          <p className="prose-draft-pool-overview__text">{poolOverview.summary}</p>
        </div>
      )}
      {lottery && !finished && !ceremony && (
        <LotteryBanner key={`${lottery.wave}`} outcome={lottery} year={draftYear} />
      )}
      {firstRoundMessage && !finished && (
        <div className="draft-message" role="status">
          {firstRoundMessage}
        </div>
      )}
      {finished ? (
        <div className="draft-finished">
          <DraftClassSummary
            picks={finished}
            playerTeam={playerTeam}
            accent={accent}
            onSelectPlayer={onSelectPlayer}
            onConfirm={() => complete(finished)}
          />
          <section className="card draft-board-card" aria-label="指名一覧">
            <SectionTitle>指名一覧</SectionTitle>
            {board}
          </section>
        </div>
      ) : (
        <div className="draft-layout">
          <ProspectPanel
            prospects={shownProspects}
            pool={initialProspects}
            round={shownRound}
            narrativeYear={narrativeYear}
            playerTeam={playerTeam}
            scoutingPower={userScoutingPower}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onPick={makePick}
            onDetail={onSelectPlayer}
            accent={accent}
            scoutVisits={scoutVisits}
            onScout={(playerId) => setScoutVisits((visits) => withScoutVisit(visits, playerId))}
          />
          <div className="draft-side">
            <DraftSidePanel label={`指名済み（${userPicks.length}人）`} defaultOpen={wide}>
              {userPicks.length ? (
                <ol className="draft-picked__list">
                  {userPicks.map((pick) => (
                    <li key={`${pick.round}-${pick.id}`} className="draft-picked__item">
                      {pick.round}巡 {pick.name}
                    </li>
                  ))}
                </ol>
              ) : (
                <EmptyState>まだ指名していません。</EmptyState>
              )}
            </DraftSidePanel>
            <DraftSidePanel label="指名一覧" defaultOpen={wide}>
              {board}
            </DraftSidePanel>
          </div>
        </div>
      )}
      <PastDraftsPanel />
      {reveal && (
        <DraftPickReveal
          key={reveal.seq}
          player={reveal.player}
          round={reveal.round}
          team={playerTeam}
          onDone={clearReveal}
        />
      )}
      {ceremony && (
        <DraftLotteryModal
          key={`ceremony-${ceremony.pendingDraw?.wave ?? ceremony.outcome?.wave ?? 0}`}
          outcome={ceremony.outcome}
          bidders={ceremony.pendingDraw?.bidders ?? ceremony.outcome?.bidders ?? []}
          wave={ceremony.pendingDraw?.wave ?? ceremony.outcome?.wave ?? 1}
          prospect={ceremony.prospect}
          scouting={
            ceremony.prospect
              ? scoutProspectForClub(
                  ceremony.prospect,
                  playerTeam,
                  userScoutingPower,
                  draftYear,
                  undefined,
                  scoutVisits[ceremony.prospect.id] ?? 0,
                )
              : null
          }
          playerTeam={playerTeam}
          onDraw={(envelope) => {
            if (ceremony.pendingDraw && ceremony.prospect)
              drawAndSettle(ceremony.pendingDraw, ceremony.prospect, envelope, true);
          }}
          onClose={() => {
            // Closed before an envelope was drawn: one is drawn for the user.
            if (ceremony.pendingDraw && ceremony.prospect) {
              const key = lotteryKey(draftYear, ceremony.pendingDraw.wave, ceremony.prospect.id);
              drawAndSettle(
                ceremony.pendingDraw,
                ceremony.prospect,
                automaticEnvelope(ceremony.pendingDraw.bidders, key),
                false,
              );
              return;
            }
            setCeremony(null);
          }}
        />
      )}
    </section>
  );
}
