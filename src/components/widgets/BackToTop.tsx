import { useEffect, useState } from 'react';

import { useSettings } from '../../state/settings';
import { focusScreenStart } from '../focusFallback';

/** Scrolled this many screens down, the button shows. */
const SHOWN_AFTER_SCREENS = 1.5;
/** Bars that stick to the top of the screen; the button sits below whichever is stuck. */
const TOP_BARS = '.save-status-banner, .season-nav';
/** The gap between the button and the top of the screen (or the bar above it). */
const GAP = 8;

/** The bottom edge of the bars stuck to the top of the screen (0 when none is). */
function stuckBarsBottom(): number {
  let bottom = 0;
  for (const bar of document.querySelectorAll(TOP_BARS)) {
    const rect = bar.getBoundingClientRect();
    if (rect.height > 0 && rect.top <= 1 && rect.bottom > bottom) bottom = rect.bottom;
  }
  return Math.round(bottom);
}

/**
 * 8c: 先頭へ: a page can run to many screens (a long table, the year in review); once it has
 * scrolled well down, a button takes it back to the top, and focus to the screen's title so
 * the keyboard starts there too. It sits at the top right, below any bar stuck to the top:
 * the bottom of the screen belongs to the game bar and the steps' action bars (指名, 次へ),
 * and a button there would cover them and the last row of the page.
 */
export function BackToTop() {
  const { reduceEffects } = useSettings();
  const [shown, setShown] = useState(false);
  const [top, setTop] = useState(GAP);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const far = window.scrollY > window.innerHeight * SHOWN_AFTER_SCREENS;
      setShown(far);
      if (far) setTop(stuckBarsBottom() + GAP);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
  if (!shown) return null;
  return (
    <button
      type="button"
      className="back-to-top"
      style={{ top }}
      aria-label="先頭へ（ページの先頭に戻る）"
      onClick={() => {
        window.scrollTo({ top: 0, behavior: reduceEffects ? 'auto' : 'smooth' });
        focusScreenStart();
      }}
    >
      <span aria-hidden="true">↑</span>
      <span className="back-to-top__label"> 先頭へ</span>
    </button>
  );
}
