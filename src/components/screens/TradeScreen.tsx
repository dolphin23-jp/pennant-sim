import type { CSSProperties } from 'react';

import { TINFO } from '../../data';
import { formatManYen } from '../../engine';
import type { Player, Team, TeamKey } from '../../engine';
import type { TradeOffer } from '../../state/offseason';
import {
  contractStatus,
  playerOverall,
  roleLabel,
  signedManYen,
  signedNumber,
  tradeSummary,
} from '../../state/offseasonView';
import { Button, Card, EmptyState, PageIntro } from '../ui';

function TradeSidePanel({
  label,
  players,
  tone,
  onSelectPlayer,
}: {
  label: string;
  players: Player[];
  tone: 'give' | 'receive';
  onSelectPlayer(player: Player): void;
}) {
  return (
    <div className={`trade-side trade-side--${tone}`}>
      <div className="trade-side__label">{label}</div>
      <div className="trade-side__players">
        {players.map((player) => (
          <div key={player.id} className="trade-side__player">
            <button
              type="button"
              className="roster-player-button trade-side__name"
              onClick={() => onSelectPlayer(player)}
              aria-label={`${player.name}の詳細を表示`}
            >
              {player.name}
            </button>
            <div className="trade-side__meta">
              <span>{roleLabel(player)}</span>
              <span>{player.age}歳</span>
              <span>OVR {playerOverall(player)}</span>
            </div>
            {player.salary != null && (
              <div className="trade-side__salary">
                <span>年俸{formatManYen(player.salary)}</span>
                <span>（{contractStatus(player)}）</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const tone = (value: number) => (value > 0 ? 'up' : value < 0 ? 'down' : 'even');

/** 「戦力 +2 ／ 年俸 −8,000万円 ／ 平均年齢 +3.5歳」: what the offer does to the club. */
function TradeSummaryLine({ team, offer }: { team: Team; offer: TradeOffer }) {
  const summary = tradeSummary(team, offer);
  return (
    <p
      className="trade-offer__summary"
      aria-label={`戦力 ${signedNumber(summary.strength)}、年俸 ${signedManYen(summary.salary)}、平均年齢 ${signedNumber(summary.age, 1)}歳`}
    >
      <span className={`trade-offer__metric trade-offer__metric--${tone(summary.strength)}`}>
        戦力 <strong>{signedNumber(summary.strength)}</strong>
      </span>
      <span className="trade-offer__sep" aria-hidden="true">
        ／
      </span>
      {/* A higher payroll is the cost side, so it reads as the loss. */}
      <span className={`trade-offer__metric trade-offer__metric--${tone(-summary.salary)}`}>
        年俸 <strong>{signedManYen(summary.salary)}</strong>
      </span>
      <span className="trade-offer__sep" aria-hidden="true">
        ／
      </span>
      <span className="trade-offer__metric">
        平均年齢 <strong>{signedNumber(summary.age, 1)}歳</strong>
      </span>
    </p>
  );
}

function TradeOfferCard({
  offer,
  team,
  playerTeam,
  onAccept,
  onSelectPlayer,
}: {
  offer: TradeOffer;
  team: Team;
  playerTeam: TeamKey;
  onAccept(offer: TradeOffer): void;
  onSelectPlayer(player: Player): void;
}) {
  const from = TINFO[offer.fromTeam];
  return (
    <Card ariaLabel={offer.summary}>
      <div className="trade-offer__head">
        <span className="trade-offer__from" style={{ '--team-color': from.c } as CSSProperties}>
          {from.ab}からのオファー
        </span>
      </div>
      <TradeSummaryLine team={team} offer={offer} />
      <div className="trade-offer__sides">
        <TradeSidePanel
          label="あなたが放出"
          players={offer.receive}
          tone="give"
          onSelectPlayer={onSelectPlayer}
        />
        <TradeSidePanel
          label="あなたが獲得"
          players={offer.give}
          tone="receive"
          onSelectPlayer={onSelectPlayer}
        />
      </div>
      {offer.cash > 0 && (
        <div className="trade-offer__cash">金銭 {formatManYen(offer.cash)}を追加で獲得</div>
      )}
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
  team,
  playerTeam,
  finances,
  onAccept,
  onSkip,
  onSelectPlayer,
}: {
  offers: TradeOffer[];
  /** The user's club as it stands, to measure each offer against. */
  team: Team;
  playerTeam: TeamKey;
  finances: { payroll: number; budget: number };
  onAccept(offer: TradeOffer): void;
  onSkip(): void;
  onSelectPlayer(player: Player): void;
}) {
  const room = finances.budget - finances.payroll;
  return (
    <div className="stack">
      <PageIntro
        title="トレードの申し出"
        lead={
          <>
            届いているオファーをまとめて比較できます。承諾するとその場でトレードが成立します。
            <span className="trade-intro__budget">
              <span>年俸総額 {formatManYen(finances.payroll)}</span>
              <span>／予算 {formatManYen(finances.budget)}</span>
              <span>
                （{room >= 0 ? `余力 ${formatManYen(room)}` : `予算超過 ${formatManYen(-room)}`}）
              </span>
            </span>
            <span className="trade-intro__legend">
              戦力は打線・先発・救援の総合力の増減、平均年齢は獲得する選手と放出する選手の平均の差です。
            </span>
          </>
        }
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
              team={team}
              playerTeam={playerTeam}
              onAccept={onAccept}
              onSelectPlayer={onSelectPlayer}
            />
          ))}
        </div>
      )}
    </div>
  );
}
