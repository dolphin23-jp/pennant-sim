import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * The 「メニュー」 dropdown on a screen header (season board, postseason and offseason
 * heroes): rarely used, page-leaving actions such as 新しいゲーム and タイトルへ live
 * here instead of beside the screen's primary action. Styles: .season-menu in
 * scoreboard.css (a lamp panel, so it reads the same on any dark header).
 */
export function HeaderMenu({ children }: { children: ReactNode }) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // The native <details> menu stays open until toggled again; close it on a pick, on a
  // press outside it and on Escape, like any other dropdown.
  useEffect(() => {
    if (!menuOpen) return;
    const close = () => menuRef.current?.removeAttribute('open');
    const handlePointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      close();
      menuRef.current?.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <details
      className="season-menu"
      ref={menuRef}
      onToggle={(event) => setMenuOpen(event.currentTarget.open)}
    >
      <summary aria-label="その他のメニュー">メニュー</summary>
      {/* Any pick closes the menu first (capture phase), before its dialog opens. */}
      <div
        className="season-menu__panel"
        onClickCapture={() => menuRef.current?.removeAttribute('open')}
      >
        {children}
      </div>
    </details>
  );
}
