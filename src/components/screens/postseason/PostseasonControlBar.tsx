import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { CENTRAL, TINFO } from '../../../data';
import type { PostseasonSeriesId, PostseasonState, SeriesGame, TeamKey } from '../../../engine';
import { sound } from '../../../audio/sound';
import { useAdvanceProgress, useGameState } from '../../../state/gameState';
import {
  clubPostseasonGames,
  clubSeriesId,
  nextClubGame,
  postseasonGameEntries,
  spectatorOrder,
  type PostseasonGameEntry,
  type PostseasonStep,
} from '../../../state/postseasonFlow';
import { SERIES_LABEL, nextDayLead } from '../../../state/postseasonView';
import { useSettings } from '../../../state/settings';
import { useLiveGameId, useOpenLiveViewer } from '../../live/liveViewerContext';
import { useBusyAction } from '../../useBusyAction';
import { Button } from '../../ui';
import { GAME_BAR_ID } from '../../focusFallback';

type Outcome = 'win' | 'loss' | 'tie';

/** 8a: one of the other clubs' games in the flash, with its links. */
interface SpectatorLine {
  id: string;
  label: string;
  score: string;
}

interface Flash {
  key: number;
  tone: Outcome;
  headline: string;
  detail: string;
  gameId: string | null;
  /** Other clubs' games (watched as a spectator), each on its own line. */
  games?: SpectatorLine[];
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

/** 「セ・CSファイナルステージ 第2戦」: the league is named except for the Japan Series. */
function seriesGameLabel(seriesId: PostseasonSeriesId, game: SeriesGame): string {
  const league = seriesId === 'japanSeries' ? '' : CENTRAL.includes(game.home) ? 'セ・' : 'パ・';
  return `${league}${SERIES_LABEL[seriesId]} 第${game.game}戦`;
}

/** 8a: a day of other clubs' games, the one to watch first at the top. */
function describeSpectated(entries: readonly PostseasonGameEntry[]): Omit<Flash, 'key'> {
  const first = entries[0]!.game;
  return {
    tone: 'tie',
    headline: `${shortDate(first.date)}の試合`,
    detail: entries.length > 1 ? `${entries.length}試合` : '',
    gameId: null,
    games: entries.map(({ seriesId, game }) => ({
      id: game.id,
      label: seriesGameLabel(seriesId, game),
      score: `${TINFO[game.away].ab} ${game.awayScore}-${game.homeScore} ${TINFO[game.home].ab}${
        game.winner ? '' : '（引き分け）'
      }`,
    })),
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
 * series, or everything left. A club that is out watches the other clubs' games a day at a
 * time (観戦する or 結果だけ, as a spectator) or plays the rest at once. After each step a
 * flash tells how the user's games went, or lists the day's other games to watch.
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
  // worked out when the viewer closes; another club's day is shown as it was played.
  const pendingFlash = useRef<{ gameId: string; spectated?: Omit<Flash, 'key'> } | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const playLogs = game.recentPlayLogs;

  // The games played since the last render: what a step just played. The user's own are
  // told as wins and losses; a day of only other clubs' games (8a: watched as a spectator)
  // lists each of them, and 観戦する opens the one to watch first.
  useEffect(() => {
    if (!team) return;
    const all = postseasonGameEntries(state);
    const previous = seen.current;
    seen.current = new Set(all.map((entry) => entry.game.id));
    if (!previous || advanceProgress) return;
    const freshAll = all.filter((entry) => !previous.has(entry.game.id));
    const fresh = clubPostseasonGames(state, team).filter((entry) => !previous.has(entry.id));
    if (!freshAll.length) return;
    const mode = pressed.current;
    pressed.current = null;
    if (!fresh.length) {
      // Only a single day's games are listed (a longer step has its own results above).
      if (new Set(freshAll.map((entry) => entry.game.date)).size !== 1) return;
      const spectated = describeSpectated(spectatorOrder(freshAll, team));
      const featured = spectated.games![0]!.id;
      if (mode === 'watch' && playLogs[featured]) {
        pendingFlash.current = { gameId: featured, spectated };
        if (liveGameId !== featured) openLive(featured);
        return;
      }
      setFlash({ key: Date.now(), ...spectated });
      return;
    }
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
    if (pending.spectated) {
      setFlash({ key: Date.now(), ...pending.spectated });
      return;
    }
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
          {flash.games?.map((line) => (
            <span key={line.id} className="game-flash__game">
              <span className="game-flash__detail">{line.label}</span>
              <strong className="game-flash__score">{line.score}</strong>
              {playLogs[line.id] && (
                <button
                  type="button"
                  className="game-flash__link"
                  aria-label={`${line.label}（${line.score}）をライブで見る`}
                  onClick={() => {
                    sound.unlock();
                    openLive(line.id);
                  }}
                >
                  ライブで見る
                </button>
              )}
              <button
                type="button"
                className="game-flash__link"
                aria-label={`試合を見る（${line.label}、${line.score}の試合詳細）`}
                onClick={() => game.selectGame(line.id)}
              >
                試合を見る
              </button>
            </span>
          ))}
        </div>
      )}
      <nav
        className="game-bar__inner"
        aria-label="ポストシーズンの進行"
        id={GAME_BAR_ID}
        tabIndex={-1}
      >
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
                    ariaLabel="観戦する（次の試合をライブで観戦）"
                    className={`game-bar__primary${autoLiveWatch ? ' game-bar__primary--chosen' : ''}`}
                  >
                    観戦する
                  </Button>
                  <Button
                    onClick={() => step('nextGame', 'result')}
                    disabled={busy}
                    color={autoLiveWatch ? 'var(--color-surface-muted)' : teamColor}
                    ariaLabel="結果だけ（次の試合を実行して結果だけ表示）"
                    className={`game-bar__primary${autoLiveWatch ? '' : ' game-bar__primary--chosen'}`}
                  >
                    結果だけ
                  </Button>
                  {waitingForEarlierRound ? (
                    <Button
                      onClick={() => step('day', 'other')}
                      disabled={busy}
                      color="var(--color-surface-muted)"
                      ariaLabel="次の日程へ（他球団のシリーズを1日進める）"
                    >
                      次の日程へ
                    </Button>
                  ) : (
                    <Button
                      onClick={() => step('series', 'other')}
                      disabled={busy}
                      color="var(--color-surface-muted)"
                      ariaLabel="シリーズ終了まで（自球団のシリーズを最後まで実行）"
                    >
                      シリーズ終了まで
                    </Button>
                  )}
                </>
              ) : (
                // 8a: out of October (or never in it), the other clubs' games can be
                // watched a day at a time, as a spectator (no calls to make).
                <>
                  <Button
                    onClick={() => step('day', 'watch')}
                    disabled={busy}
                    color={autoLiveWatch ? teamColor : 'var(--color-surface-muted)'}
                    ariaLabel="観戦する（次の試合日の試合をライブで観戦）"
                    className={`game-bar__primary${autoLiveWatch ? ' game-bar__primary--chosen' : ''}`}
                  >
                    観戦する
                  </Button>
                  <Button
                    onClick={() => step('day', 'result')}
                    disabled={busy}
                    color={autoLiveWatch ? 'var(--color-surface-muted)' : teamColor}
                    ariaLabel="結果だけ（次の試合日の試合を実行して結果だけ表示）"
                    className={`game-bar__primary${autoLiveWatch ? '' : ' game-bar__primary--chosen'}`}
                  >
                    結果だけ
                  </Button>
                </>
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
