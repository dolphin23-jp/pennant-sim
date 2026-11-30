import type { ReactNode } from 'react';

import type { LeadLine, PostseasonFate } from '../../../state/postseasonView';
import { BackToTitleButton, Button, NewGameButton } from '../../ui';
import { HeaderMenu } from '../../widgets/HeaderMenu';

/** A line whose bracketed record wraps as one piece where it can. */
function Line({ line }: { line: LeadLine }) {
  return (
    <>
      {line.headline}
      {line.detail && <span className="postseason-header__detail">{line.detail}</span>}
    </>
  );
}

/** The postseason scene header: what happens here (or who won), how the user's club fares,
 * the way back to the season's standings and records, and the メニュー. */
export function PostseasonHeader({
  lead,
  fate,
  actions,
  onBackToSeason,
  onStartNewGame,
  onGoToTitle,
  atRisk,
}: {
  lead: LeadLine;
  fate: PostseasonFate | null;
  actions?: ReactNode;
  onBackToSeason(): void;
  onStartNewGame(): void;
  onGoToTitle(): void;
  /** Why leaving for the title could lose progress now (asked first), or null. */
  atRisk: string | null;
}) {
  return (
    <header className="postseason-header">
      <div className="postseason-header__text">
        <h1 className="postseason-header__title">ポストシーズン</h1>
        <div className="postseason-header__lead">
          <Line line={lead} />
        </div>
        {fate && (
          <p className={`postseason-fate postseason-fate--${fate.tone}`}>
            <span className="postseason-fate__tag">自球団</span>
            <span>
              <Line line={fate} />
            </span>
          </p>
        )}
      </div>
      <div className="postseason-header__actions">
        {actions}
        <Button
          onClick={onBackToSeason}
          color="var(--color-surface-muted)"
          ariaLabel="シーズン画面へ戻る（順位表・成績・記録）"
        >
          シーズン画面
        </Button>
        <HeaderMenu>
          <NewGameButton onStartNewGame={onStartNewGame} />
          <BackToTitleButton onGoToTitle={onGoToTitle} atRisk={atRisk} />
        </HeaderMenu>
      </div>
    </header>
  );
}
