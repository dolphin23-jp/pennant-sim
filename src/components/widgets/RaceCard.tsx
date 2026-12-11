import { useEffect, useMemo, useRef, useState } from 'react';

import { CENTRAL, PACIFIC, TINFO } from '../../data';
import {
  CLIMAX_SERIES_SPOTS,
  deriveTeamForm,
  lossesUntilOut,
  MAGIC_SHOWN_FROM_REMAINING,
  magicLit,
  pennantRace,
  raceTimeline,
  trustLabel,
  isDismissalRisk,
  MID_TERM_LABEL,
  difficultyRules,
  type ManagerRecord,
  type ScheduleGame,
  type StandingRecord,
  type TeamKey,
} from '../../engine';
import { sound } from '../../audio/sound';
import { describeRaceCardCommentary } from '../../presentation/prose';
import { useAdvanceProgress, useGameState, useSkipRunning } from '../../state/gameState';
import { readPreference, writePreference } from '../../state/preferenceStore';
import { useSettings } from '../../state/settings';
import { useLiveGameId } from '../live/liveViewerContext';
import { Card, SectionTitle } from '../ui';
import { Term } from './Term';
import { RaceChart } from './RaceChart';
import { RaceReplay } from './RaceReplay';
import { magicLampKey, magicLampStep, parseMagicLamp } from './seasonSignals';

/** How many games left before a series against a close rival is called out. */
const KEY_SERIES_FROM_REMAINING = 45;
/** Games behind (either way) that make a rival "close". */
const CLOSE_RIVAL_GAMES = 3;
/** Losses from elimination at which a chasing club is told how many it has left. */
const ELIMINATION_SHOWN_FROM = 10;

const gamesBehind = (leader: StandingRecord, team: StandingRecord) =>
  (leader.w - team.w + team.l - leader.l) / 2;

/** The next run of games against one league rival, if it starts within the next three. */
function nextSeries(schedule: ScheduleGame[], team: TeamKey, league: readonly TeamKey[]) {
  const upcoming = schedule
    .filter((game) => !game.played && (game.homeKey === team || game.awayKey === team))
    .sort((first, second) => first.date.localeCompare(second.date));
  for (let start = 0; start < Math.min(3, upcoming.length); start += 1) {
    const game = upcoming[start]!;
    const opponent = game.homeKey === team ? game.awayKey : game.homeKey;
    if (!league.includes(opponent)) continue;
    let length = 1;
    while (
      upcoming[start + length] &&
      [upcoming[start + length]!.homeKey, upcoming[start + length]!.awayKey].includes(opponent)
    )
      length += 1;
    return { opponent, length, date: game.date };
  }
  return null;
}

/**
 * The magic number board's 点灯: true once this mount has decided to play the light-up (the
 * CSS runs it a single time). It plays the first time the number is shown for this world,
 * season and club, and again if it went out and lit once more (magicLampStep), as long as a
 * board saw it go out. The decision waits while the live viewer, a skip or おまかせ進行 is
 * running, so it is never spent behind them; a re-render or a remount after it has played
 * does not play it again.
 */
function useMagicLightUp(team: TeamKey, year: number, shown: boolean): boolean {
  const game = useGameState();
  const { reduceEffects } = useSettings();
  const liveGameId = useLiveGameId();
  const skipRunning = useSkipRunning();
  const advancing = useAdvanceProgress() !== null;
  const key = magicLampKey(game.worldId, year, team);
  const [lightingKey, setLightingKey] = useState<string | null>(null);
  useEffect(() => {
    if (!key || liveGameId || skipRunning || advancing) return;
    // Kept with the browser's other preferences: where it can keep nothing, the board only
    // lights up again on a later visit.
    const before = parseMagicLamp(readPreference(key));
    const step = magicLampStep(before, shown);
    if (step.memory && step.memory !== before) writePreference(key, step.memory);
    if (!step.lightUp) return;
    setLightingKey(key);
    if (!reduceEffects) sound.play('chime');
  }, [key, shown, liveGameId, skipRunning, advancing, reduceEffects]);
  return shown && key !== null && lightingKey === key && !reduceEffects;
}

/**
 * The pennant race at a glance: the headline a sports page would lead with (magic number,
 * clinch, games behind), the Climax Series line, a series against a close rival coming
 * up, and the games-behind chart for the whole season.
 */
export function RaceCard({
  schedule,
  standings,
  team,
  manager,
  narration,
  alerts = [],
}: {
  schedule: ScheduleGame[];
  standings: Record<TeamKey, StandingRecord>;
  team: TeamKey;
  /** The owner's goal for the season, shown against where the club stands. */
  manager?: ManagerRecord;
  /**
   * The season's running story, told in place of the card's own one-line commentary: the
   * home screen tells the race once, here, instead of in a banner of its own above it.
   */
  narration?: { tag: string; headline: string; detail: string };
  /** Extra one-line alerts (a title race too close to call), listed with the card's lines. */
  alerts?: readonly string[];
}) {
  const league = CENTRAL.includes(team) ? CENTRAL : PACIFIC;
  const race = useMemo(() => pennantRace(schedule, league), [schedule, league]);
  const timeline = useMemo(() => raceTimeline(schedule, league), [schedule, league]);
  const form = useMemo(() => deriveTeamForm(schedule, team), [schedule, team]);
  const status = race[team];
  const record = standings[team];
  // 順位の推移を再生: the chart's place is taken by the replay while it is open.
  const [replaying, setReplaying] = useState(false);
  const replayButton = useRef<HTMLButtonElement>(null);
  const closeReplay = () => {
    setReplaying(false);
    window.requestAnimationFrame(() => replayButton.current?.focus({ preventScroll: true }));
  };
  const ordered = [...league].sort(
    (first, second) => (standings[first].rank ?? 9) - (standings[second].rank ?? 9),
  );
  const leaderKey = ordered[0]!;
  const secondKey = ordered[1]!;
  const rank = record.rank ?? 9;

  let headline: string;
  let tone: 'gold' | 'hot' | 'cold' | 'plain' = 'plain';
  const secondGapNum = gamesBehind(record, standings[secondKey]);
  // Before the club's first game every club is level: no rank, gap or CS line to show.
  const opened = record.w + record.l + record.d > 0;
  // 8a: once the club's last game is played the goal is settled, not still to chase.
  const finished =
    opened &&
    !schedule.some((game) => !game.played && (game.homeKey === team || game.awayKey === team));
  if (!opened) {
    headline = '開幕前';
  } else if (status.clinchedPennant) {
    headline = 'リーグ優勝';
    tone = 'gold';
  } else if (magicLit(status)) {
    headline = `マジック ${status.magic}`;
    tone = 'hot';
  } else if (rank === 1) {
    headline = secondGapNum > 0 ? `首位 ${secondGapNum.toFixed(1)}差リード` : '首位タイ';
    tone = 'hot';
  } else if (status.eliminatedPennant) {
    headline = status.eliminatedClimax ? 'CS進出の可能性消滅' : '優勝の可能性消滅';
    tone = 'cold';
  } else {
    headline = `首位${TINFO[leaderKey].ab}と ${gamesBehind(standings[leaderKey], record).toFixed(1)}差`;
  }

  const climaxLine = (() => {
    if (!opened || status.clinchedPennant) return null;
    if (status.clinchedClimax) return 'CS進出決定';
    if (status.eliminatedClimax) return null;
    const third = standings[ordered[CLIMAX_SERIES_SPOTS - 1]!];
    const fourth = standings[ordered[CLIMAX_SERIES_SPOTS]!];
    return rank <= CLIMAX_SERIES_SPOTS
      ? `CS圏内（4位と${gamesBehind(record, fourth).toFixed(1)}差）`
      : `CS圏の3位と${gamesBehind(third, record).toFixed(1)}差`;
  })();

  // Chasing: the leader's lit magic number, and how few losses would end the chase.
  const leaderStatus = race[leaderKey];
  const rivalMagic =
    leaderKey !== team && magicLit(leaderStatus) && !leaderStatus.clinchedPennant
      ? `${TINFO[leaderKey].ab}にマジック${leaderStatus.magic}が点灯中`
      : null;
  const eliminationLine = (() => {
    if (rank === 1 || status.remaining > MAGIC_SHOWN_FROM_REMAINING) return null;
    if (!status.eliminatedPennant) {
      const losses = lossesUntilOut(schedule, league, team);
      return losses !== null && losses > 0 && losses <= ELIMINATION_SHOWN_FROM
        ? `あと${losses}敗で優勝の可能性が消滅`
        : null;
    }
    if (status.eliminatedClimax || status.clinchedClimax) return null;
    const losses = lossesUntilOut(schedule, league, team, CLIMAX_SERIES_SPOTS);
    return losses !== null && losses > 0 && losses <= ELIMINATION_SHOWN_FROM
      ? `あと${losses}敗でCS進出の可能性が消滅`
      : null;
  })();

  const series = nextSeries(schedule, team, league);
  const keySeries =
    series &&
    status.remaining <= KEY_SERIES_FROM_REMAINING &&
    !status.clinchedPennant &&
    Math.abs(gamesBehind(standings[series.opponent], record)) <= CLOSE_RIVAL_GAMES
      ? {
          ...series,
          label: [team, series.opponent].every((key) => key === leaderKey || key === secondKey)
            ? '天王山'
            : '直接対決',
        }
      : null;

  const isMagic = !status.clinchedPennant && magicLit(status);
  const seasonYear = Number(schedule[0]?.date.slice(0, 4) || 2026);
  const lightingUp = useMagicLightUp(team, seasonYear, isMagic);
  const raceCommentary = narration
    ? null
    : describeRaceCardCommentary({
        team,
        rank,
        record,
        status,
        leaderKey,
        leaderStatus,
        secondGapNum,
        streak: form.streak,
        year: seasonYear,
      });

  return (
    <Card ariaLabel="ペナントレース" className="race-card">
      <div className="race-card__header">
        <SectionTitle>ペナントレース</SectionTitle>
        <span className="race-card__remaining">残り{status.remaining}試合</span>
      </div>
      <div className={`race-card__headline race-card__headline--${tone}`} role="status">
        {status.clinchedPennant ? (
          <span className="race-pennant-ribbon">
            <span className="race-pennant-ribbon__crown" aria-hidden="true">
              CHAMPIONS
            </span>
            <span>{headline}</span>
          </span>
        ) : isMagic ? (
          <span className={`race-magic-board${lightingUp ? ' race-magic-board--lighting' : ''}`}>
            <span className="race-magic-board__lamp">MAGIC</span>
            {/* An LED dot-matrix panel (season-signals.css): the lit dots are the digits
                seen through a grid of holes, the halo a blurred copy glowing behind them. */}
            <strong
              className={`race-magic-board__digits${status.magic === 1 ? ' race-magic-board__digits--clincher' : ''}`}
            >
              <span className="race-magic-board__halo" aria-hidden="true">
                {status.magic}
              </span>
              <span className="race-magic-board__glyphs">{status.magic}</span>
            </strong>
            {status.magic === 1 && <span className="race-magic-board__ote">王手！</span>}
            {lightingUp && (
              <span className="race-magic-board__flash" aria-hidden="true">
                点灯
              </span>
            )}
          </span>
        ) : (
          headline
        )}
      </div>
      {narration ? (
        <div className="prose-race-card-commentary race-card__story">
          <div className="race-card__story-top">
            <span className="prose-kicker-pill">{narration.tag}</span>
            <strong>{narration.headline}</strong>
          </div>
          <p className="race-card__story-detail">{narration.detail}</p>
        </div>
      ) : (
        <p className="prose-race-card-commentary">{raceCommentary}</p>
      )}
      {manager?.expectation && (
        <div className="race-card__goal">
          <span className="race-card__goal-label">オーナーの目標</span>
          <strong>{manager.expectation.label}</strong>
          {!opened ? (
            <span className="race-card__goal-status">開幕前</span>
          ) : finished ? (
            rank <= manager.expectation.targetRank ? (
              <span className="race-card__goal-status race-card__goal-status--on">目標達成</span>
            ) : (
              <span className="race-card__goal-status race-card__goal-status--off">
                {rank}位で届かず
              </span>
            )
          ) : rank <= manager.expectation.targetRank ? (
            <span className="race-card__goal-status race-card__goal-status--on">達成圏</span>
          ) : (
            <span className="race-card__goal-status race-card__goal-status--off">
              あと{rank - manager.expectation.targetRank}つ順位を上げたい
            </span>
          )}
          <span className="race-card__trust">
            <Term id="trust">信頼度</Term> {manager.trust}・{trustLabel(manager.trust)}
            {isDismissalRisk(manager.trust, manager.difficulty) &&
              `（解任ライン${difficultyRules(manager.difficulty).dismissalTrust}）`}
          </span>
        </div>
      )}
      {manager?.midTerm && manager.midTerm.teamKey === team && (
        <div className="race-card__goal race-card__goal--plan">
          <span className="race-card__goal-label">
            <Term id="midTermPlan">中期計画</Term>
          </span>
          <strong>{MID_TERM_LABEL[manager.midTerm.kind]}</strong>
          <span className="race-card__goal-status">
            {manager.midTerm.fromYear}〜{manager.midTerm.toYear}年
            {(() => {
              const year = schedule[0] ? Number(schedule[0].date.slice(0, 4)) : null;
              const left = year === null ? null : manager.midTerm.toYear - year + 1;
              return left !== null && left > 0 ? `（今季を含めあと${left}季）` : '';
            })()}
          </span>
        </div>
      )}
      <div className="race-card__lines">
        {rivalMagic && <span className="race-card__line race-card__line--rival">{rivalMagic}</span>}
        {eliminationLine && (
          <span className="race-card__line race-card__line--danger">{eliminationLine}</span>
        )}
        {climaxLine && <span className="race-card__line">{climaxLine}</span>}
        {alerts.map((line) => (
          <span key={line} className="race-card__line race-card__line--key">
            {line}
          </span>
        ))}
        {keySeries && (
          <span className="race-card__line race-card__line--key">
            {keySeries.label}：{Number(keySeries.date.slice(5, 7))}/
            {Number(keySeries.date.slice(8, 10))}から
            {TINFO[keySeries.opponent].ab}と{keySeries.length}連戦
          </span>
        )}
      </div>
      {replaying ? (
        <RaceReplay schedule={schedule} league={league} ownTeam={team} onClose={closeReplay} />
      ) : (
        <>
          {timeline.length >= 2 && (
            <div className="race-replay-open">
              <button
                ref={replayButton}
                type="button"
                className="race-replay-open__button"
                onClick={() => setReplaying(true)}
              >
                <span className="race-replay-open__icon" aria-hidden="true" />
                順位の推移を再生
              </button>
            </div>
          )}
          <RaceChart timeline={timeline} teams={league} ownTeam={team} />
        </>
      )}
    </Card>
  );
}
