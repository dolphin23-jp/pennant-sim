import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';

import { canTakeFocus, focusIsLost, focusScreenStart } from '../focusFallback';
import { createBackLayers, type BackLayer, type BackLayers } from './backLayers';
import { bodyScrollLock, modalStack } from './modalStack';
import { useFocusTrap } from './useFocusTrap';

// The browser's back button closes the top layer (a dialog, or a screen opened over the home
// tab) instead of leaving the game: the rules are in backLayers.ts.

let backLayers: BackLayers | null = null;

function windowBackLayers(): BackLayers {
  if (backLayers) return backLayers;
  const layers = createBackLayers({
    push: () => window.history.pushState({ pennantLayer: true }, ''),
    back: (count) => window.history.go(-count),
    soon: (run) => queueMicrotask(run),
    after: (ms, run) => {
      window.setTimeout(run, ms);
    },
  });
  window.addEventListener('popstate', () => layers.popped());
  backLayers = layers;
  return layers;
}

/** While `open`, the browser's back button calls `onClose` instead of leaving the page. A layer
 * without `onClose` must be answered: the back button leaves it open. */
export function useBackButton(
  open: boolean,
  onClose?: () => boolean | void | Promise<boolean | void>,
): void {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open || typeof window === 'undefined' || !window.history?.pushState) return;
    const layers = windowBackLayers();
    const layer: BackLayer = {
      close: () => (closeRef.current ? closeRef.current() : false),
    };
    layers.open(layer);
    return () => layers.release(layer);
  }, [open]);
}

// The element focused before the current one, for a dialog that took focus as it mounted.
let previousFocus: HTMLElement | null = null;
let currentFocus: HTMLElement | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener(
    'focusin',
    (event) => {
      if (!(event.target instanceof HTMLElement) || event.target === currentFocus) return;
      previousFocus = currentFocus;
      currentFocus = event.target;
    },
    true,
  );
}

/** Frames to wait for a disabled opener (観戦する while the game is filed) to come back. */
const OPENER_WAIT_FRAMES = 90;

/**
 * Gives focus back to whatever opened the dialog once it closes (or unmounts). An opener
 * still disabled (the game bar's button while the watched game is filed) is waited for a
 * moment; one that is gone, or stays disabled, hands focus to the screen's heading
 * (focusScreenStart) rather than leaving it at the top of the page.
 */
export function useReturnFocus(containerRef: RefObject<HTMLElement | null>, open: boolean): void {
  useLayoutEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const focused = document.activeElement;
    // A button disabled while it worked (観戦する while the game is played) drops focus to the
    // page before the dialog opens: the opener is then the last element that had it.
    const opener =
      focused instanceof HTMLElement &&
      focused !== document.body &&
      !containerRef.current?.contains(focused)
        ? focused
        : focused === document.body && currentFocus && !containerRef.current?.contains(currentFocus)
          ? currentFocus
          : previousFocus;
    return () => {
      if (!opener || opener === document.body) {
        // Nothing to go back to: the screen's start, if focus is left nowhere.
        window.requestAnimationFrame(() => {
          if (focusIsLost()) focusScreenStart();
        });
        return;
      }
      let frames = 0;
      const attempt = () => {
        // Leave focus alone if something else (another dialog) has taken it.
        if (!focusIsLost()) return;
        if (canTakeFocus(opener)) opener.focus({ preventScroll: true });
        else if (opener.isConnected && frames++ < OPENER_WAIT_FRAMES)
          window.requestAnimationFrame(attempt);
        else focusScreenStart();
      };
      window.requestAnimationFrame(attempt);
    };
  }, [open, containerRef]);
}

/** While `open`, the dialog is on the modal stack; true while it is the one on top. One that
 * is `yielding` keeps its place but lets the next one down (or up) be the top. */
export function useModalStack(open: boolean, yielding = false): boolean {
  const [id] = useState(modalStack.createId);
  const top = useSyncExternalStore(modalStack.subscribe, modalStack.top, modalStack.top);
  // Layout effects, so the stack is right before the dialogs' own effects (focus, Escape) run.
  useLayoutEffect(() => {
    if (!open) return;
    modalStack.push(id);
    return () => modalStack.remove(id);
  }, [open, id]);
  useLayoutEffect(() => {
    modalStack.setYielding(id, yielding);
  }, [open, id, yielding]);
  return open && top === id;
}

/** Keeps the page behind still while `locked`, however many dialogs are stacked. */
export function useScrollLock(locked: boolean): void {
  useEffect(() => (locked ? bodyScrollLock.acquire() : undefined), [locked]);
}

/**
 * What every dialog does: keeps Tab inside it while it is the top layer, gives focus back to its
 * opener once it closes, and lets the browser's back button close it (`onClose`; a dialog that
 * must be answered leaves it out). The top layer is the last dialog opened, unless it passes
 * `active: false` because it knows another one is above it. Returns whether it is on top.
 */
export function useDialog(
  containerRef: RefObject<HTMLElement | null>,
  {
    open = true,
    active = open,
    onClose,
  }: {
    open?: boolean;
    active?: boolean;
    onClose?: () => boolean | void | Promise<boolean | void>;
  },
): boolean {
  const onTop = useModalStack(open, !active);
  useFocusTrap(containerRef, onTop);
  useReturnFocus(containerRef, open);
  useBackButton(open, onClose);
  return onTop;
}
