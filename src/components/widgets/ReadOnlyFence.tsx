import { useEffect, useRef, type ReactNode } from 'react';

/**
 * In a tab that does not hold the saves (another tab of the game writes them), the steps
 * that move the game on stay in view but cannot be used: they are made inert, with a note
 * saying why and how to switch. The wrapper is always there (display: contents), so the
 * steps keep their state when the tab's access changes.
 */
export function ReadOnlyFence({
  readOnly,
  what,
  children,
}: {
  readOnly: boolean;
  /** What cannot go ahead here: 「オフシーズン」. */
  what: string;
  children: ReactNode;
}) {
  const fence = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // React 18 does not know the attribute: set it on the element.
    if (readOnly) fence.current?.setAttribute('inert', '');
    else fence.current?.removeAttribute('inert');
  }, [readOnly]);
  return (
    <>
      {readOnly && (
        <p className="read-only-fence__note" role="note">
          このゲームは別のタブで進めているため、このタブでは{what}
          を進められません。上の「このタブで続ける」で、このタブに切り替えられます。
        </p>
      )}
      <div
        ref={fence}
        className={readOnly ? 'read-only-fence read-only-fence--on' : 'read-only-fence'}
      >
        {children}
      </div>
    </>
  );
}
