import { useState } from 'react';

import { FOREIGN_PLAYER_BALANCE, TINFO } from '../../../data';
import { countForeignPlayers, effectiveBudget, financeOf, teamPayroll } from '../../../engine';
import type { TransactionNarrativeEvent } from '../../../narrative/types';
import { useGameState } from '../../../state/gameState';
import type { TradeOffer } from '../../../state/offseason';
import { seasonOutcome } from '../../../state/runtime';
import {
  countUserTradesInYear,
  MAX_USER_TRADES_PER_YEAR,
  TRADE_INQUIRY_LIMIT,
  tradeDeadlineStatus,
} from '../../../state/tradeProposal';
import { useSettings } from '../../../state/settings';
import { Card, EmptyState, PageIntro, SectionTitle } from '../../ui';
import { TradeCrossing } from '../../widgets/TradeCrossing';
import { TradeProposalBuilder } from '../../widgets/TradeProposalBuilder';
import { BudgetSummary } from '../offseason/BudgetSummary';

export function SeasonTradeTab() {
  const game = useGameState();
  const { reduceEffects } = useSettings();
  // A trade just made, played out on screen (the crests meet, the players cross over).
  const [crossing, setCrossing] = useState<TradeOffer | null>(null);
  if (!game.teams || !game.playerTeam) return null;
  const playerTeam = game.playerTeam;

  const ownTeam = game.teams[game.playerTeam];
  const finance = financeOf(ownTeam);
  const deadline = tradeDeadlineStatus(game.season.schedule, game.season.year);
  const tradesUsed = countUserTradesInYear(game.narrativeEvents, game.season.year, game.playerTeam);
  const outcome = seasonOutcome(game);

  const completedTrades = (game.narrativeEvents[String(game.season.year)] ?? []).filter(
    (event): event is TransactionNarrativeEvent =>
      event.type === 'transaction' &&
      event.transactionKind === 'trade' &&
      (event.fromTeamKey === game.playerTeam ||
        event.toTeamKey === game.playerTeam ||
        Boolean(
          event.movements?.some(
            (m) => m.fromTeamKey === game.playerTeam || m.toTeamKey === game.playerTeam,
          ),
        )),
  );

  return (
    <div className="season-trade-tab">
      <PageIntro
        className="page-intro--front-office"
        title="シーズン中トレード交渉（期限：7月31日）"
        lead={`${game.season.year}年（現在日 ${deadline.currentDate} / 年間成立枠 ${tradesUsed}/${MAX_USER_TRADES_PER_YEAR}件）― 開幕から7月31日まで他球団へトレードを打診できます（1球団につき1日${TRADE_INQUIRY_LIMIT.season}回まで）。相手球団の補強ポイントとプロテクト方針を踏まえてパッケージを組んでください。`}
      >
        <BudgetSummary
          finances={{
            payroll: teamPayroll(ownTeam),
            budget: effectiveBudget(ownTeam),
            reserve: finance.reserve ?? 0,
          }}
          foreignRoster={{
            count: countForeignPlayers(ownTeam),
            limit: FOREIGN_PLAYER_BALANCE.registeredLimit,
          }}
        />
      </PageIntro>

      {completedTrades.length > 0 && (
        <Card className="season-trade-tab__history">
          <SectionTitle>今季成立したトレード履歴</SectionTitle>
          <ul className="season-trade-tab__list">
            {completedTrades.map((trade) => {
              const incoming =
                trade.movements
                  ?.filter((m) => m.toTeamKey === game.playerTeam)
                  .map((m) => `${m.playerName}（旧${TINFO[m.fromTeamKey].ab}）`)
                  .join('・') ?? trade.playerName;
              const outgoing =
                trade.movements
                  ?.filter((m) => m.fromTeamKey === game.playerTeam)
                  .map((m) => `${m.playerName}（→${TINFO[m.toTeamKey].ab}）`)
                  .join('・') ?? '';
              return (
                <li key={trade.id} className="season-trade-tab__history-item">
                  <span className="season-trade-tab__history-date">{trade.date}</span>
                  <span>
                    獲得：{incoming}
                    {outgoing ? ` ⇄ 放出：${outgoing}` : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {deadline.open ? (
        <TradeProposalBuilder
          teams={game.teams}
          playerTeam={game.playerTeam}
          outcome={outcome}
          tradesUsedThisYear={tradesUsed}
          inquiry={{
            day: deadline.currentDate,
            limit: TRADE_INQUIRY_LIMIT.season,
            log: game.tradeInquiries,
            onInquire: (partner, offerId) =>
              game.recordTradeInquiry(partner, deadline.currentDate, offerId),
          }}
          onExecuteTrade={(offer) => {
            // The trade can still fall through (the deadline, the year's limit, a stale
            // offer): only one that was made is played out.
            if (game.executeInSeasonTrade(offer) && !reduceEffects) setCrossing(offer);
          }}
          onSelectPlayer={game.selectPlayer}
          seasonStats={game.leagueAccumulated}
        />
      ) : (
        <Card>
          <EmptyState>
            {deadline.seasonFinished
              ? 'レギュラーシーズンが終了しています。次のトレード窓口はオフシーズンに開きます。'
              : `今季のトレード期限（${deadline.deadlineDate}）を過ぎたため、シーズン中の新規トレード交渉は終了しました。次の窓口はオフシーズンです。`}
          </EmptyState>
        </Card>
      )}
      {crossing && (
        <TradeCrossing
          key={crossing.id}
          offer={crossing}
          playerTeam={playerTeam}
          onDone={() => setCrossing(null)}
        />
      )}
    </div>
  );
}
