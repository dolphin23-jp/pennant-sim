import type { CSSProperties } from 'react';

import { TINFO } from '../../data';
import type { TeamKey } from '../../engine';
import { basesLabel, type LiveBoard } from './liveScoreboard';
import type { Bases, LiveGame } from './liveTimeline';

/** The three bases as a broadcast's corner diamond: second on top, first on the right. */
const DIAMOND_BASES = [
  { x: 28.5, y: 18 },
  { x: 18, y: 7.5 },
  { x: 7.5, y: 18 },
];

export function BaseDiamond({ bases }: { bases: Bases }) {
  return (
    <svg className="live-diamond" viewBox="0 0 36 26" role="img" aria-label={basesLabel(bases)}>
      {DIAMOND_BASES.map((base, index) => (
        <rect
          key={index}
          x={base.x - 4.5}
          y={base.y - 4.5}
          width="9"
          height="9"
          rx="0.8"
          transform={`rotate(45 ${base.x} ${base.y})`}
          className={
            bases[index] ? 'live-diamond__base live-diamond__base--on' : 'live-diamond__base'
          }
        />
      ))}
    </svg>
  );
}

const TOTALS = [
  { key: 'runs', label: 'R', title: '得点' },
  { key: 'hits', label: 'H', title: '安打' },
  { key: 'errors', label: 'E', title: '失策' },
] as const;

/**
 * The live viewer's scoreboard: runs by inning with R, H and E, and beside it the runners,
 * the count and outs, the inning and the pitcher's pitch count, so the situation stays in
 * view whether the plate or the field is shown.
 */
export function LiveScoreboard({
  game,
  board,
  current,
  battingKey,
  homeX,
  count,
  status,
  pitchCount,
}: {
  game: LiveGame;
  board: LiveBoard;
  /** The half-inning being played, for its lamp; null before the first pitch. */
  current: { inning: number; isBot: boolean } | null;
  battingKey: TeamKey | null;
  /** The bottom of the last inning was not needed. */
  homeX: boolean;
  count: { balls: number; strikes: number };
  /** 「7回裏」, 「試合前」 or 「試合終了」. */
  status: string;
  /** The pitcher's pitches: null when the log lacks them, undefined to leave it out. */
  pitchCount?: number | null;
}) {
  return (
    <header className="live__board" aria-label="スコアボード">
      <table className="live__line">
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">球団</span>
            </th>
            {Array.from({ length: board.innings }, (_, index) => (
              <th scope="col" key={index}>
                {index + 1}
              </th>
            ))}
            {TOTALS.map((total) => (
              <th
                key={total.key}
                scope="col"
                title={total.title}
                aria-label={total.title}
                className={`live__total live__total--${total.key}`}
              >
                {total.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(['away', 'home'] as const).map((side) => {
            const key = side === 'away' ? game.awayKey : game.homeKey;
            return (
              <tr key={side} className={battingKey === key ? 'live__batting' : ''}>
                <th scope="row" style={{ '--team': TINFO[key].c } as CSSProperties}>
                  {TINFO[key].ab}
                </th>
                {board.line[side].map((runs, index) => {
                  const now =
                    current && current.inning === index + 1 && (side === 'home') === current.isBot;
                  const x = homeX && side === 'home' && index === board.innings - 1;
                  return (
                    <td key={index} className={now ? 'live__lamp--now' : ''}>
                      {x ? 'X' : (runs ?? '')}
                    </td>
                  );
                })}
                {TOTALS.map((total) => (
                  <td key={total.key} className={`live__total live__total--${total.key}`}>
                    {board[total.key][side]}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="live__situation">
        <BaseDiamond bases={board.bases} />
        {/* A label on a plain div is not read: the count is said in words instead (not live,
            so it is not read out at every pitch; the viewer's status line says the plays). */}
        <div className="live__bso">
          <span className="visually-hidden">
            {`カウント ${count.balls}ボール${count.strikes}ストライク、${board.outs}アウト`}
          </span>
          {(
            [
              ['B', count.balls, 3, 'ball'],
              ['S', count.strikes, 2, 'strike'],
              ['O', board.outs, 2, 'out'],
            ] as const
          ).map(([label, value, lamps, tone]) => (
            <div key={label} className="live__bso-row" aria-hidden="true">
              <span>{label}</span>
              {Array.from({ length: lamps }, (_, index) => (
                <i
                  key={index}
                  className={
                    index < value ? `live__bso-lamp live__bso-lamp--${tone}` : 'live__bso-lamp'
                  }
                />
              ))}
            </div>
          ))}
        </div>
        <div className="live__status">
          <span className="live__status-half">{status}</span>
          {pitchCount !== undefined && (
            <span
              className="live__status-pitches"
              aria-label={`投手の球数 ${pitchCount ?? '不明'}`}
            >
              球数 <b>{pitchCount ?? '—'}</b>
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
