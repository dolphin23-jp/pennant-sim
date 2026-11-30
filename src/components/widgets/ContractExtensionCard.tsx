import { useState } from 'react';

import { extensionStatus } from '../../engine';
import type { Player } from '../../engine';
import { Button, Card, SectionTitle } from '../ui';
import { ContractExtensionOffer } from './ContractExtensionSheet';
import { agreedExtensionText, useExtensionNegotiation } from './contractExtensionModel';

/** 契約延長 in the player detail, for an own player in the last year of his contract who
 * will hold FA rights this winter. Renders nothing for anyone else. */
export function ContractExtensionCard({
  player,
  onUpdatePlayer,
}: {
  player: Player;
  onUpdatePlayer(player: Player): void;
}) {
  const negotiation = useExtensionNegotiation();
  const [offering, setOffering] = useState(false);
  const status = extensionStatus(player, negotiation.year);
  if (status === 'ineligible' || !negotiation.team) return null;

  return (
    <Card className="detail-card detail-card--wide contract-extension-card" ariaLabel="契約延長">
      <SectionTitle>契約延長</SectionTitle>
      {status === 'agreed' && !offering && (
        <p className="contract-offer__status contract-offer__status--agreed">
          合意済み：{agreedExtensionText(player)}
        </p>
      )}
      {status === 'refused' && !offering && (
        <p className="contract-offer__status">今季は延長を断られたため、これ以上交渉できません。</p>
      )}
      {status === 'open' && !negotiation.open && (
        <p className="contract-offer__status">
          契約延長はシーズン中（ポストシーズンまで）に提示できます。
        </p>
      )}
      {status === 'open' && negotiation.open && !offering && (
        <div className="contract-extension-card__intro">
          <p>
            今季で契約が切れ、オフにFA宣言できる見込みです。複数年契約を提示して引き留められます。
          </p>
          <Button onClick={() => setOffering(true)} ariaLabel={`${player.name}に契約延長を提示`}>
            契約延長を提示
          </Button>
        </div>
      )}
      {offering && negotiation.open && (
        <ContractExtensionOffer
          player={player}
          team={negotiation.team}
          year={negotiation.year}
          winPct={negotiation.winPct}
          onUpdatePlayer={onUpdatePlayer}
        />
      )}
    </Card>
  );
}
