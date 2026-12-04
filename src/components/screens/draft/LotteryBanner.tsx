import type { CSSProperties } from 'react';

import { TINFO } from '../../../data';
import { describeDraftLotteryDrama } from '../../../presentation/prose';
import type { LotteryOutcome } from '../../../state/draftBoard';
import { teamTextColor } from '../../ui';

/**
 * Persistent summary banner of the user's latest first-round nomination on DraftScreen.
 * Shows the vermilion 交渉権確定 hanko seal on a win and color-coded competing club chips.
 */
export function LotteryBanner({ outcome, year }: { outcome: LotteryOutcome; year: number }) {
  const classes = [
    'draft-lottery',
    outcome.won ? 'draft-lottery--won' : 'draft-lottery--lost',
    outcome.contested && 'draft-lottery--contested',
  ]
    .filter(Boolean)
    .join(' ');
  const bidders = outcome.bidders ?? [];
  const dramaText =
    outcome.contested && outcome.prospectName && outcome.winner && bidders.length > 1
      ? describeDraftLotteryDrama({
          year,
          prospectName: outcome.prospectName,
          bidderKeys: bidders,
          winnerKey: outcome.winner,
          wave: outcome.wave,
        })
      : outcome.wave >= 2 && outcome.won && outcome.prospectName && outcome.playerTeam
        ? `${TINFO[outcome.playerTeam].press}は抽選外れのショックを引きずらず、素早い方針転換で外れ1位・${outcome.prospectName}の交渉権をしっかり確保した。`
        : null;

  return (
    <div className={classes} role="status">
      <div className="draft-lottery__result">
        <div className="draft-lottery__top">
          {outcome.won ? (
            <span className="draft-lottery__seal" aria-hidden="true">
              交渉権確定
            </span>
          ) : (
            <span className="draft-lottery__seal draft-lottery__seal--lost" aria-hidden="true">
              抽選外れ
            </span>
          )}
          <strong className="draft-lottery__headline">{outcome.headline}</strong>
        </div>
        <span className="draft-lottery__detail">{outcome.detail}</span>
        {dramaText && <p className="prose-lottery-drama">{dramaText}</p>}
        {bidders.length > 1 && (
          <div className="draft-lottery__bidders" aria-label="競合球団">
            <span className="draft-lottery__bidders-label">入札球団：</span>
            {bidders.map((teamKey) => {
              const info = TINFO[teamKey];
              const won = teamKey === outcome.winner;
              return (
                <span
                  key={teamKey}
                  className={`draft-lottery__club${won ? ' draft-lottery__club--winner' : ''}`}
                  style={{ color: teamTextColor(info.c) } as CSSProperties}
                >
                  {info.ab}
                  {won ? '（獲得）' : ''}
                </span>
              );
            })}
          </div>
        )}
        {outcome.others.length > 0 && (
          <span className="draft-lottery__others">ほかの競合：{outcome.others.join('、')}</span>
        )}
      </div>
    </div>
  );
}
