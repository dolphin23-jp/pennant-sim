import { useCallback, useState } from 'react';

import { displayOVR, extensionStatus, formatManYen, salaryOf } from '../../engine';
import type { Player } from '../../engine';
import { ContractExtensionSheet } from './ContractExtensionSheet';
import { latestOwnPlayer, useExtensionNegotiation } from './contractExtensionModel';

const STATUS_LABEL = {
  open: '交渉可',
  agreed: '延長合意',
  refused: '今季は交渉終了',
  ineligible: '対象外',
} as const;

/** 球団情報's own FA watch list, with each player's extension status and an offer button. */
export function ExtensionCandidateList({
  players,
  onSelect,
}: {
  players: Player[];
  onSelect(player: Player): void;
}) {
  const negotiation = useExtensionNegotiation();
  const [offerTo, setOfferTo] = useState<Player | null>(null);
  const closeOffer = useCallback(() => setOfferTo(null), []);

  return (
    <>
      <ul className="extension-candidates" aria-label="今オフのFA候補と契約延長">
        {players.map((listed) => {
          const player = latestOwnPlayer(negotiation.team, listed);
          const status = extensionStatus(player, negotiation.year);
          return (
            <li key={player.id} className="extension-candidates__row">
              <button
                type="button"
                className="roster-player-button extension-candidates__name"
                onClick={() => onSelect(player)}
              >
                {player.name}
              </button>
              <span className="extension-candidates__detail">
                OVR {displayOVR(player, player.isP ? undefined : player.pos)}・
                {formatManYen(salaryOf(player))}
              </span>
              <span
                className={`extension-candidates__status extension-candidates__status--${status}`}
              >
                {status === 'agreed' && player.extension
                  ? `${STATUS_LABEL.agreed}（${player.extension.years}年）`
                  : STATUS_LABEL[status]}
              </span>
              {status === 'open' && negotiation.open && (
                <button
                  type="button"
                  className="extension-candidates__offer"
                  aria-label={`${player.name}に契約延長を提示`}
                  onClick={() => setOfferTo(player)}
                >
                  延長を提示
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {negotiation.open && (
        <p className="extension-candidates__hint">
          契約が今季で切れる選手には、オフのFA宣言の前に契約延長を提示できます。
        </p>
      )}
      {offerTo && <ContractExtensionSheet player={offerTo} onClose={closeOffer} />}
    </>
  );
}
