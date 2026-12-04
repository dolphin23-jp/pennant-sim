import { useMemo, useState } from 'react';

import { TINFO } from '../../data';
import { runsByEvent, outsLabelJa } from '../../engine';
import {
  describeBallparkFlavor,
  describeBenchDecision,
  describeLivePlay,
} from '../../presentation/prose';
import type { GamePlayLog, PlayLogDecision, PlayLogHalfInning, Player } from '../../engine';
import { useOptionalGameState } from '../../state/gameState';
import { Button, Card, SectionTitle, teamTextColor } from '../ui';

const DECISION_LABEL: Record<PlayLogDecision['type'], string> = {
  pitchingChange: '継投',
  bunt: 'バント',
  steal: '盗塁',
  pinchHitter: '代打',
  pinchRunner: '代走',
  defensiveSub: '守備交代',
};

function Bases({ bases }: { bases?: [boolean, boolean, boolean] }) {
  if (!bases) return null;
  const label = bases.every((occupied) => !occupied)
    ? '走者なし'
    : `走者${bases
        .map((occupied, index) => (occupied ? `${index + 1}` : ''))
        .filter(Boolean)
        .join('・')}塁`;
  return (
    <span className="pbp-bases" aria-label={label} title={label}>
      {[1, 2, 0].map((index) => (
        <span
          key={index}
          className={`pbp-base pbp-base--${index + 1}${bases[index] ? ' pbp-base--on' : ''}`}
        />
      ))}
    </span>
  );
}

function HalfInning({
  half,
  log,
  runs,
  isLastHalf,
  playerMap,
  yearlyStats,
}: {
  half: PlayLogHalfInning;
  log: GamePlayLog;
  /** Runs scored on each event, aligned with half.events. */
  runs: readonly number[];
  isLastHalf: boolean;
  playerMap: ReadonlyMap<string, Player>;
  yearlyStats?: Record<string, Array<{ teamKey: string }>>;
}) {
  const team = TINFO[half.battingTeam];
  const fieldingKey = half.battingTeam === log.homeKey ? log.awayKey : log.homeKey;
  return (
    <section className="pbp-half" aria-label={`${half.inning}回${half.isBot ? '裏' : '表'}`}>
      <header className="pbp-half__header">
        <strong>
          {half.inning}回{half.isBot ? '裏' : '表'}
        </strong>
        <span style={{ color: teamTextColor(team.c), fontWeight: 800 }}>{team.ab}の攻撃</span>
        <span className="pbp-half__runs">{half.runs > 0 ? `${half.runs}点` : '無得点'}</span>
      </header>
      <ol className="pbp-events">
        {half.events.map((event, index) => {
          if ('play' in event) {
            const batterObj = playerMap.get(event.play.batterId) ?? null;
            const pitcherObj = event.play.pitcherId
              ? (playerMap.get(event.play.pitcherId) ?? null)
              : null;
            const isWalkoff =
              isLastHalf &&
              half.isBot &&
              half.inning >= 9 &&
              index === half.events.length - 1 &&
              (runs[index] ?? 0) > 0 &&
              event.play.home > event.play.away;
            const formerClubRevenge = Boolean(
              (batterObj?.faFrom && batterObj.faFrom === fieldingKey) ||
              yearlyStats?.[event.play.batterId]?.some((r) => r.teamKey === fieldingKey),
            );
            const broadcastLine = describeLivePlay(event.play, {
              gameId: log.gameId,
              inning: half.inning,
              isBot: half.isBot,
              playIndex: index,
              homeKey: log.homeKey,
              batter: batterObj,
              pitcher: pitcherObj,
              isWalkoff,
              formerClubRevenge,
            });
            return (
              <li key={index} className="pbp-play">
                <span className="pbp-play__situation">
                  {event.play.outsBefore !== undefined && outsLabelJa(event.play.outsBefore)}
                  <Bases bases={event.play.basesBefore} />
                </span>
                <span className="pbp-play__desc">
                  <span>{event.play.desc}</span>
                  <span className="prose-pbp-commentary">{broadcastLine}</span>
                </span>
                {/* Whenever the score changes, RBI or not (a run on an error or a double play). */}
                {(runs[index] ?? 0) > 0 && (
                  <span className="pbp-play__score">
                    {TINFO[log.awayKey].ab} {event.play.away} - {event.play.home}{' '}
                    {TINFO[log.homeKey].ab}
                  </span>
                )}
              </li>
            );
          }
          const benchProse = describeBenchDecision(event.decision, log.gameId, half.inning, index);
          return (
            <li key={index} className="pbp-decision">
              <span className="pbp-decision__label">
                {TINFO[event.decision.teamKey].ab}・{DECISION_LABEL[event.decision.type]}
              </span>
              <span>
                {event.decision.type === 'pitchingChange'
                  ? `${event.decision.playerName}が登板`
                  : event.decision.type === 'pinchHitter'
                    ? `代打・${event.decision.playerName}`
                    : event.decision.type === 'pinchRunner'
                      ? `代走・${event.decision.playerName}`
                      : event.decision.type === 'defensiveSub'
                        ? `${event.decision.playerName}が守備に就く`
                        : `${event.decision.playerName}`}
                {event.decision.success === true && '（成功）'}
                {event.decision.success === false && '（失敗）'}
                <span className="pbp-decision__reason">{event.decision.reason}</span>
                <span className="prose-pbp-commentary">{benchProse}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * The game half-inning by half-inning, with the managers' moves where they happened.
 * 観戦モード reveals one half-inning at a time, so a game can be followed as it went.
 */
export function PlayByPlay({ log }: { log: GamePlayLog }) {
  const ctx = useOptionalGameState();
  const [watching, setWatching] = useState(false);
  const [shown, setShown] = useState(1);
  const halves = watching ? log.halves.slice(0, shown) : log.halves;
  const runs = useMemo(() => runsByEvent(log), [log]);
  const finished = !watching || shown >= log.halves.length;
  const playerMap = useMemo(() => {
    const map = new Map<string, Player>();
    if (ctx?.teams) {
      for (const tk of [log.awayKey, log.homeKey]) {
        const club = ctx.teams[tk];
        if (!club) continue;
        for (const p of club.pitchers) map.set(p.id, p);
        for (const f of club.fielders) map.set(f.id, f);
      }
    }
    return map;
  }, [ctx?.teams, log.awayKey, log.homeKey]);
  const parkFlavor = useMemo(
    () => describeBallparkFlavor(log.homeKey, log.gameId),
    [log.homeKey, log.gameId],
  );
  return (
    <Card ariaLabel="プレイバイプレイ">
      <div className="pbp-toolbar">
        <SectionTitle>プレイバイプレイ</SectionTitle>
        <div className="pbp-toolbar__actions">
          {watching ? (
            <Button
              onClick={() => setWatching(false)}
              color="var(--color-surface-muted)"
              ariaLabel="観戦モードを終えて全体を表示"
            >
              全体を表示
            </Button>
          ) : (
            <Button
              onClick={() => {
                setShown(1);
                setWatching(true);
              }}
              ariaLabel="1イニングずつ観戦する"
            >
              1イニングずつ観る
            </Button>
          )}
        </div>
      </div>
      <div className="prose-park-banner">{parkFlavor}</div>
      <div className="pbp-list">
        {halves.map((half, index) => (
          <HalfInning
            key={`${half.inning}:${half.isBot}`}
            half={half}
            log={log}
            runs={runs[index] ?? []}
            isLastHalf={index === log.halves.length - 1}
            playerMap={playerMap}
            yearlyStats={ctx?.yearlyStats}
          />
        ))}
      </div>
      {watching && (
        <div className="pbp-toolbar__actions" style={{ marginTop: 10 }}>
          <Button
            onClick={() => setShown((count) => Math.min(log.halves.length, count + 1))}
            disabled={finished}
            ariaLabel="次の攻撃を表示"
          >
            {finished ? '試合終了' : '次の攻撃へ'}
          </Button>
          {!finished && (
            <Button
              onClick={() => setShown(log.halves.length)}
              color="var(--color-surface-muted)"
              ariaLabel="試合の最後まで表示"
            >
              最後まで
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
