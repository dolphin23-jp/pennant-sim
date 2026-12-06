import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { glossaryEntry } from '../../data/glossary';
import { useOpenGlossary } from '../glossaryContext';

/** The bubble's place under its word, kept inside the screen. */
function placeBelow(rect: DOMRect): { top: number; left: number } {
  const width = Math.min(280, window.innerWidth - 16);
  return {
    top: rect.bottom + 6,
    left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
  };
}

/**
 * A word the 用語集 explains: tapped (or focused and Enter), it shows the one-line summary
 * beside it, with a link to the full entry. Works the same with a mouse, a finger or a
 * keyboard, unlike a title attribute.
 */
export function Term({ id, children }: { id: string; children?: ReactNode }) {
  const entry = glossaryEntry(id);
  const openGlossary = useOpenGlossary();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const tipId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const target = event.target as Node | null;
      if (target && (buttonRef.current?.contains(target) || tipRef.current?.contains(target)))
        return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    // A scroll carries the bubble along with its word (it is fixed to the screen); it closes
    // only once the word has left the screen, not at the first nudge of a finger.
    const onMove = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) setOpen(false);
      else setPosition(placeBelow(rect));
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  if (!entry) return <>{children}</>;

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) setPosition(placeBelow(rect));
    setOpen(true);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="term"
        aria-expanded={open}
        aria-controls={open ? tipId : undefined}
        aria-label={`${typeof children === 'string' ? children : entry.term}（用語の説明を表示）`}
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
      >
        {children ?? entry.term}
      </button>
      {open && position && (
        <span
          ref={tipRef}
          id={tipId}
          // It holds a button, so it is a group the word opens (a disclosure), not a tooltip.
          role="group"
          aria-label={`${entry.term}の説明`}
          className="term-tip"
          style={{ top: position.top, left: position.left }}
        >
          <strong className="term-tip__term">{entry.term}</strong>
          <span className="term-tip__summary">{entry.summary}</span>
          <button
            type="button"
            className="term-tip__more"
            onClick={() => {
              setOpen(false);
              // The word, not this button (gone once the bubble closes), gets focus back when
              // the 用語集 closes.
              buttonRef.current?.focus();
              openGlossary(entry.id);
            }}
          >
            用語集で詳しく
          </button>
        </span>
      )}
    </>
  );
}
