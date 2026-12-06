import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { FOREIGN_PLAYER_BALANCE } from '../../../data';
import {
  calcOVR,
  effectiveOVR,
  isForeignPlayer,
  recommendedLineup,
  resolveLineupPlan,
} from '../../../engine';
import { describeLineupIdentity } from '../../../presentation/prose';
import type { AccumulatedStats, Player, Team } from '../../../engine';
import type { FieldPosition } from '../../../presentation/prose';
import { useGameState } from '../../../state/gameState';
import { Button, Card, SectionTitle } from '../../ui';
import { BattingOrderList } from '../../widgets/BattingOrderList';
import { BenchPanel } from '../../widgets/BenchPanel';
import { reorderIds, swapRecordValues } from '../../widgets/dragUtils';
import {
  FIELD_SLOT_ORDER,
  FieldDiagram,
  LINEUP_SLOT_ORDER,
  type LineupAssignments,
  type LineupSlot,
} from '../../widgets/FieldDiagram';
import { nextGameDate } from '../../widgets/playerLines';
import { PositionPickerSheet } from '../../widgets/PositionPickerSheet';
import { TacticsCard } from '../../widgets/TacticsCard';

interface EditorState {
  assignments: LineupAssignments;
  orderIds: string[];
}

function emptyAssignments(): LineupAssignments {
  return Object.fromEntries(LINEUP_SLOT_ORDER.map((slot) => [slot, null])) as LineupAssignments;
}

function normalizeOrder(orderIds: string[], assignments: LineupAssignments): string[] {
  const selectedIds = LINEUP_SLOT_ORDER.map((slot) => assignments[slot]?.id).filter(
    (id): id is string => Boolean(id),
  );
  const selectedSet = new Set(selectedIds);
  const seen = new Set<string>();
  const normalized = orderIds.filter((id) => {
    if (!selectedSet.has(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  for (const id of selectedIds) {
    if (!seen.has(id)) {
      normalized.push(id);
      seen.add(id);
    }
  }
  return normalized.slice(0, 9);
}

function createEditorState(lineup: Player[], fielders: Player[]): EditorState {
  const assignments = emptyAssignments();
  const rosterById = new Map(fielders.map((player) => [player.id, player]));
  const savedPlayers = lineup
    .map<Player | null>((saved) => {
      const current = rosterById.get(saved.id);
      return current
        ? {
            ...current,
            _assignedPos: saved._isDH ? undefined : saved._assignedPos,
            _isDH: saved._isDH,
          }
        : null;
    })
    .filter((player): player is Player => player !== null);
  const used = new Set<string>();
  let foreignUsed = 0;
  // Auto-fill only pulls from the 一軍 roster; a saved slot referencing a
  // player since sent to 二軍 stays visible above (flagged, not dropped) so
  // the mismatch is legible instead of silently rewritten.
  const activeFielders = fielders.filter((player) => player.activeRoster !== false);
  const canAutoPick = (player: Player) =>
    !used.has(player.id) &&
    (!isForeignPlayer(player) || foreignUsed < FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit);

  for (const position of FIELD_SLOT_ORDER) {
    const savedAtPosition = savedPlayers.find(
      (player) => !used.has(player.id) && player._assignedPos === position,
    );
    const naturalAtPosition = savedPlayers.find(
      (player) => !used.has(player.id) && player.pos === position,
    );
    const bestAvailable =
      activeFielders
        .filter(canAutoPick)
        .sort(
          (first, second) => effectiveOVR(second, position) - effectiveOVR(first, position),
        )[0] ??
      activeFielders
        .filter((player) => !used.has(player.id))
        .sort((first, second) => effectiveOVR(second, position) - effectiveOVR(first, position))[0];
    const selected = savedAtPosition ?? naturalAtPosition ?? bestAvailable ?? null;
    assignments[position] = selected;
    if (selected) {
      used.add(selected.id);
      if (isForeignPlayer(selected)) foreignUsed += 1;
    }
  }

  const savedExtra =
    savedPlayers.find((player) => player._isDH && !used.has(player.id)) ??
    savedPlayers.find((player) => !used.has(player.id));
  const bestExtra =
    activeFielders
      .filter(canAutoPick)
      .sort((first, second) => calcOVR(second) - calcOVR(first))[0] ??
    activeFielders
      .filter((player) => !used.has(player.id))
      .sort((first, second) => calcOVR(second) - calcOVR(first))[0];
  assignments.extra = savedExtra ?? bestExtra ?? null;

  return {
    assignments,
    orderIds: normalizeOrder(
      savedPlayers.map((player) => player.id),
      assignments,
    ),
  };
}

function editorSignature(editor: EditorState): string {
  return JSON.stringify({
    slots: LINEUP_SLOT_ORDER.map((slot) => [slot, editor.assignments[slot]?.id ?? null]),
    order: editor.orderIds,
  });
}

function resolveLiveAssignments(
  assignments: LineupAssignments,
  fielders: readonly Player[],
): LineupAssignments {
  const byId = new Map(fielders.map((player) => [player.id, player]));
  return Object.fromEntries(
    LINEUP_SLOT_ORDER.map((slot) => {
      const assigned = assignments[slot];
      return [slot, assigned ? (byId.get(assigned.id) ?? assigned) : null];
    }),
  ) as LineupAssignments;
}

function selectedPlayers(editor: EditorState): Player[] {
  const byId = new Map<string, Player>(
    LINEUP_SLOT_ORDER.map((slot) => editor.assignments[slot])
      .filter((player): player is Player => player !== null)
      .map((player) => [player.id, player]),
  );
  return editor.orderIds
    .map((id) => byId.get(id))
    .filter((player): player is Player => player !== undefined);
}

function lineupFromEditor(editor: EditorState): Player[] {
  const assignedPositionById = new Map<string, FieldPosition>();
  for (const position of FIELD_SLOT_ORDER) {
    const player = editor.assignments[position];
    if (player) assignedPositionById.set(player.id, position);
  }
  const dhId = editor.assignments.extra?.id ?? null;
  const byId = new Map<string, Player>(
    LINEUP_SLOT_ORDER.map((slot) => editor.assignments[slot])
      .filter((player): player is Player => player !== null)
      .map((player) => [player.id, player]),
  );
  return editor.orderIds
    .map<Player | null>((id) => {
      const player = byId.get(id);
      if (!player) return null;
      const assignedPosition = assignedPositionById.get(id);
      const isDH = player.id === dhId;
      return {
        ...player,
        _assignedPos: isDH ? undefined : assignedPosition,
        _isDH: isDH ? true : undefined,
      };
    })
    .filter((player): player is Player => player !== null);
}

function LineupEditor({
  team,
  lineup,
  accumulated,
  seasonYear,
  restDate,
  onCommit,
  onSelectPlayer,
  onDirtyChange,
}: {
  team: Team;
  lineup: Player[];
  accumulated: AccumulatedStats;
  seasonYear: number;
  /** The next game's date, for 好調・不調 and 疲労 beside each player. */
  restDate: string | null;
  onCommit(lineup: Player[]): void;
  onSelectPlayer(player: Player): void;
  onDirtyChange(dirty: boolean): void;
}) {
  const [editor, setEditor] = useState<EditorState>(() => createEditorState(lineup, team.fielders));
  const [savedSignature, setSavedSignature] = useState(() => editorSignature(editor));
  const [selectedSlot, setSelectedSlot] = useState<LineupSlot | null>(null);
  const [armedBenchId, setArmedBenchId] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  const liveEditor = useMemo<EditorState>(
    () => ({
      assignments: resolveLiveAssignments(editor.assignments, team.fielders),
      orderIds: editor.orderIds,
    }),
    [editor.assignments, editor.orderIds, team.fielders],
  );
  const signature = editorSignature(liveEditor);
  const dirty = signature !== savedSignature;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Keep a clean editor synchronized when games advance, players get edited/demoted,
  // or multi-year simulation replaces the club's lineup while this tab is mounted.
  useEffect(() => {
    if (dirtyRef.current) return;
    const next = createEditorState(lineup, team.fielders);
    const nextSig = editorSignature(next);
    setEditor(next);
    setSavedSignature(nextSig);
  }, [lineup, team.fielders]);

  const battingOrder = useMemo(() => selectedPlayers(liveEditor), [liveEditor]);
  const lineupIdentity = useMemo(
    () => describeLineupIdentity(lineupFromEditor(liveEditor), team.key, accumulated, seasonYear),
    [liveEditor, team.key, accumulated, seasonYear],
  );
  const foreignCount = useMemo(() => battingOrder.filter(isForeignPlayer).length, [battingOrder]);
  const tooManyForeign = foreignCount > FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit;
  const slotsFilled =
    LINEUP_SLOT_ORDER.every((slot) => Boolean(liveEditor.assignments[slot])) &&
    new Set(LINEUP_SLOT_ORDER.map((slot) => liveEditor.assignments[slot]?.id)).size === 9 &&
    battingOrder.length === 9;
  const complete = slotsFilled && !tooManyForeign;
  const activeFielders = useMemo(
    () => team.fielders.filter((player) => player.activeRoster !== false),
    [team.fielders],
  );
  const benchPlayers = useMemo(() => {
    const startingIds = new Set(
      LINEUP_SLOT_ORDER.map((slot) => liveEditor.assignments[slot]?.id).filter((id): id is string =>
        Boolean(id),
      ),
    );
    // Bench = 一軍 fielders not currently starting. 二軍 players aren't "on
    // the bench" in NPB terms, so they're excluded here (SquadBoard is where
    // 一軍/二軍 status changes, not this tab).
    return activeFielders
      .filter((player) => !startingIds.has(player.id))
      .sort((first, second) => calcOVR(second) - calcOVR(first));
  }, [activeFielders, liveEditor.assignments]);
  const armedPlayer = armedBenchId
    ? (benchPlayers.find((player) => player.id === armedBenchId) ?? null)
    : null;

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

  const closePicker = useCallback(() => setSelectedSlot(null), []);

  const assignPlayer = (slot: LineupSlot, player: Player) => {
    setEditor((current) => {
      const assignments = { ...current.assignments };
      const existingSlot = LINEUP_SLOT_ORDER.find(
        (candidateSlot) => assignments[candidateSlot]?.id === player.id,
      );
      const displaced = assignments[slot];
      assignments[slot] = player;
      if (existingSlot && existingSlot !== slot) assignments[existingSlot] = displaced;

      let orderIds = [...current.orderIds];
      if (!orderIds.includes(player.id)) {
        const displacedIndex = displaced ? orderIds.indexOf(displaced.id) : -1;
        if (displacedIndex >= 0) orderIds[displacedIndex] = player.id;
        else orderIds.push(player.id);
      }
      orderIds = normalizeOrder(orderIds, assignments);
      return { assignments, orderIds };
    });
    setStatus('変更はまだ保存されていません。');
  };

  const handleSelectSlot = (slot: LineupSlot) => {
    if (armedPlayer) {
      assignPlayer(slot, armedPlayer);
      setArmedBenchId(null);
      return;
    }
    setSelectedSlot(slot);
  };

  const toggleArmBench = (player: Player) => {
    setArmedBenchId((current) => (current === player.id ? null : player.id));
    setSelectedSlot(null);
  };

  useEffect(() => {
    if (!armedBenchId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setArmedBenchId(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [armedBenchId]);

  const swapSlots = useCallback((firstSlot: LineupSlot, secondSlot: LineupSlot) => {
    setEditor((current) => {
      const assignments = swapRecordValues(current.assignments, firstSlot, secondSlot);
      return {
        assignments,
        orderIds: normalizeOrder(current.orderIds, assignments),
      };
    });
    setStatus('守備位置を入れ替えました。変更はまだ保存されていません。');
  }, []);

  const moveBatter = (index: number, direction: -1 | 1) => {
    setEditor((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.orderIds.length) return current;
      const orderIds = [...current.orderIds];
      [orderIds[index], orderIds[target]] = [orderIds[target] as string, orderIds[index] as string];
      return { ...current, orderIds };
    });
    setStatus('変更はまだ保存されていません。');
  };

  const reorderBatters = useCallback((activeId: string, overId: string) => {
    setEditor((current) => ({
      ...current,
      orderIds: reorderIds(current.orderIds, activeId, overId),
    }));
    setStatus('打順を入れ替えました。変更はまだ保存されていません。');
  }, []);

  const saveLineup = () => {
    if (!complete) return;
    onCommit(lineupFromEditor(liveEditor));
    setSavedSignature(signature);
    setStatus('✓ オーダーを保存しました。');
  };

  const discardChanges = () => {
    const next = createEditorState(lineup, team.fielders);
    setEditor(next);
    setSavedSignature(editorSignature(next));
    setSelectedSlot(null);
    setArmedBenchId(null);
    setStatus('変更を破棄しました。');
  };

  const applyRecommended = () => {
    const next = createEditorState(recommendedLineup(team), team.fielders);
    setArmedBenchId(null);
    if (editorSignature(next) === signature) {
      setStatus('現在のオーダーはAIおすすめと同じです。');
      return;
    }
    setEditor(next);
    setStatus('AIおすすめを反映しました。保存するまで確定しません。');
  };

  return (
    <div className="stack">
      <Card ariaLabel="オーダー編成の操作">
        <div className="editor-toolbar">
          <div>
            <SectionTitle>オーダー編集</SectionTitle>
            <div className="editor-toolbar__lead">
              守備位置はタップまたはグリップのドラッグ、打順はドラッグまたは矢印で変更します。控えの選手は「配置する」から入れる位置を選べます。
            </div>
          </div>
          <div className="editor-toolbar__actions">
            <Button
              onClick={applyRecommended}
              color="var(--color-surface-muted)"
              ariaLabel="AIおすすめオーダーを編集画面に反映"
            >
              AIおすすめ
            </Button>
            <Button
              onClick={discardChanges}
              color="var(--color-surface-muted)"
              disabled={!dirty}
              ariaLabel="未保存のオーダー変更を破棄"
            >
              変更を破棄
            </Button>
            <Button
              onClick={saveLineup}
              disabled={!dirty || !complete}
              ariaLabel="編集したオーダーを保存"
            >
              オーダーを保存
            </Button>
          </div>
        </div>
        <div
          className={`inline-status editor-status${dirty ? ' editor-status--dirty' : ''}`}
          role="status"
          aria-live="polite"
        >
          {armedPlayer
            ? `${armedPlayer.name}の配置先を、控えのカードか守備位置図から選んでください。`
            : !slotsFilled
              ? '9つの枠すべてに異なる選手を配置してください。'
              : tooManyForeign
                ? `打線に同時に入れる外国人野手は${FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit}人までです（現在${foreignCount}人）。`
                : status || (dirty ? '未保存の変更があります。' : '保存済みです。')}
        </div>
      </Card>

      <div className="prose-staff-banner" aria-label="ヘッドコーチ打線診断">
        <span className="prose-staff-banner__badge">{lineupIdentity.badge}</span>
        <p className="prose-staff-banner__text">{lineupIdentity.commentary}</p>
      </div>

      <div className="lineup-columns">
        <FieldDiagram
          assignments={liveEditor.assignments}
          selectedSlot={selectedSlot}
          armedPlayerName={armedPlayer?.name ?? null}
          onSelectSlot={handleSelectSlot}
          onSwapSlots={swapSlots}
        />
        <BattingOrderList
          players={battingOrder}
          assignments={liveEditor.assignments}
          accumulated={accumulated}
          restDate={restDate}
          onMove={moveBatter}
          onReorder={reorderBatters}
          onSelectPlayer={onSelectPlayer}
        />
      </div>

      <BenchPanel
        players={benchPlayers}
        accumulated={accumulated}
        restDate={restDate}
        armedPlayerId={armedBenchId}
        assignments={liveEditor.assignments}
        onToggleArm={toggleArmBench}
        onPlace={(slot) => {
          if (!armedPlayer) return;
          assignPlayer(slot, armedPlayer);
          setArmedBenchId(null);
          setStatus(
            `${armedPlayer.name}を${slot === 'extra' ? 'DH' : slot}に入れました。変更はまだ保存されていません。`,
          );
        }}
        onSelectPlayer={onSelectPlayer}
      />

      {selectedSlot && (
        <PositionPickerSheet
          slot={selectedSlot}
          players={activeFielders}
          assignments={liveEditor.assignments}
          restDate={restDate}
          // 8a: choosing a player is the picker's answer, so it closes (as a tap outside does).
          onSelect={(player) => {
            assignPlayer(selectedSlot, player);
            closePicker();
          }}
          onClose={closePicker}
        />
      )}
    </div>
  );
}

/**
 * The starters kept while hurt: a stand-in has the slot until they are fit, then they take it
 * back by themselves (or, with the switch off, the stand-in keeps it).
 */
function LineupHoldsCard({ team }: { team: Team }) {
  const game = useGameState();
  const { holds } = resolveLineupPlan(team, game.lineupPlan, game.lineup);
  const roster = new Map(team.fielders.map((player) => [player.id, player]));
  return (
    <Card ariaLabel="故障者の復帰">
      <SectionTitle>故障者の復帰</SectionTitle>
      <label className="lineup-holds__switch">
        <input
          type="checkbox"
          checked={game.lineupAutoRestore}
          onChange={(event) => game.setLineupAutoRestore(event.target.checked)}
        />
        故障で外れた選手が治ったら、元の打順と守備位置に自動で戻す
      </label>
      {holds.length > 0 ? (
        <ul className="lineup-holds__list">
          {holds.map((hold) => {
            const days = roster.get(hold.playerId)?.injuryDays ?? 0;
            return (
              <li className="lineup-holds__item" key={hold.playerId}>
                <span>
                  <strong>{hold.name}</strong>
                  {`（故障${days > 0 ? `・あと${days}試合` : ''}）の${hold.order}番・`}
                  {hold.slot === 'DH'
                    ? `指名打者を、復帰まで${hold.standInName}が務めます。`
                    : `${hold.slot}を、復帰まで${hold.standInName}が守ります。`}
                </span>
                <Button
                  onClick={() => game.releaseLineupHold(hold.playerId)}
                  color="var(--color-surface-muted)"
                  ariaLabel={`${hold.name}が復帰しても、${hold.standInName}をこの枠のままにする`}
                >
                  戻さない
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="lineup-holds__empty">
          {game.lineupAutoRestore
            ? '今、故障で外れているレギュラーはいません。'
            : '自動で戻さない設定です。復帰した選手は、オーダー編集で戻してください。'}
        </p>
      )}
    </Card>
  );
}

export function LineupTab({ onDirtyChange }: { onDirtyChange(dirty: boolean): void }) {
  const game = useGameState();
  if (!game.teams || !game.playerTeam) return null;
  return (
    <div className="stack">
      <LineupEditor
        team={game.teams[game.playerTeam]}
        lineup={game.lineup}
        accumulated={game.accumulated}
        seasonYear={game.season.year}
        restDate={nextGameDate(game.season.schedule, game.playerTeam)}
        onCommit={game.setLineup}
        onSelectPlayer={game.selectPlayer}
        onDirtyChange={onDirtyChange}
      />
      <LineupHoldsCard team={game.teams[game.playerTeam]} />
      <TacticsCard scope="offense" />
    </div>
  );
}
