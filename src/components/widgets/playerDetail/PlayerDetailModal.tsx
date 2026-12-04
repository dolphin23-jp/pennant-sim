import { useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from 'react';

import { TINFO } from '../../../data';
import { farmPlayerLine } from '../../../engine';
import type { AccumulatedStats, ClubProspectScoutView, Player, TeamKey } from '../../../engine';
import { useGameState } from '../../../state/gameState';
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
  const visibleTabs = game.debugMode && onUpdatePlayer ? [...tabs, DEBUG_EDIT_TAB] : tabs;
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!player) return;
    setActiveTab(initialTab ?? 'basic');
    // Re-run only when navigating to a different player (by id), not when the same
    // player's object is replaced in place - e.g. after a debug edit saves, which would
    // otherwise reset the active tab and steal focus away from the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player?.id]);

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
    if (target) onSelect(target);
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

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.changedTouches[0];
    if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (deltaY > 90 && Math.abs(deltaY) > Math.abs(deltaX)) {
      onClose();
    }
  };

  return (
    <ModalShell
      onClose={onClose}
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
        onClose={onClose}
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

      <div className="player-modal__body">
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
              onSelectPlayer={onSelect}
            />
          )}
          {activeTab === 'special' && <SpecialTab player={player} />}
          {activeTab === 'edit' && game.debugMode && onUpdatePlayer && (
            <PlayerEditTab player={player} onSave={onUpdatePlayer} />
          )}
        </div>
      </div>

      <footer className="player-modal__footer" aria-label="同一ロスター内の選手移動">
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
