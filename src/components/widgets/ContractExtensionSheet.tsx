import { useEffect, useRef, useState } from 'react';

import {
  CONTRACT_EXTENSION_BALANCE,
  extensionBudget,
  extensionDemand,
  extensionOfferSalary,
  extensionStatus,
  formatManYen,
  marketSalary,
  preferredExtensionYears,
  respondToExtension,
  salaryOf,
} from '../../engine';
import type { ExtensionResponse, Player, Team } from '../../engine';
import { useGameState } from '../../state/gameState';
import { Button, SegmentedControl } from '../ui';
import { PlayerPortrait } from './PlayerPortrait';
import {
  agreedExtensionText,
  budgetAllowanceText,
  budgetRoomText,
  demandMoodText,
  OVER_BUDGET_TEXT,
  EXTENSION_RESPONSE_TITLE,
  extensionFactorLabel,
  extensionResponseBody,
  latestOwnPlayer,
  useExtensionNegotiation,
} from './contractExtensionModel';
import { useFocusTrap } from './useFocusTrap';

const YEAR_OPTIONS = Array.from(
  {
    length: CONTRACT_EXTENSION_BALANCE.maximumYears - CONTRACT_EXTENSION_BALANCE.minimumYears + 1,
  },
  (_, index) => String(CONTRACT_EXTENSION_BALANCE.minimumYears + index),
);

interface Answer {
  response: ExtensionResponse;
  years: number;
  salary: number;
}

/** The offer form: length, salary against market value, the budget it leaves, and the
 * player's answer. Used inline in the player detail and inside ContractExtensionSheet. */
export function ContractExtensionOffer({
  player,
  team,
  year,
  winPct,
  onUpdatePlayer,
}: {
  player: Player;
  team: Team;
  year: number;
  winPct: number;
  onUpdatePlayer(player: Player): void;
}) {
  const balance = CONTRACT_EXTENSION_BALANCE;
  const preferredYears = preferredExtensionYears(player);
  const [years, setYears] = useState(preferredYears);
  const [percent, setPercent] = useState(100);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const status = extensionStatus(player, year);
  const market = marketSalary(player);
  const salary = extensionOfferSalary(player, percent);
  const budget = extensionBudget(team, player, salary);
  const demand = extensionDemand(team, player, winPct, years);

  const submit = () => {
    const result = respondToExtension(team, player, { years, percent }, { year, winPct });
    setAnswer({ response: result.response, years, salary: result.salary });
    if (result.player !== player) onUpdatePlayer(result.player);
  };

  const answerBlock = answer && (
    <div
      className={`contract-offer__answer contract-offer__answer--${answer.response}`}
      role="status"
      aria-live="polite"
    >
      <strong>{EXTENSION_RESPONSE_TITLE[answer.response]}</strong>
      <span>{extensionResponseBody(answer.response, answer.years, answer.salary)}</span>
    </div>
  );

  if (status !== 'open')
    return (
      <div className="contract-offer">
        {answerBlock}
        {!answer && status === 'agreed' && (
          <p className="contract-offer__status">合意済み：{agreedExtensionText(player)}</p>
        )}
        {!answer && status === 'refused' && (
          <p className="contract-offer__status">今季の交渉は打ち切りになりました。</p>
        )}
      </div>
    );

  return (
    <div className="contract-offer">
      <dl className="contract-offer__facts">
        <div>
          <dt>市場価値</dt>
          <dd>{formatManYen(market)}</dd>
        </div>
        <div>
          <dt>現在の年俸</dt>
          <dd>{formatManYen(salaryOf(player))}</dd>
        </div>
      </dl>

      <div className="contract-offer__field">
        <span className="contract-offer__label" id={`contract-years-${player.id}`}>
          契約年数
          <small>本人の希望は{preferredYears}年</small>
        </span>
        <SegmentedControl
          options={YEAR_OPTIONS.map((value) => ({
            id: value,
            label: `${value}年`,
            ariaLabel: `${value}年契約`,
          }))}
          value={String(years)}
          onChange={(value) => setYears(Number(value))}
          ariaLabel="契約年数"
        />
      </div>

      <div className="contract-offer__field">
        <label className="contract-offer__label" htmlFor={`contract-salary-${player.id}`}>
          年俸
          <small>市場価値の{percent}%</small>
        </label>
        <div className="contract-offer__salary">
          <input
            id={`contract-salary-${player.id}`}
            type="range"
            min={balance.minimumOfferPercent}
            max={balance.maximumOfferPercent}
            step={balance.offerPercentStep}
            value={percent}
            aria-valuetext={`${formatManYen(salary)}、市場価値の${percent}%`}
            onChange={(event) => setPercent(Number(event.target.value))}
          />
          <strong>{formatManYen(salary)}</strong>
        </div>
      </div>

      <div
        className={`contract-offer__budget${budget.affordable ? '' : ' contract-offer__budget--over'}`}
      >
        <span>来季の予算</span>
        <span>
          現在 {budgetRoomText(budget.roomBefore)} → 提示後{' '}
          <strong>{budgetRoomText(budget.roomAfter)}</strong>
        </span>
        {budgetAllowanceText(budget) && (
          <span className="contract-offer__allowance">{budgetAllowanceText(budget)}</span>
        )}
      </div>

      <div className="contract-offer__mood">
        <span className="contract-offer__label">交渉の感触</span>
        <p>{demandMoodText(demand.requiredPercent)}</p>
        {demand.factors.length > 0 && (
          <ul>
            {demand.factors.map((factor) => (
              <li
                key={factor.id}
                className={
                  factor.percent > 0
                    ? 'contract-offer__mood--harder'
                    : 'contract-offer__mood--easier'
                }
              >
                {extensionFactorLabel(factor, demand)}
              </li>
            ))}
          </ul>
        )}
      </div>

      {answerBlock}

      <p className="contract-offer__hint">
        {budget.affordable
          ? '「この条件では難しい」と断られると、今季はこれ以上交渉できません。'
          : OVER_BUDGET_TEXT}
      </p>
      <Button onClick={submit} disabled={!budget.affordable} ariaLabel="この条件で契約延長を提示">
        この条件で提示
      </Button>
    </div>
  );
}

/** The offer form as a sheet, opened from 球団情報's FA watch list. */
export function ContractExtensionSheet({ player, onClose }: { player: Player; onClose(): void }) {
  const game = useGameState();
  const negotiation = useExtensionNegotiation();
  const dialogRef = useRef<HTMLDivElement>(null);
  const current = latestOwnPlayer(negotiation.team, player);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => dialogRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  useFocusTrap(dialogRef, true);

  return (
    <div
      className="player-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <div
        className="player-modal contract-sheet"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="contract-sheet-title"
        tabIndex={-1}
      >
        <header className="player-modal__header contract-sheet__header">
          <div className="player-modal__identity">
            <PlayerPortrait player={current} teamKey={game.playerTeam} size={56} />
            <div>
              <p className="contract-sheet__eyebrow">CONTRACT EXTENSION · 契約交渉テーブル</p>
              <h1 className="player-modal__title" id="contract-sheet-title">
                契約延長の提示
              </h1>
              <div className="player-modal__meta">
                <button
                  type="button"
                  className="roster-player-button"
                  onClick={() => {
                    onClose();
                    game.selectPlayer(current);
                  }}
                >
                  {current.name}
                </button>
                <span className="contract-sheet__meta">
                  {current.age}歳・{current.isP ? current.role : current.pos}
                </span>
              </div>
            </div>
          </div>
          <Button
            onClick={onClose}
            color="var(--color-surface-muted)"
            ariaLabel="契約延長の提示を閉じる"
          >
            閉じる
          </Button>
        </header>
        <div className="player-modal__body">
          {negotiation.team && negotiation.open ? (
            <ContractExtensionOffer
              player={current}
              team={negotiation.team}
              year={negotiation.year}
              winPct={negotiation.winPct}
              onUpdatePlayer={game.updatePlayer}
            />
          ) : (
            <p className="contract-offer__status">
              契約延長はシーズン中（ポストシーズンまで）に提示できます。
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
