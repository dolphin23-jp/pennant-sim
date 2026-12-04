import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';

import { bodyScrollLock, modalStack } from './modalStack';
import { useFocusTrap } from './useFocusTrap';

// The browser's back button closes the top layer (a dialog, or a screen opened over the home
// tab) instead of leaving the game. Each open layer owns one history entry: opening pushes it,
// the back button pops it and closes the layer, and a layer closed any other way takes its
// entry back with history.back(), whose popstate is then skipped.

interface BackLayer {
  /** Closes the layer; false (or a promise of false) keeps it open, and its entry is restored. */
  close(): boolean | void | Promise<boolean | void>;
}

const layers: BackLayer[] = [];
let skippedPops = 0;
let listening = false;

const pushEntry = () => window.history.pushState({ pennantLayer: layers.length }, '');

function handlePopState() {
  if (skippedPops > 0) {
    skippedPops -= 1;
    return;
  }
  const top = layers.pop();
  if (!top) return;
  void Promise.resolve(top.close()).then((closed) => {
    if (closed !== false) return;
    layers.push(top);
    pushEntry();
  });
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
    if (!listening) {
      window.addEventListener('popstate', handlePopState);
      listening = true;
    }
    const layer: BackLayer = {
      close: () => (closeRef.current ? closeRef.current() : false),
    };
    layers.push(layer);
    pushEntry();
    return () => {
      const index = layers.indexOf(layer);
      // Closed by the back button: its entry is already gone.
      if (index < 0) return;
      layers.splice(index, 1);
      skippedPops += 1;
      window.history.back();
    };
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

/** Gives focus back to whatever opened the dialog once it closes (or unmounts). */
export function useReturnFocus(containerRef: RefObject<HTMLElement | null>, open: boolean): void {
  useLayoutEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const focused = document.activeElement;
    const opener =
      focused instanceof HTMLElement && !containerRef.current?.contains(focused)
        ? focused
        : previousFocus;
    return () => {
      if (!opener || opener === document.body) return;
      window.requestAnimationFrame(() => {
        const now = document.activeElement;
        // Leave focus alone if something else (another dialog) has taken it.
        const lost = !now || now === document.body || !now.isConnected;
        if (lost && opener.isConnected) opener.focus({ preventScroll: true });
      });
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
