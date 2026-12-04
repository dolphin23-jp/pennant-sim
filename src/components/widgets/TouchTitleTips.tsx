import { useEffect, useState } from 'react';

const SHOW_MS = 4000;

/**
 * A finger cannot hover, so the help text many controls keep in a title attribute never
 * shows on a phone. After a tap, the nearest element with a title that says more than its
 * own label shows that text in a bubble for a few seconds. A mouse keeps the browser's own
 * tooltip.
 */
export function TouchTitleTips() {
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);

  useEffect(() => {
    let touch = false;
    let timer = 0;
    const onPointerDown = (event: PointerEvent) => {
      touch = event.pointerType === 'touch' || event.pointerType === 'pen';
    };
    const onClick = (event: MouseEvent) => {
      if (!touch) return;
      const target = event.target instanceof Element ? event.target : null;
      const host = target?.closest<HTMLElement>('[title]');
      const text = host?.getAttribute('title')?.trim();
      const label = host?.textContent?.trim() ?? '';
      if (!host || !text || text === label) {
        setTip(null);
        return;
      }
      const rect = host.getBoundingClientRect();
      const width = Math.min(260, window.innerWidth - 16);
      const below = rect.bottom + 8 + 60 < window.innerHeight;
      setTip({
        text,
        top: below ? rect.bottom + 8 : Math.max(8, rect.top - 68),
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setTip(null), SHOW_MS);
    };
    const hide = () => setTip(null);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('click', onClick);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('click', onClick);
      window.removeEventListener('scroll', hide, true);
    };
  }, []);

  if (!tip) return null;
  return (
    <div className="touch-title-tip" role="status" style={{ top: tip.top, left: tip.left }}>
      {tip.text}
    </div>
  );
}
