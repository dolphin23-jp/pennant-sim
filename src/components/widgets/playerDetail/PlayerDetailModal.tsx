import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type TouchEvent,
} from 'react';

import { TINFO } from '../../../data';
import { farmPlayerLine, syncSpecialsFromLevels } from '../../../engine';
import type { AccumulatedStats, ClubProspectScoutView, Player, TeamKey } from '../../../engine';
import { useAdvanceProgress, useGameState, useSkipProgress } from '../../../state/gameState';
import { useChoice, useConfirm } from '../../ConfirmDialog';
import { useLiveGameId } from '../../live/liveViewerContext';
import { Button } from '../../ui';
import { CareerRetrospective } from '../CareerRetrospective';
import { ModalShell } from '../ModalShell';
import { PlayerEditTab } from '../PlayerEditTab';
import { PlayerNarrativeProfile } from '../PlayerNarrativeProfile';
import { nextGameDate } from '../playerLines';
import { BasicTab } from './BasicTab';
import { CareerTab } from './CareerTab';
import { PlayerDetailHeader } from './PlayerDetailHeader';
import { SeasonTab } from './SeasonTab';
import { SpecialTab } from './SpecialTab';
import { isCloseSwipe, swipeStart, type SwipeStart } from './swipe';

type TabId = 'basic' | 'narrative' | 'season' | 'career' | 'special' | 'edit';

const tabs: Array<{ id: TabId; label: string }> = [
  { id: 'basic', label: '基本情報' },
  { id: 'narrative', label: '名鑑' },
  { id: 'season', label: '今季成績' },
  { id: 'career', label: '通算・年度別' },
  { id: 'special', label: '特殊能力' },
];
const DEBUG_EDIT_TAB: { id: TabId; label: string } = { id: 'edit', label: '編集(Debug)' };

const TEAM_KEY_SET = new Set<string>(Object.keys(TINFO));

/** The club the player is with; none for a retired player or one playing abroad. */
function clubKeyOf(player: Player): TeamKey | null {
  const candidate = String(player.tk);
  return TEAM_KEY_SET.has(candidate) ? (candidate as TeamKey) : null;
}

/**
 * 選手詳細. The props carry what the caller decides for this opening: who is shown, which
 * totals (the club's own or the league's), the roster to page through, whether the user's club
 * owns the player, the scouting view, and what to do with a change. Everything else (年度別,
 * titles, honors, feats, 月間MVP, the farm, the schedule, retired numbers, the debug switch,
 * the favorites) is the game's own record and is read from the game state here, once.
 */
export function PlayerDetailModal({
  player,
  accumulated,
  careerAccumulated,
  roster,
  onSelect,
  onClose,
  onUpdatePlayer,
  isOwnTeam = false,
  onToggleFavorite,
  scouting = null,
  initialTab,
}: {
  player: Player | null;
  accumulated: AccumulatedStats;
  careerAccumulated: AccumulatedStats;
  roster: Player[];
  onSelect(player: Player): void;
  onClose(): void;
  /** Writes a change back: practice, training policy, contract and, in debug mode, the
   * "編集(Debug)" tab. */
  onUpdatePlayer?(player: Player): void;
  /** Gates position-conversion practice to the viewer's own roster. */
  isOwnTeam?: boolean;
  onToggleFavorite?(playerId: string): void;
  /** The club's scouting report on a player it can only estimate (a draft prospect, a
   * foreign player new to Japan): the detail shows it instead of the true values. */
  scouting?: ClubProspectScoutView | null;
  /** The tab to open on: 歩み for a notice of a career moment. */
  initialTab?: 'narrative';
}) {
  const [activeTab, setActiveTab] = useState<TabId>(initialTab ?? 'basic');
  const game = useGameState();
  const choose = useChoice();
  const confirm = useConfirm();
  const skipProgress = useSkipProgress();
  const advanceProgress = useAdvanceProgress();
  const liveGameId = useLiveGameId();
  const editable = game.debugMode && Boolean(onUpdatePlayer);
  const visibleTabs = editable ? [...tabs, DEBUG_EDIT_TAB] : tabs;
  const touchStart = useRef<SwipeStart | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // The editor stays mounted (hidden) once opened, so a draft outlives a look at another tab.
  const [editorOpened, setEditorOpened] = useState(false);
  // The editor's unsaved draft: leaving the player asks first while there is one.
  const [pendingEdit, setPendingEdit] = useState<Player | null>(null);
  const pendingRef = useRef<Player | null>(null);
  pendingRef.current = pendingEdit;

  useEffect(() => {
    if (!player) return;
    setActiveTab(initialTab ?? 'basic');
    setEditorOpened(false);
    // Re-run only when navigating to a different player (by id), not when the same
    // player's object is replaced in place - e.g. after a debug edit saves, which would
    // otherwise reset the active tab and steal focus away from the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player?.id]);
  useEffect(() => {
    if (activeTab === 'edit') setEditorOpened(true);
  }, [activeTab]);

  // A change cannot be applied while games are being played: a skip or おまかせ進行 replays
  // from what it started with, and a watched or managed game is already decided.
  const busyReason =
    skipProgress || advanceProgress
      ? '試合を進めているあいだは反映できません。進行が終わってから反映してください。'
      : game.managedGameId || liveGameId
        ? '観戦中・采配中の試合があるあいだは反映できません。観戦を終えてから反映してください。'
        : null;
  // A player remade as a rookie plays first this season, or the next once it is over.
  const debutYear =
    game.screen === 'season' && !game.isSeasonOver ? game.season.year : game.season.year + 1;

  /**
   * Leaves the player (closing, or paging to another one): straight away without a draft,
   * otherwise after asking whether to save it, drop it or keep editing. False when the user
   * keeps editing (the back button then restores its history entry).
   */
  const leave = useCallback(
    async (go: () => void, closing: boolean): Promise<boolean> => {
      const pending = pendingRef.current;
      if (!pending) {
        go();
        return true;
      }
      const verb = closing ? '閉じる' : '移動';
      const message = `${pending.name}の編集中の変更を保存していません。`;
      if (busyReason || !onUpdatePlayer) {
        const discard = await confirm({
          title: '保存していない変更があります',
          message: `${message}いまは反映できないため、${verb === '閉じる' ? '閉じる' : '移動する'}と変更は破棄されます。`,
          confirmLabel: `破棄して${verb}`,
          cancelLabel: '編集を続ける',
          danger: true,
        });
        if (!discard) return false;
      } else {
        const choice = await choose({
          title: '保存していない変更があります',
          message: `${message}どうしますか？`,
          confirmLabel: `保存して${verb}`,
          alternativeLabel: `破棄して${verb}`,
          cancelLabel: '編集を続ける',
        });
        if (choice === 'cancel') return false;
        if (choice === 'confirm') onUpdatePlayer(syncSpecialsFromLevels(pending));
      }
      pendingRef.current = null;
      setPendingEdit(null);
      go();
      return true;
    },
    [busyReason, choose, confirm, onUpdatePlayer],
  );
  const guardedClose = useCallback(() => leave(onClose, true), [leave, onClose]);
  const guardedSelect = useCallback(
    (target: Player) => {
      void leave(() => onSelect(target), false);
    },
    [leave, onSelect],
  );

  if (!player) return null;
  const clubKey = clubKeyOf(player);
  const club = clubKey ? game.teams?.[clubKey] : undefined;
  const onClubRoster = Boolean(
    club && [...club.pitchers, ...club.fielders].some((candidate) => candidate.id === player.id),
  );
  // 休養十分 / 疲労 only during the season, for a player on a club with a game ahead (not a
  // retired or departed player).
  const restDate =
    game.screen === 'season' && clubKey && onClubRoster
      ? nextGameDate(game.season.schedule, clubKey)
      : null;
  const current = accumulated[player.id];
  const farmLine = onClubRoster ? farmPlayerLine(player, game.farm?.stats[player.id]) : null;
  const canChangeJersey = Boolean(isOwnTeam && onClubRoster && clubKey === game.playerTeam);
  const retiredJerseySet = new Set(
    game.retiredNumbers
      .filter((r) => r.teamKey === (clubKey ?? game.playerTeam))
      .map((r) => r.number),
  );
  const currentIndex = roster.findIndex((candidate) => candidate.id === player.id);
  const canNavigate = roster.length > 1 && currentIndex >= 0;

  const navigate = (offset: number) => {
    if (!canNavigate) return;
    const index = (currentIndex + offset + roster.length) % roster.length;
    const target = roster[index];
    if (target) guardedSelect(target);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = (index + direction + visibleTabs.length) % visibleTabs.length;
    const nextTab = visibleTabs[nextIndex];
    if (!nextTab) return;
    setActiveTab(nextTab.id);
    window.requestAnimationFrame(() =>
      document.getElementById(`player-tab-${nextTab.id}`)?.focus(),
    );
  };

  // A downward swipe closes the detail only from the header or with the content at the top,
  // never on the edit tab or from a slider (see swipe.ts).
  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.changedTouches[0];
    if (!touch) return;
    const target = event.target instanceof Element ? event.target : null;
    touchStart.current = swipeStart(touch.clientX, touch.clientY, {
      onEditTab: activeTab === 'edit',
      fromHeader: Boolean(target?.closest('.player-modal__header, .player-modal__tabs')),
      atTop: (bodyRef.current?.scrollTop ?? 0) <= 0,
      onControl: Boolean(target?.closest('[data-swipe-ignore]')),
    });
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    touchStart.current = null;
    if (touch && isCloseSwipe(start, touch.clientX, touch.clientY)) void guardedClose();
  };

  return (
    <ModalShell
      onClose={guardedClose}
      backdropClassName="player-modal-backdrop player-modal-backdrop--top"
      className="player-modal player-modal--player"
      labelledBy="player-modal-title"
      describedBy="player-modal-description"
      focusKey={player.id}
      dialogProps={{ onTouchStart: handleTouchStart, onTouchEnd: handleTouchEnd }}
    >
      <PlayerDetailHeader
        player={player}
        clubKey={clubKey}
        restDate={restDate}
        scouting={scouting}
        isFavorite={game.favorites.includes(player.id)}
        onToggleFavorite={onToggleFavorite}
        onClose={() => void guardedClose()}
      />

      <div className="player-modal__tabs" role="tablist" aria-label="選手詳細の表示項目">
        {visibleTabs.map((tab, index) => (
          <button
            className="player-modal__tab"
            id={`player-tab-${tab.id}`}
            key={tab.id}
            type="button"
            role="tab"
            aria-label={`${tab.label}を表示`}
            aria-selected={activeTab === tab.id}
            aria-controls={`player-panel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="player-modal__body" ref={bodyRef}>
        {activeTab !== 'edit' && (
          <div
            id={`player-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`player-tab-${activeTab}`}
          >
            {activeTab === 'basic' && (
              <BasicTab
                player={player}
                seasonStats={current}
                farmLine={game.farm ? { line: game.farm.stats[player.id] } : undefined}
                seasonYear={game.season.year}
                canChangeJersey={canChangeJersey}
                retiredJerseySet={retiredJerseySet}
                onAssignJersey={game.assignJerseyNumber}
                onUpdatePlayer={isOwnTeam && !scouting ? onUpdatePlayer : undefined}
                onUpdateForm={scouting ? undefined : onUpdatePlayer}
                formLockedReason={busyReason}
                scouting={scouting}
              />
            )}
            {activeTab === 'narrative' && (
              <div className="detail-grid">
                <PlayerNarrativeProfile player={player} />
                <CareerRetrospective player={player} />
              </div>
            )}
            {activeTab === 'season' && (
              <SeasonTab
                player={player}
                current={current}
                farmLine={farmLine}
                seasonYear={game.season.year}
              />
            )}
            {activeTab === 'career' && (
              <CareerTab
                player={player}
                career={careerAccumulated[player.id]}
                yearlyStats={game.yearlyStats}
                awardHistory={game.awardHistory}
                honorHistory={game.honorHistory}
                achievementHistory={game.achievementHistory}
                monthlyMvpHistory={game.monthlyMvpHistory}
                scouting={scouting}
                onSelectPlayer={guardedSelect}
              />
            )}
            {activeTab === 'special' && <SpecialTab player={player} />}
          </div>
        )}
        {editable && editorOpened && onUpdatePlayer && (
          <div
            id="player-panel-edit"
            role="tabpanel"
            aria-labelledby="player-tab-edit"
            hidden={activeTab !== 'edit'}
          >
            <PlayerEditTab
              key={player.id}
              player={player}
              onSave={onUpdatePlayer}
              onPendingChange={setPendingEdit}
              busyReason={busyReason}
              debutYear={debutYear}
              teams={game.teams}
            />
          </div>
        )}
      </div>

      <footer
        className={`player-modal__footer${activeTab === 'edit' ? ' player-modal__footer--compact' : ''}`}
        aria-label="同一ロスター内の選手移動"
      >
        <Button
          onClick={() => navigate(-1)}
          disabled={!canNavigate}
          color="var(--color-surface-muted)"
          ariaLabel="前の選手を表示"
        >
          ← 前の選手
        </Button>
        <span className="player-modal__counter" aria-live="polite">
          {canNavigate ? `${currentIndex + 1} / ${roster.length}` : 'ロスター内移動なし'}
        </span>
        <Button
          onClick={() => navigate(1)}
          disabled={!canNavigate}
          color="var(--color-surface-muted)"
          ariaLabel="次の選手を表示"
        >
          次の選手 →
        </Button>
      </footer>
    </ModalShell>
  );
}
