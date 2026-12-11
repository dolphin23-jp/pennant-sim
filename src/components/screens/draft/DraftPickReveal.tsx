import { useEffect, type CSSProperties } from 'react';

import { TINFO } from '../../../data';
import type { Player, TeamKey } from '../../../engine';
import { roleLabel } from '../../../state/offseasonView';
import { TeamCrest } from '../../widgets/TeamCrest';

/** How long the announcement holds before it clears itself. */
const REVEAL_MS = { first: 3200, later: 2400 } as const;

/**
 * The announcement of a pick the user's club has made: the draft hall's blank screen lights
 * up with 選択希望選手 and the name, and the seal comes down on the corner. For a first-round
 * nomination no one else made (a contested one has the lottery's own reveal) and for every
 * later round. It clears itself, on a click or on Escape, and the draft goes on under it.
 * DraftScreen leaves it out under 演出を控えめに.
 */
export function DraftPickReveal({
  player,
  round,
  team,
  onDone,
}: {
  player: Player;
  round: number;
  team: TeamKey;
  onDone(): void;
}) {
  const info = TINFO[team];
  const first = round === 1;

  useEffect(() => {
    const timer = window.setTimeout(onDone, first ? REVEAL_MS.first : REVEAL_MS.later);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [first, onDone]);

  return (
    <div
      className="draft-reveal"
      role="presentation"
      onClick={onDone}
      style={{ '--draft-team-color': info.c } as CSSProperties}
    >
      <div className="draft-reveal__stage" role="status">
        <span className="draft-reveal__spot" aria-hidden="true" />
        <div className="draft-reveal__screen">
          <p className="draft-reveal__eyebrow">
            {first ? '第1巡 単独指名' : `第${round}巡`} 選択希望選手
          </p>
          <p className="draft-reveal__name">{player.name}</p>
          <p className="draft-reveal__meta">
            {roleLabel(player)} ・ {player.age}歳 ・ {player.draftOrigin ?? 'アマチュア'}
          </p>
        </div>
        <p className="draft-reveal__team">
          <TeamCrest teamKey={team} size={26} />
          <span>{info.n}</span>
        </p>
        <span className="draft-reveal__seal" aria-hidden="true">
          <span className="draft-reveal__seal-text">{first ? '交渉権\n確定' : '指名'}</span>
        </span>
      </div>
    </div>
  );
}
