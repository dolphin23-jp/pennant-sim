import { useEffect, useMemo, useState, type CSSProperties } from 'react';

import ballUrl from '../../assets/keepsake-ball.webp';
import { TINFO } from '../../data';
import type { FirstCareerMark } from '../../engine';
import { useOptionalGameState } from '../../state/gameState';
import { useSettings } from '../../state/settings';
import {
  keepsakeFromMark,
  keepsakeShelfKey,
  shelfOrder,
  type KeepsakeWriting,
} from './careerMoments';
import { useFirstView } from './useFirstView';

/**
 * A keepsake ball on its wooden stand (keepsake-ball.webp, a generated picture), with the
 * mark written by hand across its clean panel: the scope small, the first large, the date
 * under them (career-moments.css). Too small to write on (`written` false), it is the ball
 * alone. The writing is text, read out with the ball; the picture itself is decorative.
 */
export function KeepsakeBall({
  writing,
  written = true,
  className,
  style,
}: {
  writing: KeepsakeWriting;
  written?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span className={`keepsake-ball${className ? ` ${className}` : ''}`} style={style}>
      <img
        className="keepsake-ball__art"
        src={ballUrl}
        alt=""
        width={289}
        height={360}
        decoding="async"
        draggable={false}
      />
      {written && (
        <span className="keepsake-ball__panel">
          <span
            className="keepsake-ball__prefix"
            data-long={writing.prefix.length > 3 || undefined}
          >
            {writing.prefix}
          </span>
          <span
            className="keepsake-ball__suffix"
            data-long={writing.suffix.length > 3 || undefined}
          >
            {writing.suffix}
          </span>
          {writing.date && <span className="keepsake-ball__date">{writing.date}</span>}
        </span>
      )}
      <span className="keepsake-ball__shine" aria-hidden="true" />
    </span>
  );
}

/** Notices whose ball has already been presented in this session: it is set down once, when
 * the notice first appears, not each time the dashboard is opened again. */
const presented = new Set<string>();

/**
 * Beside a first-mark notice (NoticeCenter): the keepsake ball, set down on the card the
 * first time the notice is shown, with a paper tag tied to its stand that names the mark and
 * the day. aria-hidden: the notice's title already says it.
 */
export function NoticeKeepsake({
  noticeId,
  writing,
}: {
  noticeId: string;
  writing: KeepsakeWriting;
}) {
  const { reduceEffects } = useSettings();
  // Read once, on mount, so the ball lands through to the end even after it is marked.
  const [fresh] = useState(() => !presented.has(noticeId));
  useEffect(() => {
    presented.add(noticeId);
  }, [noticeId]);
  const entering = fresh && !reduceEffects;
  return (
    <span
      className={`notice-keepsake${entering ? ' notice-keepsake--entering' : ''}`}
      aria-hidden="true"
    >
      <KeepsakeBall writing={writing} written={false} className="notice-keepsake__ball" />
      <span className="notice-keepsake__tag">
        <span className="notice-keepsake__prefix">{writing.prefix}</span>
        <span className="notice-keepsake__suffix">{writing.suffix}</span>
        {writing.date && <span className="notice-keepsake__date">{writing.date}</span>}
      </span>
    </span>
  );
}

/**
 * 記念球の棚 (CareerTab): one keepsake ball for each of the player's first marks, in the
 * order they were earned, standing on a wooden shelf, each dated on its panel and tagged
 * with the opponent. The first time the shelf comes into view the balls are set down on it
 * one after another (useFirstView: once per world and player, and again once a new ball
 * joins them); under 演出を控えめに they simply stand there.
 */
export function KeepsakeShelf({
  playerId,
  marks,
}: {
  playerId: string;
  marks: readonly FirstCareerMark[];
}) {
  const game = useOptionalGameState();
  const ordered = useMemo(() => shelfOrder(marks), [marks]);
  const worldId = game?.worldId ?? '';
  const { ref, state } = useFirstView<HTMLUListElement>(
    worldId ? keepsakeShelfKey(worldId, playerId, ordered.length) : null,
  );
  if (!ordered.length) return null;
  return (
    <ul ref={ref} className={`keepsake-shelf keepsake-shelf--${state}`} aria-label="記念球の棚">
      {ordered.map((mark, index) => {
        const writing = keepsakeFromMark(mark);
        const opponent = TINFO[mark.opponentKey]?.press;
        return (
          <li
            key={`${mark.kind}:${mark.date}`}
            className="keepsake-shelf__item"
            style={{ '--i': Math.min(index, 8) } as CSSProperties}
          >
            <KeepsakeBall writing={writing} className="keepsake-shelf__ball" />
            {opponent && <span className="keepsake-shelf__tag">対{opponent}</span>}
          </li>
        );
      })}
    </ul>
  );
}
