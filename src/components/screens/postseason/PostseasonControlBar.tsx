import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { TINFO } from '../../../data';
import type { PostseasonState, SeriesGame, TeamKey } from '../../../engine';
import { sound } from '../../../audio/sound';
import { useAdvanceProgress, useGameState } from '../../../state/gameState';
import {
  clubPostseasonGames,
  clubSeriesId,
  nextClubGame,
  type PostseasonStep,
} from '../../../state/postseasonFlow';
import { SERIES_LABEL, nextDayLead } from '../../../state/postseasonView';
import { useSettings } from '../../../state/settings';
import { useLiveGameId, useOpenLiveViewer } from '../../live/liveViewerContext';
import { useBusyAction } from '../../useBusyAction';
import { Button } from '../../ui';

type Outcome = 'win' | 'loss' | 'tie';

interface Flash {
  key: number;
  tone: Outcome;
  headline: string;
  detail: string;
  gameId: string | null;
}

const shortDate = (date: string) => date.slice(5).replace('-', '/');

function outcomeOf(game: SeriesGame, team: TeamKey): Outcome {
  if (game.winner === null) return 'tie';
  return game.winner === team ? 'win' : 'loss';
}

/** The result line after a step: one game with its score, or several as a tally. */
function describe(games: SeriesGame[], team: TeamKey): Omit<Flash, 'key'> {
  if (games.length === 1) {
    const game = games[0]!;
    const tone = outcomeOf(game, team);
    const home = game.home === team;
    const own = home ? game.homeScore : game.awayScore;
    const other = home ? game.awayScore : game.homeScore;
    const opponent = TINFO[home ? game.away : game.home].ab;
    return {
      tone,
      headline: `${tone === 'win' ? '勝利' : tone === 'loss' ? '敗戦' : '引き分け'} ${own}-${other}`,
      detail: `第${game.game}戦 ・ ${home ? 'vs' : '@'} ${opponent}`,
      gameId: game.id,
    };
  }
  const tally = { win: 0, loss: 0, tie: 0 };
  for (const game of games) tally[outcomeOf(game, team)] += 1;
  return {
    tone: tally.win > tally.loss ? 'win' : tally.win < tally.loss ? 'loss' : 'tie',
    headline: `${games.length}試合 ${tally.win}勝${tally.loss}敗${tally.tie ? `${tally.tie}分` : ''}`,
    detail: `${shortDate(games[0]!.date)}〜${shortDate(games.at(-1)!.date)}`,
    gameId: null,
  };
}

/** 「CSファースト 第2戦 10/11 vs 阪神」 for the bar's left side. */
function upcomingText(
  state: PostseasonState,
  team: TeamKey | null,
): { label: string; text: string } {
  const next = team ? nextClubGame(state, team) : null;
  if (next) {
    if (!next.game) {
      return {
        label: '次の試合',
        text: next.opponent
          ? `${SERIES_LABEL[next.seriesId]} vs ${TINFO[next.opponent].ab}（日程待ち）`
          : `${SERIES_LABEL[next.seriesId]}（対戦相手待ち）`,
      };
    }
    const opponent = next.opponent ? TINFO[next.opponent].ab : '';
    const venue = next.game.home === team ? 'vs' : '@';
    return {
      label: '次の試合',
      text: `${SERIES_LABEL[next.seriesId]} 第${next.game.number}戦 ${shortDate(next.game.date)} ${venue} ${opponent}`,
    };
  }
  const lead = nextDayLead(state);
  return { label: '次の日程', text: lead ? `${lead.headline} ${lead.detail ?? ''}` : '' };
}

/**
 * The postseason's own game bar, stuck to the bottom like the season's: the user's next
 * game (観戦する or 結果だけ, the same remembered choice as in the season), the rest of the
 * series, or everything left. A club that is out steps one day at a time or plays the
 * rest at once. After each step a flash tells how the user's games went.
 */
export function PostseasonControlBar({
  state,
  team,
  complete,
  onFinish,
}: {
  /** The postseason as played (not hidden for the live viewer). */
  state: PostseasonState;
  team: TeamKey | null;
  complete: boolean;
  onFinish(): void;
}) {
  const game = useGameState();
  const { busy: stepping, run } = useBusyAction();
  const advanceProgress = useAdvanceProgress();
  // A tab that does not hold the saves plays nothing (the banner above says why).
  const busy = stepping || advanceProgress !== null || game.readOnly;
  const { autoLiveWatch, setAutoLiveWatch, managerMode, managerFrequency } = useSettings();
  const openLive = useOpenLiveViewer();
  const liveGameId = useLiveGameId();
  const [flash, setFlash] = useState<Flash | null>(null);
  const pressed = useRef<'watch' | 'result' | 'other' | null>(null);
  // The game being watched: its result (which the user's calls can still change) is
  // worked out when the viewer closes.
  const pendingFlash = useRef<{ gameId: string } | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const playLogs = game.recentPlayLogs;

  // The user's games played since the last render: what a step just played.
  useEffect(() => {
    if (!team) return;
    const own = clubPostseasonGames(state, team);
    const previous = seen.current;
    seen.current = new Set(own.map((entry) => entry.id));
    if (!previous || advanceProgress) return;
    const fresh = own.filter((entry) => !previous.has(entry.id));
    if (!fresh.length) return;
    const mode = pressed.current;
    pressed.current = null;
    const described = describe(fresh, team);
    if (mode === 'watch' && described.gameId && playLogs[described.gameId]) {
      // Live viewer already opened in the same render; hold the flash until it closes.
      pendingFlash.current = { gameId: described.gameId };
      if (liveGameId !== described.gameId) openLive(described.gameId);
      return;
    }
    setFlash({ key: Date.now(), ...described });
    sound.play(described.tone === 'win' ? 'win' : described.tone === 'loss' ? 'lose' : 'chime');
  }, [state, team, advanceProgress, openLive, playLogs, liveGameId]);

  // The watched game's result, as it finally stands, lights up once its replay closes.
  useEffect(() => {
    const pending = pendingFlash.current;
    if (!pending || liveGameId === pending.gameId) return;
    pendingFlash.current = null;
    if (liveGameId !== null || !team) return;
    const watched = clubPostseasonGames(state, team).filter((entry) => entry.id === pending.gameId);
    if (watched.length) setFlash({ key: Date.now(), ...describe(watched, team) });
  }, [liveGameId, state, team]);

  const step = (mode: PostseasonStep, press: 'watch' | 'result' | 'other') => {
    sound.unlock();
    setFlash(null);
    pendingFlash.current = null;
    pressed.current = press;
    if (press !== 'other') setAutoLiveWatch(press === 'watch');
    run(() =>
      game.playPostseason(
        mode,
        press === 'watch'
          ? (playedId) => {
              if (playedId) openLive(playedId);
            }
          : undefined,
        { managed: press === 'watch' && managerMode, frequency: managerFrequency },
      ),
    );
  };

  const teamColor = team ? TINFO[team].c : 'var(--color-accent)';
  const alive = team ? clubSeriesId(state, team) !== null : false;
  const nextOwn = team ? nextClubGame(state, team) : null;
  const waitingForEarlierRound = Boolean(nextOwn && !nextOwn.game);
  const upcoming = upcomingText(state, team);

  return (
    <div
      className="game-bar game-bar--postseason"
      style={{ '--game-bar-color': teamColor } as CSSProperties}
    >
      {flash && (
        <div
          key={flash.key}
          className={`game-flash game-flash--${flash.tone}`}
          role="status"
          aria-live="polite"
        >
          <span className="game-flash__lamp" aria-hidden="true" />
          <span className="game-flash__headline">{flash.headline}</span>
          <span className="game-flash__detail">{flash.detail}</span>
          {flash.gameId && playLogs[flash.gameId] && (
            <button
              type="button"
              className="game-flash__link"
              onClick={() => {
                sound.unlock();
                openLive(flash.gameId);
              }}
            >
              ライブで見る
            </button>
          )}
          {flash.gameId && (
            <button
              type="button"
              className="game-flash__link"
              onClick={() => game.selectGame(flash.gameId)}
            >
              試合を見る
            </button>
          )}
          <button
            type="button"
            className="game-flash__close"
            aria-label="結果の表示を閉じる"
            onClick={() => setFlash(null)}
          >
            ×
          </button>
        </div>
      )}
      <nav className="game-bar__inner" aria-label="ポストシーズンの進行">
        {complete ? (
          <>
            <div className="game-bar__next">
              <span className="game-bar__label">ポストシーズン終了</span>
            </div>
            <div className="game-bar__actions game-bar__actions--single">
              <Button
                onClick={onFinish}
                color={teamColor}
                ariaLabel="オフシーズンへ進む"
                className="game-bar__primary"
              >
                オフシーズンへ
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="game-bar__next">
              <span className="game-bar__label">{upcoming.label}</span>
              <span className="game-bar__matchup">{upcoming.text}</span>
            </div>
            <div className="game-bar__actions postseason-bar__actions">
              {alive ? (
                <>
                  <Button
                    onClick={() => step('nextGame', 'watch')}
                    disabled={busy}
                    color={autoLiveWatch ? teamColor : 'var(--color-surface-muted)'}
                    ariaLabel="次の試合を実行してライブで観戦"
                    className={`game-bar__primary${autoLiveWatch ? ' game-bar__primary--chosen' : ''}`}
                  >
                    観戦する
                  </Button>
                  <Button
                    onClick={() => step('nextGame', 'result')}
                    disabled={busy}
                    color={autoLiveWatch ? 'var(--color-surface-muted)' : teamColor}
                    ariaLabel="次の試合を実行して結果だけ表示"
                    className={`game-bar__primary${autoLiveWatch ? '' : ' game-bar__primary--chosen'}`}
                  >
                    結果だけ
                  </Button>
                  {waitingForEarlierRound ? (
                    <Button
                      onClick={() => step('day', 'other')}
                      disabled={busy}
                      color="var(--color-surface-muted)"
                      ariaLabel="他球団のシリーズを1日進める"
                    >
                      次の日程へ
                    </Button>
                  ) : (
                    <Button
                      onClick={() => step('series', 'other')}
                      disabled={busy}
                      color="var(--color-surface-muted)"
                      ariaLabel="自球団のシリーズを最後まで実行"
                    >
                      シリーズ終了まで
                    </Button>
                  )}
                </>
              ) : (
                <Button
                  onClick={() => step('day', 'other')}
                  disabled={busy}
                  color={teamColor}
                  ariaLabel="次の試合日の試合を実行"
                  className="game-bar__primary"
                >
                  次の日程へ
                </Button>
              )}
              <Button
                onClick={() => step('all', 'other')}
                disabled={busy}
                color="var(--color-surface-muted)"
                ariaLabel="ポストシーズンの残りをまとめて実行"
              >
                残りをまとめて
              </Button>
            </div>
          </>
        )}
        {busy && (
          <span className="game-bar__busy" role="status" aria-live="polite">
            {advanceProgress ? 'おまかせ進行中…' : '試合中…'}
          </span>
        )}
      </nav>
    </div>
  );
}
