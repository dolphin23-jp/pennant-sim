import { useEffect, useRef, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import type { TeamKey } from '../../engine';
import { HeroPodiumCard } from './HeroPodiumCard';
import type { HeroPodium } from './heroPodium';
import type { EndRecord, EndSummary, GameOutcome } from './liveEndSummary';
import { liveTeam, type LiveGame } from './liveTimeline';

const OUTCOME_TEXT: Record<GameOutcome, string> = { win: '勝利', loss: '敗戦', tie: '引き分け' };

const rankText = (rank: number) => (rank === 1 ? '首位' : `${rank}位`);

function recordText(record: EndRecord): string {
  const parts = [`${record.w}勝${record.l}敗${record.d ? `${record.d}分` : ''}`];
  if (record.rank !== null) {
    const moved = record.rankBefore !== null && record.rankBefore !== record.rank;
    parts.push(
      moved ? `${rankText(record.rankBefore!)}→${rankText(record.rank)}` : rankText(record.rank),
    );
    if (record.rank > 1 && record.gb && record.gb !== '-') parts.push(`首位と${record.gb}差`);
  }
  return parts.join(' ・ ');
}

/**
 * The end of the replay: the result, the winning, losing and save pitchers, who stood out,
 * and where the user's club stands now, with the way on: the next game (観戦する or 結果だけ,
 * as last chosen), the box score, the replay again, or back to the season. The final line
 * score stays lit on the board above.
 */
export function LiveEndPanel({
  game,
  end,
  ownTeam,
  podium,
  animate,
  next,
  onNext,
  onDetail,
  onReplay,
  onClose,
}: {
  game: LiveGame;
  end: EndSummary;
  /** The win's hero, for the お立ち台 (F3). */
  podium: HeroPodium | null;
  /** Effects on: the podium's flashes and confetti play. */
  animate: boolean;
  /** The user's club: its color leads the panel's main button. */
  ownTeam: TeamKey | null;
  /** The next game and how it will be played, when 次の試合へ can play it. */
  next: { matchup: string; watch: boolean } | null;
  onNext(): void;
  onDetail: (() => void) | null;
  onReplay(): void;
  onClose(): void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The replay controls are gone: take focus so the keyboard and screen readers follow.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  const teams = [
    { key: game.awayKey, runs: end.final.away },
    { key: game.homeKey, runs: end.final.home },
  ];
  return (
    <section
      className={`live-end live-end--${end.outcome ?? 'neutral'}`}
      aria-labelledby="live-end-title"
      style={
        end.outcome && ownTeam ? ({ '--live-bat': TINFO[ownTeam].c } as CSSProperties) : undefined
      }
    >
      <div className="live-end__body">
        <h2 id="live-end-title" ref={headingRef} tabIndex={-1} className="live-end__title">
          <span className="live-end__kicker">試合終了</span>
          {end.outcome && <span className="live-end__outcome">{OUTCOME_TEXT[end.outcome]}</span>}
        </h2>
        <p className="live-end__score">
          {teams.map((team, index) => (
            <span key={team.key} className="live-end__side">
              {index === 1 && (
                <span className="live-end__dash" aria-hidden="true">
                  -
                </span>
              )}
              <span
                className="live-end__team"
                style={{ '--team': liveTeam(game, team.key).c } as CSSProperties}
              >
                {liveTeam(game, team.key).ab}
              </span>
              <b className="live-end__runs">{team.runs}</b>
            </span>
          ))}
        </p>
        {end.notes.length > 0 && <p className="live-end__notes">{end.notes.join(' ・ ')}</p>}
        {end.feats.map((feat) => (
          <p key={feat} className="live-end__feat">
            {feat}
          </p>
        ))}
        {podium && end.outcome !== 'loss' && end.outcome !== 'tie' && (
          <HeroPodiumCard podium={podium} animate={animate} />
        )}
        {end.decisions.length > 0 && (
          <dl className="live-end__decisions" aria-label="責任投手">
            {end.decisions.map((decision) => (
              <div key={decision.label} className="live-end__decision">
                <dt
                  className={`live-end__mark live-end__mark--${decision.label === 'S' ? 'save' : decision.label === '勝' ? 'win' : 'loss'}`}
                >
                  {decision.label}
                </dt>
                <dd>
                  <strong>{decision.name}</strong>
                  {decision.detail && <span>（{decision.detail}）</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {end.performers.length > 0 && (
          <div className="live-end__performers">
            <h3 className="live-end__heading">活躍した選手</h3>
            <ul>
              {end.performers.map((performer) => (
                <li key={performer.playerId}>
                  <span
                    className="live-end__team live-end__team--small"
                    style={{ '--team': TINFO[performer.team].c } as CSSProperties}
                  >
                    {TINFO[performer.team].ab}
                  </span>
                  <strong>{performer.name}</strong>
                  <span className="live-end__performer-line">{performer.line}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {end.record && (
          <p className="live-end__record">
            <span className="live-end__heading">{TINFO[end.record.team].ab}の成績</span>
            <span>{recordText(end.record)}</span>
          </p>
        )}
      </div>
      <nav className="live-end__actions" aria-label="試合後の操作">
        {next && (
          <button
            type="button"
            className="live__button live__button--primary live-end__next"
            onClick={onNext}
            aria-label={`次の試合（${next.matchup}）を${next.watch ? 'ライブで観戦' : '結果だけ表示'}`}
          >
            次の試合へ
            <small>
              {next.matchup} ・ {next.watch ? '観戦する' : '結果だけ'}
            </small>
          </button>
        )}
        {onDetail && (
          <button type="button" className="live__button" onClick={onDetail}>
            試合詳細
          </button>
        )}
        <button type="button" className="live__button" onClick={onReplay}>
          もう一度
        </button>
        <button type="button" className="live__button" onClick={onClose}>
          閉じる
        </button>
      </nav>
    </section>
  );
}
