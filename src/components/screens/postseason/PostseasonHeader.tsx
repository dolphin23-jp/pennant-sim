import type { ReactNode } from 'react';

import type { LeadLine, PostseasonFate } from '../../../state/postseasonView';
import { BackToTitleButton, NewGameButton } from '../../ui';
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
 * and the step's action beside the メニュー. */
export function PostseasonHeader({
  lead,
  fate,
  actions,
  onStartNewGame,
  onGoToTitle,
}: {
  lead: LeadLine;
  fate: PostseasonFate | null;
  actions: ReactNode;
  onStartNewGame(): void;
  onGoToTitle(): void;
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
        <HeaderMenu>
          <NewGameButton onStartNewGame={onStartNewGame} />
          <BackToTitleButton onGoToTitle={onGoToTitle} />
        </HeaderMenu>
      </div>
    </header>
  );
}
