import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  calcOVR,
  CLOSER_SLOT_COUNT,
  resolveCloserOrder,
  strategicPitcherPlan,
  teamStrategyFor,
} from '../../../engine';
import { describePitchingStaffIdentity } from '../../../presentation/prose';
import type { AccumulatedStats, Player, Team } from '../../../engine';
import { useGameState } from '../../../state/gameState';
import type { PitcherPlan } from '../../../state/storage';
import { Button, Card, SectionTitle } from '../../ui';
import { BullpenBoard } from '../../widgets/BullpenBoard';
import { BullpenPickerSheet } from '../../widgets/BullpenPickerSheet';
import { reorderIds } from '../../widgets/dragUtils';
import { nextGameDate } from '../../widgets/playerLines';
import { RotationCandidatesList } from '../../widgets/RotationCandidatesList';
import { RotationOrderList } from '../../widgets/RotationOrderList';
import { RotationSwapSheet } from '../../widgets/RotationSwapSheet';
import { TacticsCard } from '../../widgets/TacticsCard';

interface EditorState {
  rotationIds: string[];
  candidateIds: string[];
  closerIds: string[];
  rotationAutomatic: boolean;
  closerAutomatic: boolean;
}

function starterReadiness(pitcher: Player): number {
  if (pitcher.activeRoster === false) return 0;
  if ((pitcher.injuryDays ?? 0) > 0) return 1;
  return 2;
}

function orderedIds(players: Player[], preferredIds: string[]): string[] {
  const byId = new Map(players.map((player) => [player.id, player]));
  const output: string[] = [];
  const used = new Set<string>();
  for (const id of preferredIds) {
    if (!byId.has(id) || used.has(id)) continue;
    used.add(id);
    output.push(id);
  }
  for (const player of players) {
    if (!used.has(player.id)) output.push(player.id);
  }
  return output;
}

export function rotationSlotCount(team: Team): number {
  return Math.max(1, team.rotSize || 6);
}

function createEditorState(team: Team, plan: PitcherPlan): EditorState {
  const starters = team.pitchers
    .filter((pitcher) => pitcher.role === '先発')
    .sort(
      (first, second) =>
        starterReadiness(second) - starterReadiness(first) || calcOVR(second) - calcOVR(first),
    );
  const startersById = new Map(starters.map((pitcher) => [pitcher.id, pitcher]));
  // Closers/candidates only ever surface 一軍 pitchers as new picks; a 二軍
  // pitcher already holding a rotation slot stays put (badged), matching the
  // lineup editor's bench behavior. The closer order covers the whole bullpen: the first
  // CLOSER_SLOT_COUNT arms close, whatever role each is listed in.
  const closers = resolveCloserOrder(team, plan.closerPriority).filter(
    (pitcher) => pitcher.activeRoster !== false,
  );
  // The rotation itself holds only rotSize slots (engine slices to the same
  // count in resolveStarterRotation); the rest of the 先発 staff becomes the
  // candidate pool. Old saves that stored every starter migrate by slicing.
  const orderedStarterIds = orderedIds(starters, plan.rotationOrder);
  const slotCount = rotationSlotCount(team);
  return {
    rotationIds: orderedStarterIds.slice(0, slotCount),
    candidateIds: orderedStarterIds
      .slice(slotCount)
      .filter((id) => startersById.get(id)?.activeRoster !== false),
    closerIds: closers.map((pitcher) => pitcher.id),
    rotationAutomatic: plan.rotationOrder.length === 0,
    closerAutomatic: plan.closerPriority.length === 0,
  };
}

function planFromEditor(editor: EditorState): PitcherPlan {
  return {
    rotationOrder: editor.rotationAutomatic ? [] : editor.rotationIds,
    closerPriority: editor.closerAutomatic ? [] : editor.closerIds,
  };
}

function planSignature(plan: PitcherPlan): string {
  return JSON.stringify(plan);
}

function playersFromIds(ids: string[], pitchers: Player[]): Player[] {
  const byId = new Map(pitchers.map((pitcher) => [pitcher.id, pitcher]));
  return ids.map((id) => byId.get(id)).filter((pitcher): pitcher is Player => Boolean(pitcher));
}

function RotationEditor({
  team,
  plan,
  onCommit,
  onSelectPlayer,
  onDirtyChange,
  seasonStats = {},
  statsSource = {},
  seasonYear = 2026,
  restDate = null,
}: {
  team: Team;
  plan: PitcherPlan;
  /** This season's league totals, which the AI weighs for usage. */
  seasonStats?: AccumulatedStats;
  /** The club's own season stats, for the line under each pitcher. */
  statsSource?: AccumulatedStats;
  seasonYear?: number;
  /** The next game's date: who can pitch in it, and days of rest. */
  restDate?: string | null;
  onCommit(plan: PitcherPlan): void;
  onSelectPlayer(player: Player): void;
  onDirtyChange(dirty: boolean): void;
}) {
  const [editor, setEditor] = useState<EditorState>(() => createEditorState(team, plan));
  // Signature comes from the normalized editor state, not the raw saved plan:
  // old saves stored every starter, and comparing against the sliced rotation
  // would flag a phantom "unsaved change" on load.
  const [savedSignature, setSavedSignature] = useState(() =>
    planSignature(planFromEditor(createEditorState(team, plan))),
  );
  const [selectedCloserIndex, setSelectedCloserIndex] = useState<number | null>(null);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  const currentPlan = planFromEditor(editor);
  const signature = planSignature(currentPlan);
  const dirty = signature !== savedSignature;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Keep a clean editor synchronized when games/seasons advance or roster registration changes.
  useEffect(() => {
    if (dirtyRef.current) return;
    const next = createEditorState(team, plan);
    setEditor(next);
    setSavedSignature(planSignature(planFromEditor(next)));
  }, [team, plan]);

  const rotationPitchers = useMemo(
    () => playersFromIds(editor.rotationIds, team.pitchers),
    [editor.rotationIds, team.pitchers],
  );
  const candidatePitchers = useMemo(
    () => playersFromIds(editor.candidateIds, team.pitchers),
    [editor.candidateIds, team.pitchers],
  );
  const promotingPitcher = useMemo(
    () =>
      promotingId
        ? (candidatePitchers.find((pitcher) => pitcher.id === promotingId) ?? null)
        : null,
    [candidatePitchers, promotingId],
  );
  const closerPitchers = useMemo(
    () => playersFromIds(editor.closerIds, team.pitchers),
    [editor.closerIds, team.pitchers],
  );
  const closerSlots = useMemo(() => closerPitchers.slice(0, CLOSER_SLOT_COUNT), [closerPitchers]);
  const relievers = useMemo(
    () =>
      closerPitchers
        .slice(CLOSER_SLOT_COUNT)
        .sort((first, second) => calcOVR(second) - calcOVR(first)),
    [closerPitchers],
  );
  const staffIdentity = useMemo(
    () =>
      describePitchingStaffIdentity(
        rotationPitchers,
        closerSlots,
        relievers,
        team.key,
        statsSource,
        seasonYear,
      ),
    [rotationPitchers, closerSlots, relievers, team.key, statsSource, seasonYear],
  );

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(
    () => () => {
      onDirtyChange(false);
    },
    [onDirtyChange],
  );

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  const moveStarter = (index: number, direction: -1 | 1) => {
    setEditor((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.rotationIds.length) return current;
      const rotationIds = [...current.rotationIds];
      [rotationIds[index], rotationIds[target]] = [
        rotationIds[target] as string,
        rotationIds[index] as string,
      ];
      return { ...current, rotationIds, rotationAutomatic: false };
    });
    setStatus('変更はまだ保存されていません。');
  };

  const reorderStarters = useCallback((activeId: string, overId: string) => {
    setEditor((current) => ({
      ...current,
      rotationIds: reorderIds(current.rotationIds, activeId, overId),
      rotationAutomatic: false,
    }));
    setStatus('先発順を入れ替えました。変更はまだ保存されていません。');
  }, []);

  const promoteCandidate = (slotIndex: number) => {
    const candidateId = promotingId;
    if (!candidateId) return;
    setEditor((current) => {
      if (slotIndex < 0 || slotIndex >= current.rotationIds.length) return current;
      if (!current.candidateIds.includes(candidateId)) return current;
      const rotationIds = [...current.rotationIds];
      const displacedId = rotationIds[slotIndex] as string;
      rotationIds[slotIndex] = candidateId;
      const pitcherById = new Map(team.pitchers.map((pitcher) => [pitcher.id, pitcher]));
      const overallById = new Map(team.pitchers.map((pitcher) => [pitcher.id, calcOVR(pitcher)]));
      const displacedActive = pitcherById.get(displacedId)?.activeRoster !== false;
      const candidateIds = [
        ...current.candidateIds.filter((id) => id !== candidateId),
        ...(displacedActive ? [displacedId] : []),
      ].sort((first, second) => (overallById.get(second) ?? 0) - (overallById.get(first) ?? 0));
      return { ...current, rotationIds, candidateIds, rotationAutomatic: false };
    });
    setPromotingId(null);
    setStatus('ローテーションを入れ替えました。変更はまだ保存されていません。');
  };

  const selectCloser = (pitcher: Player) => {
    if (selectedCloserIndex === null) return;
    setEditor((current) => {
      const currentIndex = current.closerIds.indexOf(pitcher.id);
      if (currentIndex < 0 || currentIndex === selectedCloserIndex) {
        return { ...current, closerAutomatic: false };
      }
      const closerIds = [...current.closerIds];
      [closerIds[selectedCloserIndex], closerIds[currentIndex]] = [
        closerIds[currentIndex] as string,
        closerIds[selectedCloserIndex] as string,
      ];
      return { ...current, closerIds, closerAutomatic: false };
    });
    setSelectedCloserIndex(null);
    setStatus('変更はまだ保存されていません。');
  };

  const savePlan = () => {
    onCommit(currentPlan);
    setSavedSignature(signature);
    setStatus('✓ 投手編成を保存しました。');
  };

  const discardChanges = () => {
    const next = createEditorState(team, plan);
    setEditor(next);
    setSavedSignature(planSignature(planFromEditor(next)));
    setSelectedCloserIndex(null);
    setPromotingId(null);
    setStatus('変更を破棄しました。');
  };

  const applyAiPlan = () => {
    const suggested = strategicPitcherPlan(team, teamStrategyFor(team.key), seasonStats);
    const next = createEditorState(team, {
      rotationOrder: suggested.rotationOrder,
      closerPriority: suggested.closerPriority,
    });
    setEditor(next);
    setSelectedCloserIndex(null);
    setPromotingId(null);
    setStatus('AIの投手編成を反映しました。保存するまで確定しません。');
  };

  const restoreAutomatic = () => {
    const next = createEditorState(team, { rotationOrder: [], closerPriority: [] });
    setEditor(next);
    setSelectedCloserIndex(null);
    setPromotingId(null);
    setStatus('自動選出へ戻しました。保存するまで確定しません。');
  };

  return (
    <div className="stack">
      <Card ariaLabel="投手編成の操作">
        <div className="editor-toolbar">
          <div>
            <SectionTitle>投手起用の編集</SectionTitle>
            <div className="editor-toolbar__lead">
              ローテーションは{rotationSlotCount(team)}
              枠。先発順はドラッグまたは矢印、候補からの入れ替えは「昇格」、抑えは枠のタップで変更します。
            </div>
          </div>
          <div className="editor-toolbar__actions">
            <Button onClick={applyAiPlan} ariaLabel="AIの判断で先発と抑えの順を編成">
              AIで投手陣を編成
            </Button>
            <Button
              onClick={restoreAutomatic}
              color="var(--color-surface-muted)"
              ariaLabel="先発と抑えを試合ごとのAI判断に任せる"
            >
              AIに任せる（固定しない）
            </Button>
            <Button
              onClick={discardChanges}
              color="var(--color-surface-muted)"
              disabled={!dirty}
              ariaLabel="未保存の投手編成変更を破棄"
            >
              変更を破棄
            </Button>
            <Button onClick={savePlan} disabled={!dirty} ariaLabel="編集した投手編成を保存">
              投手編成を保存
            </Button>
          </div>
        </div>
        <div
          className={`inline-status editor-status${dirty ? ' editor-status--dirty' : ''}`}
          role="status"
          aria-live="polite"
        >
          {status || (dirty ? '未保存の変更があります。' : '保存済みです。')}
        </div>
        <div className="editor-toolbar__mode">
          {editor.rotationAutomatic ? '先発: 試合ごとにAIが判断' : '先発: 指定順を使用'} /{' '}
          {editor.closerAutomatic ? '抑え: 試合ごとにAIが判断' : '抑え: 指定優先順を使用'} / 中継ぎ:
          疲労と能力からAIが判断
        </div>
      </Card>

      <div className="prose-staff-banner" aria-label="投手コーチ陣容診断">
        <span className="prose-staff-banner__badge">{staffIdentity.badge}</span>
        <p className="prose-staff-banner__text">{staffIdentity.commentary}</p>
      </div>

      <div className="pitching-columns">
        <div className="stack">
          <RotationOrderList
            pitchers={rotationPitchers}
            slotCount={rotationSlotCount(team)}
            statsSource={statsSource}
            restDate={restDate}
            onMove={moveStarter}
            onReorder={reorderStarters}
            onSelectPlayer={onSelectPlayer}
          />
          <RotationCandidatesList
            pitchers={candidatePitchers}
            statsSource={statsSource}
            restDate={restDate}
            onPromote={(pitcher) => setPromotingId(pitcher.id)}
            onSelectPlayer={onSelectPlayer}
          />
        </div>
        <BullpenBoard
          closers={closerSlots}
          relievers={relievers}
          statsSource={statsSource}
          restDate={restDate}
          onSelectCloserSlot={setSelectedCloserIndex}
          onSelectPlayer={onSelectPlayer}
        />
      </div>

      {selectedCloserIndex !== null && closerPitchers[selectedCloserIndex] && (
        <BullpenPickerSheet
          targetIndex={selectedCloserIndex}
          closers={closerPitchers}
          statsSource={statsSource}
          restDate={restDate}
          onSelect={selectCloser}
          onClose={() => setSelectedCloserIndex(null)}
        />
      )}

      {promotingPitcher && (
        <RotationSwapSheet
          candidate={promotingPitcher}
          rotation={rotationPitchers}
          statsSource={statsSource}
          onSwap={promoteCandidate}
          onClose={() => setPromotingId(null)}
        />
      )}
    </div>
  );
}

export function RotationTab({ onDirtyChange }: { onDirtyChange(dirty: boolean): void }) {
  const game = useGameState();
  if (!game.teams || !game.playerTeam) return null;
  return (
    <div className="stack">
      <RotationEditor
        team={game.teams[game.playerTeam]}
        plan={game.pitcherPlan}
        onCommit={game.setPitcherPlan}
        seasonStats={game.leagueAccumulated}
        statsSource={game.accumulated}
        seasonYear={game.season.year}
        restDate={nextGameDate(game.season.schedule, game.playerTeam)}
        onSelectPlayer={game.selectPlayer}
        onDirtyChange={onDirtyChange}
      />
      <TacticsCard scope="pitching" />
    </div>
  );
}
