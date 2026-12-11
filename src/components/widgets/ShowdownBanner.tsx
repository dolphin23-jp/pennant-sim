import { useEffect, type CSSProperties } from 'react';

import { sound } from '../../audio/sound';
import { ballparkFor, TINFO } from '../../data';
import type { TeamKey } from '../../engine';
import { showdownSeenKey, type Showdown } from './showdown';
import { TeamCrest } from './TeamCrest';
import { useFirstView } from './useFirstView';

/** The two crests meet at 0.4 s (season-moments.css): the stamp sounds then. */
const COLLIDE_AT_MS = 400;

const monthDay = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/**
 * 天王山: the league's top two meeting late in the season with the pennant between them
 * (showdown.ts). The banner over the next game: the leader's and the second club's crests
 * fly in and collide with a spark, and 「天王山」 is stamped between them; then the gap,
 * the dates and the park. The collision plays the first time each series' banner comes into
 * view in this browser (useFirstView); afterwards, and under 演出を控えめに, it stands still.
 */
export function ShowdownBanner({
  showdown,
  ownTeam,
  worldId,
}: {
  showdown: Showdown;
  ownTeam: TeamKey | null;
  worldId: string;
}) {
  const { ref, state } = useFirstView<HTMLElement>(showdownSeenKey(worldId, showdown));
  useEffect(() => {
    if (state !== 'showing') return;
    const timer = window.setTimeout(() => sound.play('stamp'), COLLIDE_AT_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  const leader = TINFO[showdown.leader];
  const second = TINFO[showdown.second];
  const own = ownTeam === showdown.leader || ownTeam === showdown.second;
  const nextGame = showdown.games.find((game) => !game.played) ?? showdown.games[0]!;
  const park = ballparkFor(nextGame.homeKey).name;
  // Half games stay (1.5ゲーム差); whole ones read as the papers print them (3ゲーム差).
  const gap = showdown.gap === 0 ? 'ゲーム差なし' : `${showdown.gap}ゲーム差`;
  const when =
    showdown.played > 0
      ? `第${showdown.played + 1}戦 ${monthDay(nextGame.date)}`
      : `${monthDay(showdown.nextDate)}から${showdown.games.length}連戦`;

  return (
    <section
      ref={ref}
      className={`showdown-banner showdown-banner--${state}${own ? ' showdown-banner--own' : ''}`}
      aria-label={`天王山：首位${leader.n}対2位${second.n}、${gap}。${when}、${park}`}
      style={{ '--sd-left': leader.c, '--sd-right': second.c } as CSSProperties}
    >
      <div className="showdown-banner__stage" aria-hidden="true">
        <span className="showdown-banner__crest showdown-banner__crest--left">
          <TeamCrest teamKey={showdown.leader} size={56} />
        </span>
        <span className="showdown-banner__spark" />
        <strong className="showdown-banner__word">天王山</strong>
        <span className="showdown-banner__crest showdown-banner__crest--right">
          <TeamCrest teamKey={showdown.second} size={56} />
        </span>
      </div>
      <div className="showdown-banner__text" aria-hidden="true">
        <p className="showdown-banner__kicker">
          {own ? '首位攻防・直接対決' : '首位攻防'}
          <span className="showdown-banner__gap">{gap}</span>
        </p>
        <p className="showdown-banner__match">
          <span
            className={`showdown-banner__club${showdown.leader === ownTeam ? ' showdown-banner__club--own' : ''}`}
          >
            首位 {leader.ab}
          </span>
          <span className="showdown-banner__vs">vs</span>
          <span
            className={`showdown-banner__club${showdown.second === ownTeam ? ' showdown-banner__club--own' : ''}`}
          >
            2位 {second.ab}
          </span>
        </p>
        <p className="showdown-banner__when">
          {when}・{park}
        </p>
      </div>
    </section>
  );
}
