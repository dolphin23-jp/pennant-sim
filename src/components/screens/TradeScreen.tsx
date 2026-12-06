import { useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import { CLUB_PLAN_LABEL, displayPotentialOVR, formatManYen, salaryOf } from '../../engine';
import { buildIncomingOfferPitch } from '../../presentation/prose';
import type { AccumulatedStats, Player, SeasonOutcome, Team, TeamKey, Teams } from '../../engine';
import type { TradeOffer } from '../../state/offseason';
import {
  contractStatus,
  payrollAfterTrade,
  uiPlayerOverall,
  roleLabel,
  roomText,
  signedManYen,
  signedNumber,
  tradeSummary,
} from '../../state/offseasonView';
import { TRADE_BALANCE } from '../../state/tradeValue';
import { Button, Card, EmptyState, PageIntro, SectionTitle, SegmentedControl } from '../ui';
import { TradeProposalBuilder, type TradeInquiryAccess } from '../widgets/TradeProposalBuilder';
import { BudgetSummary, type BudgetAdvanceControl, type Finances } from './offseason/BudgetSummary';

/** Up to this age a player's ceiling (潜在) is part of his trade value. */
const YOUNG_AGE = TRADE_BALANCE.upsideRates[TRADE_BALANCE.upsideRates.length - 1]!.maximumAge;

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
              <span>OVR {uiPlayerOverall(player)}</span>
              {/* Clubs weigh a young player's room to grow, so show his ceiling too. */}
              {player.age <= YOUNG_AGE && displayPotentialOVR(player) != null && (
                <span>潜在 {displayPotentialOVR(player)}</span>
              )}
            </div>
            <div className="trade-side__salary">
              <span>年俸{formatManYen(salaryOf(player))}</span>
              <span>（{contractStatus(player)}）</span>
            </div>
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
  finances,
  playerTeam,
  onAccept,
  onSelectPlayer,
}: {
  offer: TradeOffer;
  team: Team;
  finances: Finances;
  playerTeam: TeamKey;
  onAccept(offer: TradeOffer): void;
  onSelectPlayer(player: Player): void;
}) {
  const from = TINFO[offer.fromTeam];
  // The same 「…後 余力」 the FA and foreign markets show for a signing.
  const roomAfter = finances.budget - payrollAfterTrade(team, offer);
  return (
    <Card ariaLabel={offer.summary}>
      <div className="trade-offer__head">
        <span className="trade-offer__from" style={{ '--team-color': from.c } as CSSProperties}>
          {from.ab}からのオファー
        </span>
        {offer.plan && (
          <span className={`trade-offer__plan trade-offer__plan--${offer.plan}`}>
            方針：{CLUB_PLAN_LABEL[offer.plan]}
          </span>
        )}
      </div>
      <blockquote className="prose-gm-bubble">{buildIncomingOfferPitch(offer)}</blockquote>
      {offer.reason && <p className="trade-offer__reason">{offer.reason}</p>}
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
      <p className={`trade-offer__after${roomAfter < 0 ? ' trade-offer__after--over' : ''}`}>
        成立後 {roomText(roomAfter)}
      </p>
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

/** A trade made this winter, in one line: 「中日と成立：A・B ↔ C」, with (8b) 取り消す while
 * the trade step lasts. */
function AcceptedTrades({
  trades,
  undoBlockers,
  onUndo,
}: {
  trades: TradeOffer[];
  undoBlockers: Readonly<Record<string, string | null>>;
  onUndo?(offer: TradeOffer): void;
}) {
  if (!trades.length) return null;
  return (
    <Card ariaLabel="成立したトレード">
      <SectionTitle>成立したトレード</SectionTitle>
      {onUndo && (
        <p className="offseason-step__note">
          トレードの段階を終えるまでは取り消せます。選手は元の球団へ戻り、動いた金銭も戻ります。
        </p>
      )}
      <ul className="trade-done">
        {trades.map((trade) => {
          const blocker = undoBlockers[trade.id] ?? null;
          return (
            <li key={trade.id} className="trade-done__item">
              <span
                className="trade-offer__from"
                style={{ '--team-color': TINFO[trade.fromTeam].c } as CSSProperties}
              >
                {TINFO[trade.fromTeam].ab}
              </span>
              <span>
                {trade.receive.map((player) => player.name).join('・')}を放出、
                {trade.give.map((player) => player.name).join('・')}を獲得
              </span>
              {onUndo && (
                <span className="trade-done__undo">
                  <Button
                    color="var(--color-surface-muted)"
                    disabled={blocker !== null}
                    onClick={() => onUndo(trade)}
                    ariaLabel={`${TINFO[trade.fromTeam].ab}とのトレードを取り消す`}
                  >
                    取り消す
                  </Button>
                  {blocker && <span className="trade-done__blocker">{blocker}</span>}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function TradeScreen({
  offers,
  accepted,
  withdrawn,
  team,
  teams,
  outcome,
  seasonStats,
  tradesUsedThisYear = 0,
  playerTeam,
  finances,
  budgetAdvance,
  inquiry,
  onAccept,
  undoBlockers = {},
  onUndo,
  onSkip,
  onRevisit,
  onSelectPlayer,
}: {
  /** The offers still open. */
  offers: TradeOffer[];
  /** Trades made this winter. */
  accepted: TradeOffer[];
  /** Offers called off because a trade took a player they named. */
  withdrawn: TradeOffer[];
  /** The user's club as it stands, to measure each offer against. */
  team: Team;
  /** All 12 clubs, enabling user-initiated trade proposals. */
  teams?: Teams;
  outcome?: SeasonOutcome;
  /** The season just played: a player's numbers move his trade value. */
  seasonStats?: AccumulatedStats;
  tradesUsedThisYear?: number;
  playerTeam: TeamKey;
  finances: Finances;
  /** 8b: the 前借り from next winter's budget. */
  budgetAdvance?: BudgetAdvanceControl;
  /** 打診 for the user's own proposals (the winter's calls). */
  inquiry?: TradeInquiryAccess;
  onAccept(offer: TradeOffer): void;
  /** 8b: why each trade made this winter can no longer be taken back (null when it can). */
  undoBlockers?: Readonly<Record<string, string | null>>;
  /** 8b: take back a trade made this winter. */
  onUndo?(offer: TradeOffer): void;
  onSkip(): void;
  /** 8b: back to the FA or foreign market for what is left on it (no new CPU bidding),
   * e.g. to sign a player with the money a trade freed. */
  onRevisit?(market: 'fa' | 'foreign'): void;
  onSelectPlayer(player: Player): void;
}) {
  const [tab, setTab] = useState<'offers' | 'propose'>('offers');
  const total = offers.length + accepted.length + withdrawn.length;
  return (
    <div className="stack">
      <PageIntro
        className="page-intro--front-office"
        title="トレード交渉"
        lead={
          <>
            他球団からの申し出への回答に加え、こちらから他球団へ最大2対2のトレードを申し込むことができます。
            <span className="trade-intro__legend">
              戦力は来季の打線・先発・救援の総合力の増減、平均年齢は獲得する選手と放出する選手の平均の差です。
            </span>
          </>
        }
        actions={
          <>
            {onRevisit && (
              <>
                <Button
                  onClick={() => onRevisit('fa')}
                  color="var(--color-surface-muted)"
                  ariaLabel="FA市場に戻って、残っている選手と交渉する"
                >
                  戻る：FA
                </Button>
                <Button
                  onClick={() => onRevisit('foreign')}
                  color="var(--color-surface-muted)"
                  ariaLabel="外国人市場に戻って、残っている選手と交渉する"
                >
                  戻る：外国人
                </Button>
              </>
            )}
            <Button
              onClick={onSkip}
              color="var(--color-surface-muted)"
              ariaLabel={
                accepted.length
                  ? 'トレードを終えて次へ：ドラフト'
                  : 'トレードを見送って次へ：ドラフト'
              }
            >
              次へ：ドラフト
            </Button>
          </>
        }
      >
        <BudgetSummary finances={finances} advance={budgetAdvance} />
      </PageIntro>

      {teams && (
        <Card ariaLabel="トレードメニュー切り替え">
          <SegmentedControl<'offers' | 'propose'>
            ariaLabel="トレードの方式"
            value={tab}
            onChange={setTab}
            options={[
              {
                id: 'offers',
                label: `他球団からの申し出（${offers.length}件）`,
                ariaLabel: '他球団から届いているトレード申し出を表示',
              },
              {
                id: 'propose',
                label: 'こちらからトレード提案',
                ariaLabel: 'こちらから他球団へトレードを申し込む',
              },
            ]}
          />
        </Card>
      )}

      <AcceptedTrades trades={accepted} undoBlockers={undoBlockers} onUndo={onUndo} />
      {withdrawn.length > 0 && (
        <p className="trade-withdrawn" role="status">
          {withdrawn.map((offer) => TINFO[offer.fromTeam].ab).join('・')}
          の申し出は、成立したトレードで条件が合わなくなったため取り下げられました。
        </p>
      )}

      {tab === 'propose' && teams && inquiry ? (
        <TradeProposalBuilder
          teams={teams}
          playerTeam={playerTeam}
          outcome={outcome}
          tradesUsedThisYear={tradesUsedThisYear}
          inquiry={inquiry}
          onExecuteTrade={onAccept}
          onSelectPlayer={onSelectPlayer}
          seasonStats={seasonStats}
        />
      ) : !offers.length ? (
        <Card>
          <EmptyState>
            {total ? '残っている申し出はありません。' : '今オフは申し出がありませんでした。'}
          </EmptyState>
        </Card>
      ) : (
        <div className="fill-grid">
          {offers.map((offer) => (
            <TradeOfferCard
              key={offer.id}
              offer={offer}
              team={team}
              finances={finances}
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
