/**
 * 8c: where focus goes when the element that had it is gone or cannot take it: a screen
 * changed under it (a club chosen, a new game started), or the button that opened a dialog
 * is disabled by then. The screen's title, or its main region; not the top of the page,
 * dozens of Tab presses from the game bar.
 */
export function focusScreenStart(): void {
  if (typeof document === 'undefined') return;
  const main = document.querySelector<HTMLElement>('main');
  if (!main) return;
  // A screen's own title, else the screen itself (its main region, named for it): a card's
  // heading further down is not where the screen starts.
  const target = main.querySelector<HTMLElement>('h1') ?? main;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

let interacted = false;
if (typeof document !== 'undefined') {
  const mark = () => {
    interacted = true;
  };
  document.addEventListener('pointerdown', mark, { capture: true, once: true });
  document.addEventListener('keydown', mark, { capture: true, once: true });
}

/** Whether focus has nowhere to be: on the page itself, or on an element since removed. */
export function focusIsLost(): boolean {
  if (typeof document === 'undefined') return false;
  const now = document.activeElement;
  return !now || now === document.body || !now.isConnected;
}

/** Whether `element` can take focus now: on the page, shown, and not disabled. */
export function canTakeFocus(element: HTMLElement): boolean {
  return (
    element.isConnected &&
    !(element as HTMLButtonElement).disabled &&
    element.getClientRects().length > 0
  );
}

/**
 * Watches the frames after a screen change (about four seconds: a screen loads lazily, and a
 * new world is built before the season shows): whenever focus is lost there (the old
 * screen's button removed, then maybe the old screen's title too) it goes to the screen's
 * start. Focus the user has put somewhere is left alone. Returns a cancel.
 */
export function focusScreenStartWhenReady(maxFrames = 240): () => void {
  // Before the user has done anything (the page just opened, a save loading) focus stays
  // where the browser put it.
  if (!interacted) return () => {};
  let frame = 0;
  let handle = 0;
  const attempt = () => {
    if (focusIsLost()) focusScreenStart();
    if (frame++ < maxFrames) handle = window.requestAnimationFrame(attempt);
  };
  handle = window.requestAnimationFrame(attempt);
  return () => window.cancelAnimationFrame(handle);
}

/** The game bar's id: the skip link at the top of the page goes to it. */
export const GAME_BAR_ID = 'game-bar';

/** Focus on the game bar's first button that can be pressed (or the bar itself). */
export function focusGameBar(): boolean {
  const bar = document.getElementById(GAME_BAR_ID);
  if (!bar) return false;
  const button = [...bar.querySelectorAll<HTMLElement>('button')].find(canTakeFocus);
  (button ?? bar).focus();
  return true;
}
