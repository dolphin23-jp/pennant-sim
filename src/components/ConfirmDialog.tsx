import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { Button } from './ui';
import { useDialog } from './widgets/useDialog';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Styles the confirm button as destructive (delete, overwrite, discard). */
  danger?: boolean;
  /** Lines listed under the message (what a change will do, one item per line). */
  details?: readonly string[];
}

/** A third answer between キャンセル and the confirm button (破棄して移動 beside 保存して移動). */
export interface ChoiceOptions extends ConfirmOptions {
  alternativeLabel: string;
}
export type Choice = 'confirm' | 'alternative' | 'cancel';

type Confirm = (options: ConfirmOptions) => Promise<boolean>;
type Choose = (options: ChoiceOptions) => Promise<Choice>;

const ConfirmContext = createContext<{ confirm: Confirm; choose: Choose } | null>(null);

interface Pending extends ConfirmOptions {
  alternativeLabel?: string;
  resolve(value: Choice): void;
}

/**
 * One in-app confirmation dialog for the whole app, in place of window.confirm: it
 * follows the theme, traps focus, and returns focus to where it was when it closes.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const choose = useCallback<Choose>(
    (options) =>
      new Promise<Choice>((resolve) => {
        returnFocus.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setPending({ ...options, resolve });
      }),
    [],
  );
  const confirm = useCallback<Confirm>(
    (options) =>
      new Promise<boolean>((resolve) => {
        returnFocus.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setPending({ ...options, resolve: (choice) => resolve(choice === 'confirm') });
      }),
    [],
  );
  const value = useMemo(() => ({ confirm, choose }), [confirm, choose]);

  const close = useCallback(
    (value: Choice) => {
      pending?.resolve(value);
      setPending(null);
      const target = returnFocus.current;
      window.requestAnimationFrame(() => target?.focus());
    },
    [pending],
  );

  useEffect(() => {
    if (!pending) return;
    // A destructive choice starts on キャンセル, so a stray Enter never deletes anything.
    const buttons = () => actionsRef.current?.querySelectorAll<HTMLButtonElement>('button');
    window.requestAnimationFrame(() => buttons()?.[pending.danger ? 0 : 1]?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close('cancel');
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [pending, close]);

  useDialog(dialogRef, { open: Boolean(pending), onClose: () => close('cancel') });

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {pending && (
        <div
          className="player-modal-backdrop confirm-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target) close('cancel');
          }}
        >
          <div
            className="confirm-dialog"
            ref={dialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            aria-describedby="confirm-dialog-message"
          >
            <h2 id="confirm-dialog-title" className="confirm-dialog__title">
              {pending.title}
            </h2>
            <p id="confirm-dialog-message" className="confirm-dialog__message">
              {pending.message}
            </p>
            {pending.details?.length ? (
              <ul className="confirm-dialog__details">
                {pending.details.map((line, index) => (
                  <li key={`${index}:${line}`}>{line}</li>
                ))}
              </ul>
            ) : null}
            <div className="confirm-dialog__actions" ref={actionsRef}>
              <Button onClick={() => close('cancel')} color="var(--color-surface-muted)">
                {pending.cancelLabel ?? 'キャンセル'}
              </Button>
              {pending.alternativeLabel && (
                <Button onClick={() => close('alternative')} color="var(--color-danger)">
                  {pending.alternativeLabel}
                </Button>
              )}
              <Button
                onClick={() => close('confirm')}
                color={pending.danger ? 'var(--color-danger)' : 'var(--color-accent)'}
              >
                {pending.confirmLabel ?? 'OK'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

/** Asks the user to confirm; resolves true only when they choose the confirm button. */
export function useConfirm(): Confirm {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error('useConfirm must be used inside ConfirmProvider');
  return context.confirm;
}

/** Asks the user to pick one of three answers: confirm, the alternative, or キャンセル. */
export function useChoice(): Choose {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error('useChoice must be used inside ConfirmProvider');
  return context.choose;
}
