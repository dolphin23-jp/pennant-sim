import { useEffect } from 'react';

/** How long the burst holds before it clears by itself. */
const BURST_MS = 2800;
/** Names written under 「覚醒」; the rest are counted. */
const NAMES_SHOWN = 3;

/**
 * 覚醒: lightning strikes twice over the storm-lit ballpark, an electric ring bursts from
 * the middle, and the word lands with the names of the players who broke through
 * (showpiece.css). It clears itself, or on a click or Escape. The caller leaves it out when
 * effects are reduced; the list of awakenings below says the same thing in words.
 */
export function AwakeningBurst({ names, onDone }: { names: readonly string[]; onDone(): void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDone, BURST_MS);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onDone]);

  const shown = names.slice(0, NAMES_SHOWN);
  const rest = names.length - shown.length;
  return (
    <div className="awakening-burst" role="presentation" onClick={onDone}>
      <div className="awakening-burst__storm" aria-hidden="true" />
      <span className="awakening-burst__bolt awakening-burst__bolt--left" aria-hidden="true" />
      <span className="awakening-burst__bolt awakening-burst__bolt--right" aria-hidden="true" />
      <span className="awakening-burst__ring" aria-hidden="true" />
      <span className="awakening-burst__flash" aria-hidden="true" />
      <div className="awakening-burst__text" role="status">
        <span className="awakening-burst__eyebrow">AWAKENING</span>
        <strong className="awakening-burst__word">覚醒</strong>
        <span className="awakening-burst__names">
          {shown.join('・')}
          {rest > 0 ? ` ほか${rest}人` : ''}
        </span>
      </div>
    </div>
  );
}
