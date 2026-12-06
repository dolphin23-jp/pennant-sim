import { useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { useSettings } from '../state/settings';
import { bubbleShift } from './bubbleShift';
import { useConfirm } from './ConfirmDialog';

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const [lighter, darker] = [relativeLuminance(hexA), relativeLuminance(hexB)].sort(
    (a, b) => b - a,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

// Team colors are arbitrary brand hues unrelated to the active theme, so a fixed
// text color can't guarantee legibility (e.g. white-on-amber fails badly). Pick
// whichever of black/white contrasts more against the actual fill.
// The fill and text go out as custom properties, not an inline `color`, so the
// stylesheet still decides the disabled look (an inline color would override it).
function buttonTextColor(background: string): string {
  if (background.startsWith('#')) {
    const onWhite = contrastRatio(background, '#ffffff');
    const onBlack = contrastRatio(background, '#000000');
    return onWhite >= onBlack ? '#fff' : '#000';
  }
  // A pale tint of the accent carries accent-colored text, like a selected tab.
  if (background.includes('-soft')) return 'var(--color-accent)';
  if (background.includes('surface')) return 'var(--color-text)';
  // Strong design tokens run light-on-dark-theme / dark-on-light-theme, so the page's
  // own bg color reliably contrasts against them (unlike a fixed white).
  return 'var(--color-bg)';
}

const buttonStyle = (background: string): CSSProperties =>
  ({
    '--button-color': background,
    '--button-text': buttonTextColor(background),
  }) as CSSProperties;

// Team brand colors span very light to very dark hues, so using one verbatim as
// running text fails contrast against a card for roughly half the league (e.g.
// #FFB300 on a white card is ~1.8:1). Diluting it with the theme's own text
// color keeps the team hue recognizable while guaranteeing legible contrast,
// and stays theme-correct automatically since color-mix resolves the var() at
// paint time.
export function teamTextColor(hex: string): string {
  return `color-mix(in srgb, ${hex} 45%, var(--color-text) 55%)`;
}

export function PageShell({
  children,
  ariaLabel = 'ペナントシミュレーター',
}: {
  children: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <main className="page-shell" aria-label={ariaLabel}>
      <div className="page-shell__inner">{children}</div>
    </main>
  );
}

export function Card({
  children,
  style = {},
  className = '',
  ariaLabel,
}: {
  children: ReactNode;
  style?: CSSProperties;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <section className={`card ${className}`.trim()} style={style} aria-label={ariaLabel}>
      {children}
    </section>
  );
}

export function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 className="section-title" id={id}>
      {children}
    </h2>
  );
}

export function Button({
  children,
  onClick,
  disabled = false,
  color = 'var(--color-accent)',
  ariaLabel,
  className = '',
}: {
  children: ReactNode;
  onClick(): void;
  disabled?: boolean;
  color?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const inferredLabel = typeof children === 'string' ? children : undefined;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel ?? inferredLabel}
      className={`ui-button ${className}`.trim()}
      style={buttonStyle(color)}
    >
      {children}
    </button>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="empty-state">{children}</div>;
}

/**
 * A screen or section heading on a translucent panel. Headings outside a Card sit on the
 * stadium photo at the top of the page, where bare text loses contrast over the lights.
 */
export function PageIntro({
  title,
  lead,
  actions,
  children,
  id,
  className = '',
}: {
  title: ReactNode;
  lead?: ReactNode;
  /** Controls on the panel's right (wrap below the text on phones). */
  actions?: ReactNode;
  /** Extra content under the lead, such as a settings disclosure. */
  children?: ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <div className={`page-intro ${className}`.trim()}>
      <div className="page-intro__text">
        <SectionTitle id={id}>{title}</SectionTitle>
        {lead && <p className="page-intro__lead">{lead}</p>}
      </div>
      {actions && <div className="page-intro__actions">{actions}</div>}
      {children}
    </div>
  );
}

/** Marks a player with a gold special ability, after the name in dense tables. */
export function GoldStar() {
  return (
    <span
      className="gold-star"
      role="img"
      aria-label="ゴールド特殊能力あり"
      title="ゴールド特殊能力あり"
    >
      ★
    </span>
  );
}

/** On/off switch for a setting. The state is also written out (オン/オフ) beside the pill. */
export function Switch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange(next: boolean): void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className="ui-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="ui-switch__track" aria-hidden="true">
        <span className="ui-switch__thumb" />
      </span>
      <span className="ui-switch__text" aria-hidden="true">
        {checked ? 'オン' : 'オフ'}
      </span>
    </button>
  );
}

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  ariaLabel?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange(value: T): void;
  ariaLabel: string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className="segmented-control">
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected}
            aria-label={option.ariaLabel ?? option.label}
            onClick={() => onChange(option.id)}
            className={`segmented-control__option${selected ? ' segmented-control__option--selected' : ''}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function StatChip({
  label,
  value,
  tone,
}: {
  label: ReactNode;
  value: string;
  tone?: string;
}) {
  return (
    <div className="stat-chip">
      <div className="stat-chip__label">{label}</div>
      <div
        className="stat-chip__value"
        style={tone ? ({ '--stat-chip-tone': tone } as CSSProperties) : undefined}
      >
        {value}
      </div>
    </div>
  );
}

export function LampFigure({
  label,
  value,
  elite = false,
  compact = false,
  ariaLabel,
}: {
  label: string;
  value: ReactNode;
  elite?: boolean;
  compact?: boolean;
  ariaLabel: string;
}) {
  const className = ['lamp-figure', elite && 'lamp-figure--elite', compact && 'lamp-figure--sm']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={className} role="img" aria-label={ariaLabel}>
      <span className="lamp-figure__label" aria-hidden="true">
        {label}
      </span>
      <span className="lamp-figure__value" aria-hidden="true">
        {value}
      </span>
    </div>
  );
}

/**
 * A word with a short explanation shown on hover or focus. The word is focusable and
 * described by its bubble (read after the word, not as a second name); Escape hides the
 * bubble until the pointer or focus leaves.
 */
export function TermTooltip({ term, description }: { term: string; description: string }) {
  const bubble = useRef<HTMLSpanElement>(null);
  const bubbleId = useId();
  const [shift, setShift] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  // Measured as it opens (it is laid out while hidden): a term near the edge of a phone's
  // screen slides its bubble back in instead of cutting it off.
  const place = () => {
    const element = bubble.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const centred = { left: rect.left - shift, right: rect.right - shift };
    setShift(bubbleShift(centred, document.documentElement.clientWidth));
  };
  return (
    <span
      className={`term-tooltip${dismissed ? ' term-tooltip--dismissed' : ''}`}
      tabIndex={0}
      aria-describedby={bubbleId}
      onPointerEnter={place}
      onFocus={place}
      onPointerLeave={() => setDismissed(false)}
      onBlur={() => setDismissed(false)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !dismissed) {
          event.stopPropagation();
          setDismissed(true);
        }
      }}
      style={{ '--term-shift': `${shift}px` } as CSSProperties}
    >
      <span className="term-tooltip__term">{term}</span>
      <span ref={bubble} id={bubbleId} className="term-tooltip__bubble" role="tooltip">
        {description}
      </span>
    </span>
  );
}

/** Compact icon-only button that opens the settings sheet - replaces what used to be
 * two separate always-visible fixed pills (theme + debug toggles), which together were
 * too large/prominent on narrow phone screens. */
export function SettingsButton({ onClick }: { onClick(): void }) {
  return (
    <button
      type="button"
      className="settings-button"
      onClick={onClick}
      aria-label="設定を開く"
      title="設定"
    >
      <span aria-hidden="true">⚙</span>
    </button>
  );
}

/**
 * The only way back to team selection / a fresh save once a game is underway - none of
 * the in-game screens otherwise ever navigate back to the welcome screen. Confirms first
 * since proceeding through team select will eventually autosave over the active slot.
 */
export function NewGameButton({ onStartNewGame }: { onStartNewGame(): void }) {
  const { skipConfirmations } = useSettings();
  const confirm = useConfirm();
  return (
    <Button
      onClick={() => {
        void (async () => {
          if (
            skipConfirmations ||
            (await confirm({
              title: '新しいゲームを始めますか？',
              message: '現在のセーブ枠の進行状況は、新しいゲームを進めた時点で上書きされます。',
              confirmLabel: '新しいゲームへ',
              danger: true,
            }))
          )
            onStartNewGame();
        })();
      }}
      color="var(--color-surface-muted)"
      ariaLabel="新しいゲームを始める（チーム選択に戻る）"
    >
      新しいゲーム
    </Button>
  );
}

/**
 * Navigation back to the title screen. It doesn't touch save data, and the title screen
 * offers a way back into this same game, so it only asks first when `atRisk` says some
 * progress is not in the save yet (loading a slot there would lose it).
 */
export function BackToTitleButton({
  onGoToTitle,
  atRisk = null,
}: {
  onGoToTitle(): void;
  /** Why leaving now could lose progress (e.g. a save still being written), or null. */
  atRisk?: string | null;
}) {
  const { skipConfirmations } = useSettings();
  const confirm = useConfirm();
  return (
    <Button
      onClick={() => {
        void (async () => {
          if (
            !atRisk ||
            skipConfirmations ||
            (await confirm({
              title: 'タイトルへ戻りますか？',
              message: atRisk,
              confirmLabel: 'タイトルへ戻る',
              cancelLabel: 'このまま続ける',
              danger: true,
            }))
          )
            onGoToTitle();
        })();
      }}
      color="var(--color-surface-muted)"
      ariaLabel="タイトル画面へ戻る"
    >
      タイトルへ戻る
    </Button>
  );
}
