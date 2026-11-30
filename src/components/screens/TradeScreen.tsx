import { TINFO } from '../../data';
import { calcOVR, effectiveOVR } from '../../engine';
import type { Player, TeamKey } from '../../engine';
import type { TradeOffer } from '../../state/offseason';
import { Button, Card, EmptyState, PageIntro, teamTextColor } from '../ui';

function playerOverall(player: Player): number {
  return player.isP ? calcOVR(player) : effectiveOVR(player, player.pos);
}

function TradeSidePanel({
  label,
  players,
  tone,
}: {
  label: string;
  players: Player[];
  tone: 'give' | 'receive';
}) {
  return (
    <div className={`trade-side trade-side--${tone}`}>
      <div className="trade-side__label">{label}</div>
      <div className="trade-side__players">
        {players.map((player) => (
          <div key={player.id}>
            <div className="trade-side__name">{player.name}</div>
            <div className="trade-side__meta">
              {player.isP ? player.role : player.pos} / OVR {playerOverall(player)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TradeOfferCard({
  offer,
  playerTeam,
  onAccept,
}: {
  offer: TradeOffer;
  playerTeam: TeamKey;
  onAccept(offer: TradeOffer): void;
}) {
  const giveOverall = offer.receive.reduce((total, player) => total + playerOverall(player), 0);
  const receiveOverall = offer.give.reduce((total, player) => total + playerOverall(player), 0);
  const diff = receiveOverall - giveOverall;
  return (
    <Card ariaLabel={offer.summary}>
      <div className="trade-offer__head">
        <span
          className="trade-offer__from"
          style={{ color: teamTextColor(TINFO[offer.fromTeam].c) }}
        >
          {TINFO[offer.fromTeam].ab}からのオファー
        </span>
        <span
          className={`trade-offer__diff${diff >= 0 ? ' metric-highlight' : ' trade-offer__diff--loss'}`}
        >
          OVR {diff >= 0 ? '+' : ''}
          {diff}
        </span>
      </div>
      <div className="trade-offer__sides">
        <TradeSidePanel label="あなたが放出" players={offer.receive} tone="give" />
        <TradeSidePanel label="あなたが獲得" players={offer.give} tone="receive" />
      </div>
      {offer.cash > 0 && <div className="trade-offer__cash">金銭 {offer.cash}万円を追加で獲得</div>}
      <Button
        onClick={() => onAccept(offer)}
        color={TINFO[playerTeam].c}
        ariaLabel={`${offer.summary}を承諾`}
      >
        この条件で成立
      </Button>
    </Card>
  );
}

export function TradeScreen({
  offers,
  playerTeam,
  onAccept,
  onSkip,
}: {
  offers: TradeOffer[];
  playerTeam: TeamKey;
  onAccept(offer: TradeOffer): void;
  onSkip(): void;
}) {
  return (
    <div className="stack">
      <PageIntro
        title="トレードの申し出"
        lead="届いているオファーをまとめて比較できます。承諾するとその場でトレードが成立します。"
        actions={
          <Button
            onClick={onSkip}
            color="var(--color-surface-muted)"
            ariaLabel="トレードを見送ってドラフトへ進む"
          >
            見送ってドラフトへ
          </Button>
        }
      />

      {!offers.length ? (
        <Card>
          <EmptyState>現時点で有力なオファーはありません。</EmptyState>
        </Card>
      ) : (
        <div className="fill-grid">
          {offers.map((offer) => (
            <TradeOfferCard
              key={offer.id}
              offer={offer}
              playerTeam={playerTeam}
              onAccept={onAccept}
            />
          ))}
        </div>
      )}
    </div>
  );
}
