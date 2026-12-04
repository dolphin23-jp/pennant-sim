import {
  useEffect,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';

import { useDialog, useScrollLock } from './useDialog';

/**
 * The frame every modal shares: the backdrop, the dialog element, and how it behaves. It keeps
 * the page behind still, takes focus as it opens, keeps Tab inside it and closes on Escape while
 * it is the top modal (a dialog stacked over it has both until it closes), closes on a press of
 * the backdrop and on the browser's back button, and gives focus back to its opener. The look
 * stays with each modal: it brings its own class names, and the shell adds none.
 */
export function ModalShell({
  onClose,
  backdropClassName,
  className,
  labelledBy,
  label,
  describedBy,
  style,
  dialogRef,
  dialogProps,
  closeOnBackdrop = true,
  autoFocus = true,
  refocusOnTop = false,
  focusKey,
  suspended = false,
  backdropContent,
  children,
}: {
  /** Escape, the backdrop and the back button call it; a modal without it must be answered. */
  onClose?: () => void;
  backdropClassName: string;
  className: string;
  /** The id of the dialog's title (or `label` when there is no title to point at). */
  labelledBy?: string;
  label?: string;
  describedBy?: string;
  style?: CSSProperties;
  /** For a modal that needs the dialog element itself (focus, key handling). */
  dialogRef?: RefObject<HTMLDivElement>;
  /** Further handlers for the dialog element (touch gestures...). */
  dialogProps?: Omit<HTMLAttributes<HTMLDivElement>, 'className' | 'style' | 'role'>;
  /** A press on the backdrop closes the modal: as the press starts on it (true), on a click
   * (`'click'`, for the ceremonies), or never (false). */
  closeOnBackdrop?: boolean | 'click';
  /** False when the modal puts focus somewhere of its own (a search box, the first choice). */
  autoFocus?: boolean;
  /** Takes focus back to the dialog each time a modal stacked over it closes. */
  refocusOnTop?: boolean;
  /** Focus goes back to the dialog whenever this changes (paging to another player). */
  focusKey?: string | number;
  /** The caller knows a modal that opened earlier is above this one: it waits below it. */
  suspended?: boolean;
  /** Drawn on the backdrop, behind the dialog (confetti). */
  backdropContent?: ReactNode;
  children: ReactNode;
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const ref = dialogRef ?? ownRef;
  const onTop = useDialog(ref, { active: !suspended, onClose });
  useScrollLock(true);

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  const escapable = onTop && Boolean(onClose);
  useEffect(() => {
    if (!escapable) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [escapable]);

  const focusTurn = autoFocus && (!refocusOnTop || onTop);
  useEffect(() => {
    if (!focusTurn) return;
    window.requestAnimationFrame(() => ref.current?.focus());
  }, [focusTurn, focusKey, ref]);

  const backdropHandlers =
    !onClose || !closeOnBackdrop
      ? {}
      : closeOnBackdrop === 'click'
        ? { onClick: onClose }
        : {
            onMouseDown: (event: MouseEvent<HTMLDivElement>) => {
              if (event.currentTarget === event.target) onClose();
            },
          };

  return (
    <div className={backdropClassName} role="presentation" {...backdropHandlers}>
      {backdropContent}
      <div
        {...dialogProps}
        ref={ref}
        className={className}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={label}
        aria-describedby={describedBy}
        tabIndex={-1}
        style={style}
        // A click inside a ceremony's card must not reach its backdrop.
        onClick={
          closeOnBackdrop === 'click' && onClose
            ? (event) => {
                event.stopPropagation();
                dialogProps?.onClick?.(event);
              }
            : dialogProps?.onClick
        }
      >
        {children}
      </div>
    </div>
  );
}
