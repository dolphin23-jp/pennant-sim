import { useMemo, useState } from 'react';

import { CENTRAL, PACIFIC, TINFO } from '../../data';
import {
  analyzeClubStrength,
  CLUB_PLAN_LABEL,
  clubPlanFor,
  financeOf,
  formatManYen,
  displayPotentialOVR,
  salaryOf,
  type AccumulatedStats,
  type Player,
  type SeasonOutcome,
  type TeamKey,
  type Teams,
} from '../../engine';
import { buildGmTradeDialogue } from '../../presentation/prose';
import type { TradeOffer } from '../../state/offseason';
import { uiPlayerOverall, roleLabel } from '../../state/offseasonView';
import {
  evaluateUserTradeProposal,
  inquiriesUsed,
  MAX_USER_TRADES_PER_YEAR,
  protectedPartnerPlayerIds,
  tradeCashSteps,
  wasAsked,
  type TradeInquiryLog,
} from '../../state/tradeProposal';
import { Button, Card, SectionTitle } from '../ui';
import { ShowMoreRows } from './CompactPlayerRow';
import { PHONE_TABLE_QUERY, useMediaQuery, usePaged } from './useMediaQuery';

const ALL_TEAMS: TeamKey[] = [...CENTRAL, ...PACIFIC];
/** Players a phone shows at a time in each list. */
const TRADE_PAGE_SIZE = 15;

function PlayerPickList({
  title,
  players,
  selectedIds,
  protectedIds,
  onToggle,
  onSelectPlayer,
}: {
  title: string;
  players: Player[];
  selectedIds: string[];
  protectedIds?: Set<string>;
  onToggle(id: string): void;
  onSelectPlayer(player: Player): void;
}) {
  const [filter, setFilter] = useState<'all' | 'pit' | 'bat'>('all');
  const shown = useMemo(
    () =>
      players
        .filter((p) => (filter === 'all' ? true : filter === 'pit' ? p.isP : !p.isP))
        .sort((a, b) => uiPlayerOverall(b) - uiPlayerOverall(a)),
    [players, filter],
  );
  // 8c: on a phone the list is part of the page (no scroll box inside the page), a page of
  // players at a time.
  const phone = useMediaQuery(PHONE_TABLE_QUERY);
  const paged = usePaged(shown, `${title}:${filter}`, TRADE_PAGE_SIZE);
  const listed = phone ? paged.shown : shown;

  return (
    <div className="trade-builder__column">
      <div className="trade-builder__col-head">
        <strong>{title}</strong>
        <select
          aria-label={`${title}の絞り込み`}
          className="ui-select trade-builder__filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value as 'all' | 'pit' | 'bat')}
        >
          <option value="all">すべて</option>
          <option value="bat">野手</option>
          <option value="pit">投手</option>
        </select>
      </div>
      <div className="trade-builder__list" role="list" aria-label={title}>
        {listed.map((player) => {
          const checked = selectedIds.includes(player.id);
          const isProtected = Boolean(protectedIds?.has(player.id));
          const disabled = isProtected || (!checked && selectedIds.length >= 2);
          return (
            <div
              role="listitem"
              key={player.id}
              className={`trade-builder__row${checked ? ' trade-builder__row--selected' : ''}${isProtected ? ' trade-builder__row--locked' : ''}`}
            >
              <input
                type="checkbox"
                aria-label={`${player.name}をトレード対象に選択`}
                checked={checked}
                disabled={disabled}
                onChange={() => onToggle(player.id)}
              />
              <div className="trade-builder__row-main">
                <div className="trade-builder__row-top">
                  <button
                    type="button"
                    className="roster-player-button"
                    onClick={() => onSelectPlayer(player)}
                  >
                    {player.name}
                  </button>
                  {isProtected && <span className="trade-builder__lock-badge">プロテクト</span>}
                </div>
                <div className="trade-builder__row-meta">
                  <span>{roleLabel(player)}</span>
                  <span>{player.age}歳</span>
                  <span>OVR {uiPlayerOverall(player)}</span>
                  {player.age <= 25 && displayPotentialOVR(player) != null && (
                    <span>潜在 {displayPotentialOVR(player)}</span>
                  )}
                  <span>{formatManYen(salaryOf(player))}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {phone && (
        <ShowMoreRows
          remaining={paged.remaining}
          onMore={paged.showMore}
          pageSize={TRADE_PAGE_SIZE}
        />
      )}
    </div>
  );
}

/** 打診: the day the GMs are called on, how many calls each takes, and the calls made. */
export interface TradeInquiryAccess {
  day: string;
  /** Calls one club takes that day. */
  limit: number;
  log?: TradeInquiryLog;
  onInquire(partner: TeamKey, offerId: string): void;
}

export function TradeProposalBuilder({
  teams,
  playerTeam,
  outcome,
  tradesUsedThisYear,
  inquiry,
  onExecuteTrade,
  onSelectPlayer,
  seasonStats,
}: {
  teams: Teams;
  playerTeam: TeamKey;
  outcome?: SeasonOutcome;
  /** The season's numbers (the one just played in the winter): they move trade values. */
  seasonStats?: AccumulatedStats;
  tradesUsedThisYear: number;
  inquiry: TradeInquiryAccess;
  onExecuteTrade(offer: TradeOffer): void;
  onSelectPlayer(player: Player): void;
}) {
  const rivalKeys = useMemo(() => ALL_TEAMS.filter((key) => key !== playerTeam), [playerTeam]);
  const [partnerKey, setPartnerKey] = useState<TeamKey>(rivalKeys[0] ?? 'tigers');
  const [userGiveIds, setUserGiveIds] = useState<string[]>([]);
  const [partnerGiveIds, setPartnerGiveIds] = useState<string[]>([]);
  const [cash, setCash] = useState(0);

  const ownClub = teams[playerTeam];
  const partnerClub = teams[partnerKey];
  const partnerPlan = useMemo(() => clubPlanFor(partnerClub, outcome), [partnerClub, outcome]);
  const partnerAnalysis = useMemo(
    () => analyzeClubStrength(teams, partnerKey, {}),
    [teams, partnerKey],
  );
  const protectedIds = useMemo(
    () => protectedPartnerPlayerIds(partnerClub, outcome, seasonStats),
    [partnerClub, outcome, seasonStats],
  );

  const ownRoster = useMemo(() => [...ownClub.fielders, ...ownClub.pitchers], [ownClub]);
  const partnerRoster = useMemo(
    () => [...partnerClub.fielders, ...partnerClub.pitchers],
    [partnerClub],
  );

  const userGive = useMemo(
    () =>
      userGiveIds
        .map((id) => ownRoster.find((p) => p.id === id))
        .filter((p): p is Player => Boolean(p)),
    [ownRoster, userGiveIds],
  );
  const partnerGive = useMemo(
    () =>
      partnerGiveIds
        .map((id) => partnerRoster.find((p) => p.id === id))
        .filter((p): p is Player => Boolean(p)),
    [partnerRoster, partnerGiveIds],
  );

  const cashSteps = useMemo(() => tradeCashSteps(ownClub), [ownClub]);
  const offeredCash = cashSteps.includes(cash) ? cash : 0;
  const evaluation = useMemo(
    () =>
      evaluateUserTradeProposal({
        teams,
        playerTeam,
        partnerTeam: partnerKey,
        userGive,
        partnerGive,
        outcome,
        tradesUsedThisYear,
        cash: offeredCash,
        seasonStats,
      }),
    [
      seasonStats,
      teams,
      playerTeam,
      partnerKey,
      userGive,
      partnerGive,
      outcome,
      tradesUsedThisYear,
      offeredCash,
    ],
  );
  // The GM's answer is known only once asked; the rules that block a deal are known now.
  const answered = evaluation ? wasAsked(inquiry.log, inquiry.day, evaluation.offer.id) : false;
  const callsLeft = Math.max(
    0,
    inquiry.limit - inquiriesUsed(inquiry.log, inquiry.day, partnerKey),
  );
  const clearSelection = () => {
    setUserGiveIds([]);
    setPartnerGiveIds([]);
    setCash(0);
  };

  const toggleUser = (id: string) =>
    setUserGiveIds((cur) =>
      cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < 2 ? [...cur, id] : cur,
    );
  const togglePartner = (id: string) =>
    setPartnerGiveIds((cur) =>
      cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < 2 ? [...cur, id] : cur,
    );

  const partnerNeedsText = partnerAnalysis.reinforcements
    .filter((r) => r.priority !== 'surplus')
    .slice(0, 2)
    .map((r) => r.slotLabel)
    .join('・');

  const remainingTrades = Math.max(0, MAX_USER_TRADES_PER_YEAR - tradesUsedThisYear);

  return (
    <Card ariaLabel="トレード提案デスク" className="trade-builder">
      <div className="trade-builder__header">
        <div>
          <SectionTitle>こちらからトレードを申し込む（最大2対2）</SectionTitle>
          <p className="trade-builder__lead">
            条件を組んで相手球団のGMに打診し、合意が得られればトレードが成立します。打診は1球団につき
            {inquiry.limit}回まで（{inquiry.day.endsWith('-off') ? 'このオフ' : '1日'}
            ）で、同じ条件の回答は何度でも確認できます。相手の編成方針と補強ポイントに合う条件ほど合意しやすく、手元資金（内部留保）から金銭を添えることもできます（主力のプロテクト選手は交渉不可・2人パッケージ放出時は2人目の評価が65%に減衰）。
          </p>
        </div>
        <div className="trade-builder__quota">
          今季残り成立枠：<strong>{remainingTrades}</strong> / {MAX_USER_TRADES_PER_YEAR}件
        </div>
      </div>

      <div className="trade-builder__partner-bar">
        <label className="ui-field">
          交渉相手球団
          <select
            aria-label="トレード交渉相手の球団を選択"
            className="ui-select"
            value={partnerKey}
            onChange={(e) => {
              setPartnerKey(e.target.value as TeamKey);
              setPartnerGiveIds([]);
            }}
          >
            {rivalKeys.map((key) => (
              <option key={key} value={key}>
                {TINFO[key].n}
              </option>
            ))}
          </select>
        </label>
        <div className="trade-builder__partner-intel">
          <span className="trade-builder__intel-chip">
            相手方針：<strong>{CLUB_PLAN_LABEL[partnerPlan.mode]}</strong>
          </span>
          <span className="trade-builder__intel-chip">
            相手の補強ポイント：<strong>{partnerNeedsText || 'バランス補強'}</strong>
          </span>
          <span className="trade-builder__intel-chip">
            残り打診：<strong>{callsLeft}</strong> / {inquiry.limit}回
          </span>
        </div>
        <label className="ui-field">
          金銭を付ける（手元資金 {formatManYen(financeOf(ownClub).reserve ?? 0)}）
          <select
            aria-label="トレードに添える金銭"
            className="ui-select"
            value={offeredCash}
            onChange={(e) => setCash(Number(e.target.value))}
            disabled={cashSteps.length <= 1}
          >
            {cashSteps.map((step) => (
              <option key={step} value={step}>
                {step ? formatManYen(step) : 'なし'}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="trade-builder__columns">
        <PlayerPickList
          title={`${TINFO[playerTeam].ab} 放出候補（最大2名・選択${userGive.length}名）`}
          players={ownRoster}
          selectedIds={userGiveIds}
          onToggle={toggleUser}
          onSelectPlayer={onSelectPlayer}
        />
        <PlayerPickList
          title={`${TINFO[partnerKey].ab} 獲得希望（最大2名・選択${partnerGive.length}名）`}
          players={partnerRoster}
          selectedIds={partnerGiveIds}
          protectedIds={protectedIds}
          onToggle={togglePartner}
          onSelectPlayer={onSelectPlayer}
        />
      </div>

      <div
        className={`trade-builder__verdict trade-builder__verdict--${evaluation?.verdict ?? 'idle'}`}
        role="region"
        aria-label="トレード交渉判定"
      >
        {!evaluation ? (
          <p className="trade-builder__hint">
            自球団から放出する選手と、相手球団から獲得したい選手をそれぞれ1〜2名選択してください。
          </p>
        ) : evaluation.hardBlocked ? (
          <>
            <div className="trade-builder__verdict-head">
              <strong>× この条件では成立しません</strong>
              <div className="trade-builder__actions">
                <Button
                  color="var(--color-surface-muted)"
                  onClick={clearSelection}
                  ariaLabel="選択したトレード候補をクリア"
                >
                  選択クリア
                </Button>
              </div>
            </div>
            <ul className="trade-builder__reasons">
              {evaluation.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </>
        ) : !answered ? (
          <div className="trade-builder__verdict-head">
            <p className="trade-builder__hint">
              {callsLeft > 0
                ? `この条件で${TINFO[partnerKey].press}のGMに打診できます（残り${callsLeft}回）。`
                : `${TINFO[partnerKey].press}への打診は${inquiry.day.endsWith('-off') ? 'このオフ' : '本日'}の上限に達しました。${inquiry.day.endsWith('-off') ? '' : '日を改めて打診してください。'}`}
            </p>
            <div className="trade-builder__actions">
              <Button
                color="var(--color-surface-muted)"
                onClick={clearSelection}
                ariaLabel="選択したトレード候補をクリア"
              >
                選択クリア
              </Button>
              <Button
                color={TINFO[playerTeam].c}
                disabled={callsLeft <= 0}
                onClick={() => inquiry.onInquire(partnerKey, evaluation.offer.id)}
                ariaLabel={`${TINFO[partnerKey].press}のGMにこの条件を打診する`}
              >
                打診する
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="trade-builder__verdict-head">
              <strong>{evaluation.headline}</strong>
              <div className="trade-builder__actions">
                <Button
                  color="var(--color-surface-muted)"
                  onClick={clearSelection}
                  ariaLabel="選択したトレード候補をクリア"
                >
                  選択クリア
                </Button>
                <Button
                  color={TINFO[playerTeam].c}
                  disabled={!evaluation.accepted}
                  onClick={() => {
                    if (!evaluation.accepted) return;
                    onExecuteTrade(evaluation.offer);
                    clearSelection();
                  }}
                  ariaLabel="この条件でトレードを成立させる"
                >
                  トレードを成立させる
                </Button>
              </div>
            </div>
            <blockquote className="prose-gm-bubble">
              {buildGmTradeDialogue({
                partnerTeam: partnerKey,
                verdict: evaluation.verdict,
                partnerPlanMode: partnerPlan.mode,
                reasons: evaluation.reasons,
                userGiveNames: userGive.map((p) => p.name),
                partnerGiveNames: partnerGive.map((p) => p.name),
              })}
            </blockquote>
            <ul className="trade-builder__reasons">
              {evaluation.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Card>
  );
}
