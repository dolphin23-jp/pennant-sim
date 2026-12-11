import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { sound } from '../../audio/sound';
import { TINFO } from '../../data';
import type { ScheduleGame, TeamKey } from '../../engine';
import { useSettings } from '../../state/settings';
import {
  raceReplayFrames,
  raceReplayKeyDays,
  replayClinch,
  replayDate,
  replayFrameText,
  replayGamesBehind,
  replayStepMs,
  REPLAY_PAUSE_MS,
} from './raceReplay';
import { TeamCrest } from './TeamCrest';

/**
 * 順位の推移を再生: the season so far in about 25 seconds. The league's six crests stand
 * as a ladder that reorders day by day with each club's record and games behind, a date
 * runs above it, and on the days that told the story (首位交代, the user's club taking or
 * losing first, the clinch, the latest day) the replay holds with a caption. It can be
 * paused, skipped to the end, or stepped through by hand with the slider and the 節目
 * buttons. Under 演出を控えめに it opens on the latest day, nothing moves by itself, and the
 * same controls step through it.
 */
export function RaceReplay({
  schedule,
  league,
  ownTeam,
  onClose,
}: {
  schedule: ScheduleGame[];
  league: readonly TeamKey[];
  ownTeam: TeamKey;
  onClose(): void;
}) {
  const { reduceEffects } = useSettings();
  const frames = useMemo(() => raceReplayFrames(schedule, league), [schedule, league]);
  const complete = useMemo(
    () =>
      !schedule.some(
        (game) => !game.played && (league.includes(game.homeKey) || league.includes(game.awayKey)),
      ),
    [schedule, league],
  );
  const clinch = useMemo(() => replayClinch(schedule, league), [schedule, league]);
  const keyDays = useMemo(
    () => raceReplayKeyDays(frames, { ownTeam, clinch, complete }),
    [frames, ownTeam, clinch, complete],
  );
  const last = Math.max(0, frames.length - 1);
  const stepMs = replayStepMs(frames.length, keyDays.filter((day) => day.index !== last).length);
  const maxGb = useMemo(
    () => Math.max(1, ...frames.flatMap((frame) => Object.values(frame.gamesBehind))),
    [frames],
  );

  const [index, setIndex] = useState(() => (reduceEffects ? last : 0));
  const [playing, setPlaying] = useState(!reduceEffects);
  const at = Math.min(index, last);
  const frame = frames[at];
  const keyDay = keyDays.find((day) => day.index === at);
  // The latest caption reached stays up (dimmed) until the next one.
  const story = [...keyDays].reverse().find((day) => day.index <= at);
  const firstButton = useRef<HTMLButtonElement>(null);
  const sounded = useRef<number | null>(null);

  useEffect(() => {
    firstButton.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!playing || reduceEffects) return;
    if (at >= last) {
      setPlaying(false);
      return;
    }
    if (keyDay && sounded.current !== at) {
      sounded.current = at;
      if (keyDay.team === ownTeam && keyDay.kind === 'clinch') sound.play('fanfare');
      else if (keyDay.kind === 'ownFirst') sound.play('chime');
    }
    const timer = window.setTimeout(
      () => setIndex((current) => Math.min(current + 1, last)),
      keyDay ? REPLAY_PAUSE_MS : stepMs,
    );
    return () => window.clearTimeout(timer);
  }, [playing, reduceEffects, at, last, keyDay, stepMs, ownTeam]);

  if (!frame) return null;

  const play = () => {
    if (at >= last) {
      sounded.current = null;
      setIndex(0);
    }
    setPlaying(true);
  };
  const goTo = (next: number) => {
    setPlaying(false);
    setIndex(Math.min(last, Math.max(0, next)));
  };
  const previousKey = [...keyDays].reverse().find((day) => day.index < at);
  const nextKey = keyDays.find((day) => day.index > at);
  const opening = replayDate(frames[0]!.date);

  return (
    <div
      className={`race-replay${playing ? ' race-replay--playing' : ''}`}
      role="region"
      aria-label="順位の推移の再生"
      style={{ '--replay-step': `${Math.min(stepMs * 2, 400)}ms` } as CSSProperties}
    >
      <div className="race-replay__head">
        <div className="race-replay__date" aria-hidden="true">
          <span className="race-replay__date-text">{replayDate(frame.date)}</span>
          <span className="race-replay__track">
            <span
              className="race-replay__progress"
              style={{ '--progress': last ? at / last : 1 } as CSSProperties}
            />
          </span>
        </div>
        <p
          className={`race-replay__caption${story ? ` race-replay__caption--${story.kind}` : ''}${keyDay ? ' race-replay__caption--live' : ''}`}
          role="status"
        >
          {story ? story.caption : `${opening} 開幕`}
        </p>
      </div>
      <div
        className="race-replay__ladder"
        aria-hidden="true"
        style={{ '--rows': league.length } as CSSProperties}
      >
        {league.map((team) => {
          const rank = frame.order.indexOf(team);
          const record = frame.records[team]!;
          const gb = frame.gamesBehind[team] ?? 0;
          return (
            <div
              key={team}
              className={`race-replay__row${team === ownTeam ? ' race-replay__row--own' : ''}${rank === 0 ? ' race-replay__row--top' : ''}`}
              style={
                {
                  '--rank': rank,
                  '--team-color': TINFO[team].c,
                  '--gb-share': Math.min(1, Math.max(0, gb) / maxGb),
                } as CSSProperties
              }
            >
              <span className="race-replay__rank">{rank + 1}</span>
              <TeamCrest teamKey={team} size={28} className="race-replay__crest" />
              <span className="race-replay__name">{TINFO[team].ab}</span>
              <span className="race-replay__record">
                {record.w}勝{record.l}敗{record.d ? `${record.d}分` : ''}
              </span>
              <span className="race-replay__gap">
                <span className="race-replay__gap-bar" />
                <span className="race-replay__gap-text">{replayGamesBehind(frame, team)}</span>
              </span>
            </div>
          );
        })}
      </div>
      <p className="visually-hidden">{replayFrameText(frame)}</p>
      <div className="race-replay__controls">
        {!reduceEffects && (
          <button
            ref={firstButton}
            type="button"
            className="race-replay__button race-replay__button--main"
            onClick={() => (playing ? setPlaying(false) : play())}
          >
            {playing ? '一時停止' : at >= last ? 'もう一度再生' : '再生'}
          </button>
        )}
        <button
          ref={reduceEffects ? firstButton : undefined}
          type="button"
          className="race-replay__button"
          onClick={() => previousKey && goTo(previousKey.index)}
          disabled={!previousKey}
        >
          ◀ 前の節目
        </button>
        <button
          type="button"
          className="race-replay__button"
          onClick={() => nextKey && goTo(nextKey.index)}
          disabled={!nextKey}
        >
          次の節目 ▶
        </button>
        {!reduceEffects && (
          <button
            type="button"
            className="race-replay__button"
            onClick={() => goTo(last)}
            disabled={at >= last}
          >
            最後まで
          </button>
        )}
        <button type="button" className="race-replay__button" onClick={onClose}>
          グラフに戻る
        </button>
      </div>
      <input
        type="range"
        className="race-replay__scrub"
        min={0}
        max={last}
        step={1}
        value={at}
        onChange={(event) => goTo(Number(event.currentTarget.value))}
        aria-label="日付を選ぶ"
        aria-valuetext={replayDate(frame.date)}
      />
    </div>
  );
}
