import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import { monthSkipPlan, type ScheduleGame, type TeamKey } from '../../engine';
import { sound } from '../../audio/sound';
import {
  useAdvanceProgress,
  useGameState,
  useSkipProgress,
  type SkipProgress,
} from '../../state/gameState';
import { seasonEndAction } from '../../state/seasonEnd';
import { useSettings } from '../../state/settings';
import {
  useLiveGameId,
  useOpenLiveViewer,
  useProvideLiveNextGame,
} from '../live/liveViewerContext';
import { useBusyAction } from '../useBusyAction';
import { useConfirm } from '../ConfirmDialog';
import { Button } from '../ui';
import { GAME_BAR_ID } from '../focusFallback';

type Outcome = 'win' | 'loss' | 'tie';

function outcomeOf(game: ScheduleGame, team: TeamKey): Outcome {
  const own = (game.homeKey === team ? game.hs : game.as) ?? 0;
  const other = (game.homeKey === team ? game.as : game.hs) ?? 0;
  return own > other ? 'win' : own < other ? 'loss' : 'tie';
}

interface Flash {
  key: number;
  tone: Outcome;
  headline: string;
  detail: string;
  gameId: string | null;
  /** 8a: why a skip stopped short of what was asked (自動停止). */
  stop?: { title: string; detail: string } | null;
}

/** What just happened, from the user's games that became played since the last render. */
function describe(
  played: ScheduleGame[],
  team: TeamKey,
  rank: number | undefined,
): Omit<Flash, 'key'> {
  const rankText = rank ? `現在${rank}位` : '';
  if (played.length === 1) {
    const game = played[0]!;
    const tone = outcomeOf(game, team);
    const home = game.homeKey === team;
    const opponent = TINFO[home ? game.awayKey : game.homeKey];
    const own = home ? game.hs : game.as;
    const other = home ? game.as : game.hs;
    return {
      tone,
      headline: `${tone === 'win' ? '勝利' : tone === 'loss' ? '敗戦' : '引き分け'} ${own}-${other}`,
      detail: `${opponent.ab}戦 ・ ${rankText}`,
      gameId: game.id,
    };
  }
  const tally = { win: 0, loss: 0, tie: 0 };
  for (const game of played) tally[outcomeOf(game, team)] += 1;
  const tone: Outcome = tally.win > tally.loss ? 'win' : tally.win < tally.loss ? 'loss' : 'tie';
  return {
    tone,
    headline: `${played.length}試合 ${tally.win}勝${tally.loss}敗${tally.tie ? `${tally.tie}分` : ''}`,
    detail: `${played[0]!.date.slice(5).replace('-', '/')}〜${played.at(-1)!.date.slice(5).replace('-', '/')} ・ ${rankText}`,
    gameId: null,
  };
}

/** A month or the rest of the season being played: how far it has got, and a stop. */
function SkipProgressLine({ progress, onStop }: { progress: SkipProgress; onStop(): void }) {
  const [stopping, setStopping] = useState(false);
  const date = progress.date
    ? `${Number(progress.date.slice(5, 7))}月${Number(progress.date.slice(8, 10))}日`
    : '';
  const share = progress.total > 0 ? Math.min(1, progress.played / progress.total) : 1;
  return (
    <span className="game-bar__busy game-bar__skip-progress">
      <span className="game-bar__skip-text" role="status" aria-live="polite">
        {progress.saving
          ? `${progress.played}試合を終えました。保存しています…`
          : stopping
            ? '区切りのよいところで止めます…'
            : `試合中… ${progress.played}/${progress.total}試合${date ? `（${date}）` : ''}`}
      </span>
      <span className="game-bar__skip-meter" aria-hidden="true">
        <span className="game-bar__skip-fill" style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
      {progress.mode === 'season' && !stopping && !progress.saving && (
        <button
          type="button"
          className="game-bar__skip-stop"
          onClick={() => {
            setStopping(true);
            onStop();
          }}
        >
          ここで止める
        </button>
      )}
    </span>
  );
}

/** The bar once the user's club has played its last game: the other clubs' makeup games
 * if any are left, then the way on to October (or back to it, or to the winter). */
function SeasonEndActions({
  busy,
  teamColor,
  onFinishLeague,
}: {
  busy: boolean;
  teamColor: string;
  onFinishLeague(): void;
}) {
  const game = useGameState();
  const action = seasonEndAction(game);
  if (!action) return null;
  if (action.kind === 'finishLeague')
    return (
      <>
        <div className="game-bar__next">
          <span className="game-bar__label">自球団の全日程終了</span>
          <span className="game-bar__matchup">他球団の残り {action.remaining}試合</span>
        </div>
        <div className="game-bar__actions game-bar__actions--single">
          <Button
            onClick={onFinishLeague}
            disabled={busy}
            color={teamColor}
            ariaLabel="残り試合を消化（他球団の残り試合を実行してレギュラーシーズンを終える）"
            className="game-bar__primary"
          >
            残り試合を消化
          </Button>
        </div>
      </>
    );
  return (
    <>
      <div className="game-bar__next">
        <span className="game-bar__label">レギュラーシーズン終了</span>
      </div>
      <div className="game-bar__actions game-bar__actions--single">
        <Button
          onClick={() =>
            action.kind === 'postseason' ? game.openPostseason() : game.setScreen('offseason')
          }
          disabled={busy}
          color={teamColor}
          ariaLabel={`${action.label}（${action.kind === 'postseason' ? 'ポストシーズン' : 'オフシーズン'}の画面へ移動）`}
          className="game-bar__primary"
        >
          {action.label}
        </Button>
      </div>
    </>
  );
}

/**
 * Next game (観戦する or 結果だけ), week, month and the rest of the season, reachable from
 * every tab: the bar sticks to the bottom of the screen. After each advance a result flash
 * says how it went, the way a scoreboard lights up after the last out, and stays until the
 * next advance. 観戦する opens the replay first and lights the flash when it closes.
 */
export function GameControlBar({
  beforeAdvance,
}: {
  /** Asked before any game is played (an editor with unsaved changes asks the user); false
   * stops the advance. */
  beforeAdvance?: () => Promise<boolean>;
} = {}) {
  const game = useGameState();
  const { busy: actionBusy, run } = useBusyAction();
  const advanceProgress = useAdvanceProgress();
  const skipProgress = useSkipProgress();
  // A tab that does not hold the saves plays nothing (the banner above says why).
  const busy = actionBusy || advanceProgress !== null || skipProgress !== null || game.readOnly;
  const [flash, setFlash] = useState<Flash | null>(null);
  const seen = useRef<{ year: number; ids: Set<string> } | null>(null);
  // Set when a next-game button is pressed, so only that (not a skip) can open the viewer.
  const pressedNext = useRef<'watch' | 'result' | null>(null);
  // The game being watched, whose result is shown once the viewer closes: worked out then,
  // since the user's calls in a managed game can change it while it is watched.
  const pendingFlash = useRef<{ gameId: string } | null>(null);
  const team = game.playerTeam;
  // The last choice between 観戦する and 結果だけ, remembered as the settings' live watch.
  const { autoLiveWatch, setAutoLiveWatch, managerMode, managerFrequency, skipStops } =
    useSettings();
  const confirm = useConfirm();
  const openLive = useOpenLiveViewer();
  const liveGameId = useLiveGameId();
  const playLogs = game.recentPlayLogs;

  // Compare the user's played games with the last render to find what an advance just
  // played. A new season or a year-by-year auto advance resets the baseline silently.
  useEffect(() => {
    if (!team) return;
    const own = game.season.schedule.filter(
      (scheduled) => scheduled.played && (scheduled.homeKey === team || scheduled.awayKey === team),
    );
    const ids = new Set(own.map((scheduled) => scheduled.id));
    const previous = seen.current;
    seen.current = { year: game.season.year, ids };
    const mode = pressedNext.current;
    if (!previous || previous.year !== game.season.year || advanceProgress) return;
    const fresh = own
      .filter((scheduled) => !previous.ids.has(scheduled.id))
      .sort((first, second) => first.date.localeCompare(second.date));
    if (!fresh.length) return;
    pressedNext.current = null;
    const described = describe(fresh, team, game.standings[team]?.rank);
    if (mode === 'watch' && described.gameId && playLogs[described.gameId]) {
      // No flash and no sound yet: the replay tells the result.
      pendingFlash.current = { gameId: described.gameId };
      if (liveGameId !== described.gameId) openLive(described.gameId);
      return;
    }
    const stop = game.lastSkipStop ?? null;
    setFlash({ key: Date.now(), ...described, stop });
    sound.play(described.tone === 'win' ? 'win' : described.tone === 'loss' ? 'lose' : 'chime');
    // lastSkipStop arrives with the schedule the skip played (and alone changes nothing).
  }, [
    game.season.schedule,
    game.lastSkipStop,
    game.season.year,
    advanceProgress,
    game.standings,
    team,
    openLive,
    playLogs,
    liveGameId,
  ]);

  // The watched game's result, as it finally stands, lights up once its replay closes.
  useEffect(() => {
    const pending = pendingFlash.current;
    if (!pending || liveGameId === pending.gameId) return;
    pendingFlash.current = null;
    const watched = game.season.schedule.find((scheduled) => scheduled.id === pending.gameId);
    if (liveGameId !== null || !team || !watched?.played) return;
    setFlash({ key: Date.now(), ...describe([watched], team, game.standings[team]?.rank) });
  }, [liveGameId, game.season.schedule, game.standings, team]);

  /** Plays the next game; `mode` is remembered for the next time. */
  const playNext = async (mode: 'watch' | 'result') => {
    sound.unlock();
    if (beforeAdvance && !(await beforeAdvance())) return;
    setFlash(null);
    pendingFlash.current = null;
    pressedNext.current = mode;
    setAutoLiveWatch(mode === 'watch');
    run(() =>
      game.simulateNextGame(
        mode === 'watch'
          ? (playedId) => {
              if (playedId) openLive(playedId);
            }
          : undefined,
        { managed: mode === 'watch' && managerMode, frequency: managerFrequency },
      ),
    );
  };
  // The live viewer's end panel (次の試合へ) plays the next game through this same flow.
  useProvideLiveNextGame(playNext);
  const skip = async (mode: 'week' | 'month' | 'season') => {
    if (beforeAdvance && !(await beforeAdvance())) return;
    // The rest of the season is a lot to hand over at one tap: asked first.
    if (
      mode === 'season' &&
      !(await confirm({
        title: 'レギュラーシーズンの残り全試合を進めますか？',
        message:
          '残りの試合をまとめて実行します。設定の「スキップの自動停止」で選んだ出来事が起きると、その日の試合を終えたところで止まります。途中の「ここで止める」でも止められます。',
        confirmLabel: '全試合を進める',
      }))
    )
      return;
    setFlash(null);
    pendingFlash.current = null;
    run(() => game.skip(mode, { stops: skipStops }));
  };

  // Publish the bar's height (result flash included) as --game-bar-h, so other bars fixed
  // to the bottom of the screen, such as the roster compare bar, can sit above it.
  const barObserver = useRef<ResizeObserver | null>(null);
  const barRef = useCallback((element: HTMLDivElement | null) => {
    barObserver.current?.disconnect();
    barObserver.current = null;
    const root = document.documentElement;
    if (!element) {
      root.style.removeProperty('--game-bar-h');
      return;
    }
    const update = () =>
      root.style.setProperty(
        '--game-bar-h',
        `${Math.ceil(element.getBoundingClientRect().height)}px`,
      );
    update();
    if (typeof ResizeObserver === 'undefined') return;
    barObserver.current = new ResizeObserver(update);
    barObserver.current.observe(element);
  }, []);

  if (!team || !game.teams) return null;
  const nextGame = game.season.schedule.find(
    (scheduled) => !scheduled.played && (scheduled.homeKey === team || scheduled.awayKey === team),
  );
  const teamColor = TINFO[team].c;
  // 「月末まで」 plays through the month of the user's next game, or the next month when only
  // a few games of this one are left (monthSkipPlan).
  const skipMonth = monthSkipPlan(game.season.schedule, team)?.month ?? null;
  const matchup = nextGame
    ? nextGame.homeKey === team
      ? `vs ${TINFO[nextGame.awayKey].ab}`
      : `@ ${TINFO[nextGame.homeKey].ab}`
    : '';

  return (
    <div
      className="game-bar"
      ref={barRef}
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
          {/* Last, on a line of its own below the result and its links. */}
          {flash.stop && (
            <span className="game-flash__stop">
              <strong>自動停止：{flash.stop.title}</strong>
              <span>{flash.stop.detail}</span>
            </span>
          )}
        </div>
      )}
      <nav className="game-bar__inner" aria-label="試合進行" id={GAME_BAR_ID} tabIndex={-1}>
        {nextGame ? (
          <>
            <div className="game-bar__next game-bar__next--upcoming">
              <span className="game-bar__label">次の試合</span>
              <span className="game-bar__matchup">
                {nextGame.date.slice(5).replace('-', '/')} {matchup}
                {nextGame.doubleHeaderGame ? ` 第${nextGame.doubleHeaderGame}試合` : ''}
              </span>
            </div>
            <div className="game-bar__actions">
              {/* The last choice is lit in the club color; the other stays one tap away. */}
              <Button
                onClick={() => playNext('watch')}
                disabled={busy}
                color={autoLiveWatch ? teamColor : 'var(--color-surface-muted)'}
                ariaLabel="観戦する（次の試合をライブで観戦）"
                className={`game-bar__primary${autoLiveWatch ? ' game-bar__primary--chosen' : ''}`}
              >
                観戦する
                {/* Phones hide the matchup block above and show the opponent here. */}
                {autoLiveWatch && (
                  <span className="game-bar__primary-matchup" aria-hidden="true">
                    {matchup}
                  </span>
                )}
              </Button>
              <Button
                onClick={() => playNext('result')}
                disabled={busy}
                color={autoLiveWatch ? 'var(--color-surface-muted)' : teamColor}
                ariaLabel="結果だけ（次の試合を実行して結果だけ表示）"
                className={`game-bar__primary${autoLiveWatch ? '' : ' game-bar__primary--chosen'}`}
              >
                結果だけ
                {!autoLiveWatch && (
                  <span className="game-bar__primary-matchup" aria-hidden="true">
                    {matchup}
                  </span>
                )}
              </Button>
              <Button
                onClick={() => skip('week')}
                disabled={busy}
                color="var(--color-surface-muted)"
                ariaLabel="1週（1週間分の試合をスキップ）"
              >
                1週
              </Button>
              <Button
                onClick={() => skip('month')}
                disabled={busy}
                color="var(--color-surface-muted)"
                ariaLabel={`${skipMonth}月末までの試合をスキップ`}
              >
                {skipMonth}月末まで
              </Button>
              <Button
                onClick={() => skip('season')}
                disabled={busy}
                color="var(--color-surface-muted)"
                ariaLabel="全試合（レギュラーシーズンの残り全試合を実行）"
              >
                全試合
              </Button>
            </div>
          </>
        ) : (
          <SeasonEndActions
            busy={busy}
            teamColor={teamColor}
            onFinishLeague={() => skip('season')}
          />
        )}
        {busy &&
          (skipProgress ? (
            <SkipProgressLine progress={skipProgress} onStop={game.cancelSkip} />
          ) : (
            <span className="game-bar__busy" role="status" aria-live="polite">
              {advanceProgress?.saving
                ? '保存しています…'
                : advanceProgress
                  ? 'おまかせ進行中…'
                  : '試合中…'}
            </span>
          ))}
      </nav>
    </div>
  );
}
