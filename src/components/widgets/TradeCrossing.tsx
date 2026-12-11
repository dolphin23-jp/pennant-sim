import { useEffect, useRef, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import type { TeamKey } from '../../engine';
import type { TradeOffer } from '../../state/offseason';
import { tradeSides, tradeSummary, type TradeSide } from './ceremonyModel';
import { TeamCrest } from './TeamCrest';

/** How long the crossing holds before it clears by itself. */
const CROSSING_MS = 2600;

function Chips({ side }: { side: TradeSide }) {
  const items = [...side.players, ...(side.cash ? [side.cash] : [])];
  return (
    <div className="trade-crossing__chips">
      {items.length ? (
        items.map((item, index) => (
          <span
            key={`${item}:${index}`}
            className={`trade-crossing__chip${side.cash === item ? ' trade-crossing__chip--cash' : ''}`}
          >
            {item}
          </span>
        ))
      ) : (
        <span className="trade-crossing__chip trade-crossing__chip--none">なし</span>
      )}
    </div>
  );
}

/**
 * トレード成立: the two clubs' crests fly in from either side and meet in the middle with a
 * flash, the players cross over (those the user's club sends away to the partner's side,
 * those it gets back the other way), and 「トレード成立」 lands (ceremony.css). It clears
 * itself, or on a click or Escape; the trade is already made under it. The callers leave it
 * out when effects are reduced.
 */
export function TradeCrossing({
  offer,
  playerTeam,
  onDone,
}: {
  offer: TradeOffer;
  playerTeam: TeamKey;
  onDone(): void;
}) {
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });

  useEffect(() => {
    const timer = window.setTimeout(() => doneRef.current(), CROSSING_MS);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') doneRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const own = TINFO[playerTeam];
  const partner = TINFO[offer.fromTeam];
  const sides = tradeSides(offer);

  return (
    <div
      className="trade-crossing"
      role="presentation"
      onClick={() => doneRef.current()}
      style={{ '--own-color': own.c, '--partner-color': partner.c } as CSSProperties}
    >
      <div className="trade-crossing__stage">
        <div className="trade-crossing__club trade-crossing__club--own" aria-hidden="true">
          <TeamCrest teamKey={playerTeam} size={84} className="trade-crossing__crest" />
          <span className="trade-crossing__club-name">{own.press}</span>
        </div>
        <div className="trade-crossing__club trade-crossing__club--partner" aria-hidden="true">
          <TeamCrest teamKey={offer.fromTeam} size={84} className="trade-crossing__crest" />
          <span className="trade-crossing__club-name">{partner.press}</span>
        </div>
        <span className="trade-crossing__burst" aria-hidden="true" />
        <span className="trade-crossing__flash" aria-hidden="true" />
        <div className="trade-crossing__lane trade-crossing__lane--out" aria-hidden="true">
          <Chips side={sides.outgoing} />
        </div>
        <div className="trade-crossing__lane trade-crossing__lane--in" aria-hidden="true">
          <Chips side={sides.incoming} />
        </div>
        <div className="trade-crossing__word" role="status">
          <strong aria-hidden="true">トレード成立</strong>
          <span className="visually-hidden">{tradeSummary(partner.n, sides)}</span>
        </div>
      </div>
    </div>
  );
}
