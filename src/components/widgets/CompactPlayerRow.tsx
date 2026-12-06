import type { ReactNode } from 'react';

import { GoldStar } from '../ui';
import { PHONE_PAGE_SIZE } from './useMediaQuery';

/**
 * A player in two lines for phone lists: name, gold star and who the player is (club, place,
 * age) with the key figure at the right, then the main numbers and status icons. Everything
 * else is one tap away in the player detail.
 */
export function CompactPlayerRow({
  name,
  gold = false,
  meta,
  stats,
  badges,
  figureLabel,
  figure,
  leading,
  highlighted = false,
  onSelect,
}: {
  name: string;
  gold?: boolean;
  meta: ReactNode;
  stats: ReactNode;
  badges?: ReactNode;
  figureLabel: string;
  figure: ReactNode;
  /** A rank or a compare checkbox at the left. */
  leading?: ReactNode;
  /** The user's club. */
  highlighted?: boolean;
  onSelect(): void;
}) {
  return (
    <article className={`compact-row${highlighted ? ' compact-row--own' : ''}`}>
      {leading !== undefined && <div className="compact-row__lead">{leading}</div>}
      <div className="compact-row__main">
        <div className="compact-row__line">
          <button
            className="roster-player-button compact-row__name"
            type="button"
            onClick={onSelect}
            aria-label={`${name}の詳細を表示`}
          >
            {name}
          </button>
          {gold && <GoldStar />}
          <span className="compact-row__meta">{meta}</span>
        </div>
        <div className="compact-row__line compact-row__line--stats">
          <span className="compact-row__stats">{stats}</span>
          {badges}
        </div>
      </div>
      <div className="compact-row__figure">
        <span>{figureLabel}</span>
        <strong>{figure}</strong>
      </div>
    </article>
  );
}

/** 「さらに30人を表示（残り12人）」 under a paged phone list. */
export function ShowMoreRows({
  remaining,
  onMore,
  pageSize = PHONE_PAGE_SIZE,
}: {
  remaining: number;
  onMore(): void;
  /** The rows one press adds (usePaged's page size). */
  pageSize?: number;
}) {
  if (remaining <= 0) return null;
  return (
    <button type="button" className="compact-list__more" onClick={onMore}>
      さらに{Math.min(pageSize, remaining)}人を表示（残り{remaining}人）
    </button>
  );
}
