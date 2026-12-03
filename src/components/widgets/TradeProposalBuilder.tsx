import { useMemo, useState } from 'react';

import { CENTRAL, PACIFIC, TINFO } from '../../data';
import {
  analyzeClubStrength,
  buildGmTradeDialogue,
  CLUB_PLAN_LABEL,
  clubPlanFor,
  formatManYen,
  playerCeilingOVR,
  salaryOf,
  type Player,
  type SeasonOutcome,
  type TeamKey,
  type Teams,
} from '../../engine';
import type { TradeOffer } from '../../state/offseason';
import { uiPlayerOverall, roleLabel } from '../../state/offseasonView';
import {
  evaluateUserTradeProposal,
  MAX_USER_TRADES_PER_YEAR,
  protectedPartnerPlayerIds,
} from '../../state/tradeProposal';
import { Button, Card, SectionTitle } from '../ui';

const ALL_TEAMS: TeamKey[] = [...CENTRAL, ...PACIFIC];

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
        {shown.map((player) => {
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
                  {player.age <= 25 && <span>潜在 {playerCeilingOVR(player)}</span>}
                  <span>{formatManYen(salaryOf(player))}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TradeProposalBuilder({
  teams,
  playerTeam,
  outcome,
  tradesUsedThisYear,
  onExecuteTrade,
  onSelectPlayer,
}: {
  teams: Teams;
  playerTeam: TeamKey;
  outcome?: SeasonOutcome;
  tradesUsedThisYear: number;
  onExecuteTrade(offer: TradeOffer): void;
  onSelectPlayer(player: Player): void;
}) {
  const rivalKeys = useMemo(() => ALL_TEAMS.filter((key) => key !== playerTeam), [playerTeam]);
  const [partnerKey, setPartnerKey] = useState<TeamKey>(rivalKeys[0] ?? 'tigers');
  const [userGiveIds, setUserGiveIds] = useState<string[]>([]);
  const [partnerGiveIds, setPartnerGiveIds] = useState<string[]>([]);

  const ownClub = teams[playerTeam];
  const partnerClub = teams[partnerKey];
  const partnerPlan = useMemo(() => clubPlanFor(partnerClub, outcome), [partnerClub, outcome]);
  const partnerAnalysis = useMemo(
    () => analyzeClubStrength(teams, partnerKey, {}),
    [teams, partnerKey],
  );
  const protectedIds = useMemo(
    () => protectedPartnerPlayerIds(partnerClub, outcome),
    [partnerClub, outcome],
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
      }),
    [teams, playerTeam, partnerKey, userGive, partnerGive, outcome, tradesUsedThisYear],
  );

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
            相手球団の編成方針と補強ポイントに合う条件を提示するとトレードが成立します（主力のプロテクト選手は交渉不可・2人パッケージ放出時は2人目の評価が65%に減衰）。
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
        </div>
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
        ) : (
          <>
            <div className="trade-builder__verdict-head">
              <strong>{evaluation.headline}</strong>
              <div className="trade-builder__actions">
                <Button
                  color="var(--color-surface-muted)"
                  onClick={() => {
                    setUserGiveIds([]);
                    setPartnerGiveIds([]);
                  }}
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
                    setUserGiveIds([]);
                    setPartnerGiveIds([]);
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
