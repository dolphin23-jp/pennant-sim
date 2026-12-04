import type { SportsPaperDeck } from '../../presentation/prose';

/**
 * 彩り: wording from templates, written to suit the game but not a report of it. Facts come
 * from the record (the box score, the season series, last October); the template prose beside
 * them is marked so the two are never read as one.
 */
export function ColorTag() {
  return (
    <span className="prose-color-tag" aria-label="彩り：定型文による演出。事実は記録欄を参照">
      彩り
    </span>
  );
}

/** The sports paper's deck: facts from the record first, then its color. */
export function PaperDeck({ deck, inline = false }: { deck: SportsPaperDeck; inline?: boolean }) {
  return (
    <div className={`prose-paper-deck${inline ? ' prose-paper-deck--inline' : ''}`}>
      {deck.facts.length > 0 && (
        <ul className="prose-paper-deck__facts" aria-label="この対戦の記録">
          {deck.facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
      <div className="prose-paper-deck__color">
        <ColorTag />
        {deck.showdownLead && <div className="prose-paper-deck__lead">{deck.showdownLead}</div>}
        <p className="prose-paper-deck__subhead">{deck.subhead}</p>
      </div>
    </div>
  );
}
