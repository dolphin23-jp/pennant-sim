import { useEffect } from 'react';

export interface SigningToastMessage {
  id: string;
  text: string;
  /** A second line, e.g. the player a 人的補償 takes away. */
  detail?: string;
}

const TOAST_MS = 8000;

/** A short confirmation after a signing. The live region stays in the page so the
 * message is announced as it arrives. */
export function SigningToast({
  message,
  onDismiss,
}: {
  message: SigningToastMessage | null;
  onDismiss(): void;
}) {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onDismiss, TOAST_MS);
    return () => window.clearTimeout(timer);
    // A new message restarts the timer; the handler itself may change every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message?.id]);
  return (
    <div className="signing-toast-region" role="status" aria-live="polite">
      {message && (
        <div key={message.id} className="signing-toast">
          <div className="signing-toast__text">
            <strong>{message.text}</strong>
            {message.detail && <span className="signing-toast__detail">{message.detail}</span>}
          </div>
          <button
            type="button"
            className="signing-toast__close"
            onClick={onDismiss}
            aria-label="お知らせを閉じる"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
