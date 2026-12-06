import { useEffect, useMemo, useRef, useState } from 'react';

import {
  GLOSSARY_CATEGORY_LABEL,
  searchGlossary,
  type GlossaryCategory,
  type GlossaryEntry,
} from '../../data/glossary';
import { Button } from '../ui';
import { guideActions } from '../../state/onboarding';
import { ModalShell } from './ModalShell';

const CATEGORIES = Object.keys(GLOSSARY_CATEGORY_LABEL) as GlossaryCategory[];

/**
 * 用語集: every term the screens use without explaining, by kind, with a search box. Opened at
 * a term (from a <Term>), it scrolls to that entry and marks it.
 */
export function GlossarySheet({
  initialTermId,
  onShowGuide,
  onClose,
}: {
  initialTermId?: string;
  /** Shows the first-season guide again on the home tab. */
  onShowGuide?(): void;
  onClose(): void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  // 8a: opening the glossary is the guide's last step, however it was opened.
  useEffect(() => guideActions.complete('glossary'), []);
  const entries = useMemo(() => searchGlossary(query), [query]);

  useEffect(() => {
    window.requestAnimationFrame(() => {
      const target = initialTermId
        ? dialogRef.current?.querySelector<HTMLElement>(`#glossary-${initialTermId}`)
        : null;
      if (target) {
        target.scrollIntoView?.({ block: 'center' });
        target.focus({ preventScroll: true });
      } else if (window.matchMedia?.('(pointer: fine)').matches) {
        // With a mouse and keyboard, straight to the search box.
        dialogRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
      } else {
        // On a touch screen the search box would open the keyboard over half the list: the
        // title takes focus, and a tap on the box searches.
        dialogRef.current?.querySelector<HTMLElement>('#glossary-sheet-title')?.focus();
      }
    });
  }, [initialTermId]);

  const byCategory = (category: GlossaryCategory): GlossaryEntry[] =>
    entries.filter((entry) => entry.category === category);

  return (
    // Focus goes to the term it was opened at, or to the search box (the title on a phone).
    <ModalShell
      onClose={onClose}
      backdropClassName="player-modal-backdrop glossary-sheet-backdrop"
      className="player-modal player-modal--narrow glossary-sheet"
      labelledBy="glossary-sheet-title"
      dialogRef={dialogRef}
      autoFocus={false}
    >
      <header className="player-modal__header">
        <div>
          <h1 className="player-modal__title" id="glossary-sheet-title" tabIndex={-1}>
            用語集
          </h1>
          <p className="glossary-sheet__lead">画面に出てくる指標や制度の意味です。</p>
        </div>
        <Button onClick={onClose} color="var(--color-surface-muted)" ariaLabel="用語集を閉じる">
          閉じる
        </Button>
      </header>
      <div className="player-modal__body">
        <label className="glossary-sheet__search">
          <span className="visually-hidden">用語を検索</span>
          <input
            type="search"
            className="ui-input"
            placeholder="用語を検索（例：WAR、登録、予算）"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {entries.length === 0 && (
          <p className="glossary-sheet__empty" role="status">
            「{query}」に当てはまる用語はありません。
          </p>
        )}
        {CATEGORIES.map((category) => {
          const list = byCategory(category);
          if (!list.length) return null;
          return (
            <section
              key={category}
              className="glossary-sheet__section"
              aria-label={GLOSSARY_CATEGORY_LABEL[category]}
            >
              <h2 className="glossary-sheet__category">{GLOSSARY_CATEGORY_LABEL[category]}</h2>
              <dl className="glossary-sheet__list">
                {list.map((entry) => (
                  <div
                    key={entry.id}
                    id={`glossary-${entry.id}`}
                    className={`glossary-entry${entry.id === initialTermId ? ' glossary-entry--focus' : ''}`}
                    tabIndex={-1}
                  >
                    <dt className="glossary-entry__term">{entry.term}</dt>
                    <dd className="glossary-entry__summary">{entry.summary}</dd>
                    <dd className="glossary-entry__detail">{entry.detail}</dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
        {onShowGuide && (
          <section className="glossary-sheet__section" aria-label="はじめてのガイド">
            <h2 className="glossary-sheet__category">はじめてのガイド</h2>
            <p className="glossary-entry__detail">
              試合の進め方、オーダー、一軍・二軍、ニュースの見方を、ホームのガイドでもう一度たどれます。
            </p>
            <Button
              onClick={() => {
                onShowGuide();
                onClose();
              }}
              color="var(--color-surface-muted)"
            >
              ガイドをもう一度表示
            </Button>
          </section>
        )}
      </div>
    </ModalShell>
  );
}
