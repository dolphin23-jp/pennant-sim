import { forwardRef, type CSSProperties, type ReactNode } from 'react';

import envelopeUrl from '../../assets/offer-envelope.webp';
import { TINFO } from '../../data';
import type { TeamKey } from '../../engine';
import { envelopeSealBox } from './careerMoments';
import { TeamCrest } from './TeamCrest';

export type EnvelopeState = 'sealed' | 'opening' | 'open';

const SEAL = envelopeSealBox();
/** The seal's box on the envelope, and the picture placed inside it so the wax shows. */
const SEAL_STYLE = {
  '--seal-left': `${SEAL.left}%`,
  '--seal-top': `${SEAL.top}%`,
  '--seal-w': `${SEAL.width}%`,
  '--seal-h': `${SEAL.height}%`,
  '--seal-bg-size': `${SEAL.backgroundSize.x}% ${SEAL.backgroundSize.y}%`,
  '--seal-bg-pos': `${SEAL.backgroundPosition.x}% ${SEAL.backgroundPosition.y}%`,
  '--envelope-url': `url(${envelopeUrl})`,
} as CSSProperties;

/**
 * One club's offer after a dismissal, as a letter (JobOffersModal). Sealed, it is the back
 * of a cream envelope (offer-envelope.webp) with the club's crest pressed into the red wax
 * and the club's name under it: a button that opens it. Opening, the seal splits in two and
 * falls away while the envelope drops and the letter (`children`: the offer's details and
 * its button) rises out of it (career-moments.css). Open, it is the letter alone. The
 * section takes focus as it opens, so Tab goes on to the letter's own button.
 */
export const OfferEnvelope = forwardRef<
  HTMLElement,
  {
    teamKey: TeamKey;
    /** Its place among the offers: they are dealt one after another. */
    index: number;
    state: EnvelopeState;
    /** Dealt onto the table as the dialog opens (the first showing, effects on). */
    dealt: boolean;
    onOpen(): void;
    children: ReactNode;
  }
>(function OfferEnvelope({ teamKey, index, state, dealt, onOpen, children }, ref) {
  const info = TINFO[teamKey];
  return (
    <section
      ref={ref}
      className={`card job-offer offer-letter offer-letter--${state}${dealt ? ' offer-letter--dealt' : ''}`}
      style={{ '--team-choice-color': info.c, '--i': index } as CSSProperties}
      aria-label={`${info.n}からの打診`}
      tabIndex={-1}
    >
      {state !== 'open' && (
        <button
          type="button"
          className="offer-envelope"
          style={SEAL_STYLE}
          onClick={onOpen}
          aria-label={`${info.n}からの封書を開封する`}
          aria-hidden={state === 'opening' || undefined}
          tabIndex={state === 'opening' ? -1 : undefined}
        >
          <img
            className="offer-envelope__paper"
            src={envelopeUrl}
            alt=""
            width={640}
            height={446}
            draggable={false}
          />
          <span className="offer-envelope__seal" aria-hidden="true">
            {(['left', 'right'] as const).map((side) => (
              <span key={side} className={`offer-envelope__half offer-envelope__half--${side}`}>
                <span className="offer-envelope__crest">
                  <TeamCrest teamKey={teamKey} size={48} />
                </span>
              </span>
            ))}
          </span>
          <span className="offer-envelope__from" aria-hidden="true">
            {info.n}
          </span>
          <span className="offer-envelope__hint" aria-hidden="true">
            開封する
          </span>
        </button>
      )}
      {state !== 'sealed' && <div className="offer-letter__body">{children}</div>}
    </section>
  );
});
