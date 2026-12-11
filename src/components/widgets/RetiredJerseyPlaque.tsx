import type { CSSProperties } from 'react';

import type { RetiredJerseyRecord } from '../../engine';
import { buildRetiredNumberPlaque } from '../../presentation/prose';
import { useGameState } from '../../state/gameState';
import { retiredSeenKey } from './firstView';
import { UniformBack } from './UniformBack';
import { useFirstView } from './useFirstView';

/**
 * A retired number as a club hangs one: the uniform with the name and number on its back,
 * framed in a walnut shadow box behind glass (honours.css), with the record beside it. The
 * first time the case is seen the uniform rises into place and a glint crosses the glass;
 * after that it simply hangs there. The case is decoration: the number and name are in the
 * text. `order` staggers the cases of one wall.
 */
export function RetiredJerseyPlaque({
  record,
  order = 0,
  onSelect,
}: {
  record: RetiredJerseyRecord;
  order?: number;
  /** Opens the player's card; without it the name is plain text. */
  onSelect?(): void;
}) {
  const { worldId } = useGameState();
  const { ref, state } = useFirstView<HTMLDivElement>(
    worldId ? retiredSeenKey(worldId, record.teamKey, record.number) : null,
  );
  return (
    <div
      className="retired-jersey-plaque retired-jersey-plaque--cased"
      style={{ '--case-i': order % 6 } as CSSProperties}
    >
      <div ref={ref} className={`retired-case retired-case--${state}`} aria-hidden="true">
        <div className="retired-case__opening">
          <UniformBack
            number={record.number}
            name={record.playerName}
            size={96}
            className="retired-case__jersey"
          />
        </div>
        <span className="retired-case__glass" />
      </div>
      <div className="retired-jersey-plaque__info">
        <div className="retired-jersey-plaque__head">
          <span className="retired-jersey-plaque__num">#{record.number}</span>
          {onSelect ? (
            <button type="button" className="roster-player-button" onClick={onSelect}>
              {record.playerName}
            </button>
          ) : (
            <strong>{record.playerName}</strong>
          )}
        </div>
        <span className="retired-jersey-plaque__meta">
          {record.honoredYear}年制定 ・ {record.reason}
        </span>
        <p className="retired-jersey-plaque__prose">{buildRetiredNumberPlaque(record)}</p>
      </div>
    </div>
  );
}
