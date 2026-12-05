import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';

import { ratingToGrade } from '../../../engine';

/** How long a press is held before it starts repeating, and how fast it gets. */
const HOLD_DELAY_MS = 380;
const FASTEST_REPEAT_MS = 45;

/**
 * A button that steps once on a tap and keeps stepping, faster and faster, while held. A
 * touch that turns into a scroll (pointercancel) steps nothing: the step is taken when the
 * press ends or once it has been held, never as the finger lands. Enter and Space step once.
 */
function usePressRepeat(onStep: () => void, disabled = false) {
  const stepRef = useRef(onStep);
  useEffect(() => {
    stepRef.current = onStep;
  });
  const timer = useRef<number | null>(null);
  const repeating = useRef(false);
  const pressed = useRef(false);
  const clear = () => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const cancel = () => {
    clear();
    pressed.current = false;
    repeating.current = false;
  };
  return {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
      pressed.current = true;
      repeating.current = false;
      let delay = HOLD_DELAY_MS;
      const tick = () => {
        repeating.current = true;
        stepRef.current();
        delay = Math.max(FASTEST_REPEAT_MS, delay * 0.8);
        timer.current = window.setTimeout(tick, delay);
      };
      clear();
      timer.current = window.setTimeout(tick, HOLD_DELAY_MS);
    },
    onPointerUp: () => {
      // A tap: one step as it ends.
      if (pressed.current && !repeating.current && !disabled) stepRef.current();
      cancel();
    },
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    // Keyboard presses arrive as clicks with no pointer behind them (detail 0).
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0 && !disabled) stepRef.current();
    },
    onContextMenu: (event: MouseEvent<HTMLButtonElement>) => event.preventDefault(),
  };
}

export function StepButton({
  label,
  ariaLabel,
  onStep,
  disabled = false,
}: {
  label: string;
  ariaLabel: string;
  onStep(): void;
  disabled?: boolean;
}) {
  const handlers = usePressRepeat(onStep, disabled);
  return (
    <button
      type="button"
      className="debug-step"
      aria-label={ariaLabel}
      disabled={disabled}
      data-swipe-ignore=""
      {...handlers}
    >
      {label}
    </button>
  );
}

/** A number changed with − and ＋ (held, they run): age, contract years, days out... */
export function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  bigStep,
  format = String,
  original,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** A second pair of buttons for long distances (年俸 by 1,000万). */
  bigStep?: number;
  format?(value: number): string;
  original?: number;
  onChange(next: number): void;
  hint?: string;
}) {
  const changed = original != null && original !== value;
  const set = (next: number) => onChange(Math.min(max, Math.max(min, next)));
  return (
    <div className={`debug-stepper${changed ? ' debug-stepper--changed' : ''}`}>
      <span className="debug-stepper__label">{label}</span>
      <div className="debug-stepper__control">
        {bigStep != null && (
          <StepButton
            label="−−"
            ariaLabel={`${label}を大きく減らす`}
            onStep={() => set(value - bigStep)}
            disabled={value <= min}
          />
        )}
        <StepButton
          label="−"
          ariaLabel={`${label}を減らす`}
          onStep={() => set(value - step)}
          disabled={value <= min}
        />
        <output className="debug-stepper__value" aria-live="polite" aria-label={label}>
          {format(value)}
        </output>
        <StepButton
          label="＋"
          ariaLabel={`${label}を増やす`}
          onStep={() => set(value + step)}
          disabled={value >= max}
        />
        {bigStep != null && (
          <StepButton
            label="＋＋"
            ariaLabel={`${label}を大きく増やす`}
            onStep={() => set(value + bigStep)}
            disabled={value >= max}
          />
        )}
      </div>
      {changed ? (
        <span className="debug-was">元 {format(original)}</span>
      ) : hint ? (
        <span className="debug-stepper__hint">{hint}</span>
      ) : null}
    </div>
  );
}

const pct = (value: number, min: number, max: number) =>
  `${Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100))}%`;

export interface RatingSliderProps {
  /** Unique within the editor: names the edits for undo (one drag is one step back). */
  id: string;
  label: string;
  value: number;
  /** The potential's marker on the same track, when the ability has one. */
  potential?: number;
  original?: number;
  originalPotential?: number;
  /** The values the current value may take (± and keys reach all of them)... */
  min: number;
  max: number;
  potentialMax?: number;
  /** ...and the part of the scale the track shows (a drag stays inside it). */
  trackMin: number;
  trackMax: number;
  /** The next value `delta` steps away (km/h steps for 球速). */
  step?(value: number, delta: number): number;
  format?(value: number): string;
  /** The S-G grade shown beside the value; null for a number that has none (人気, 疲労). */
  grade?: ((value: number) => string) | null;
  onChange(next: number, key: string): void;
  onPotentialChange?(next: number, key: string): void;
  children?: ReactNode;
}

/**
 * One ability on one row: its grade and value, a track to drag (with the potential's marker
 * to drag as well), ±1 and ±5 that run while held, and the keys a slider takes (arrows ±1,
 * PageUp/PageDown ±5, Home/End). The track takes sideways moves only (touch-action: pan-y),
 * so a vertical swipe still scrolls the editor.
 */
export function RatingSlider({
  id,
  label,
  value,
  potential,
  original,
  originalPotential,
  min,
  max,
  potentialMax = max,
  trackMin,
  trackMax,
  step = (current, delta) => current + delta,
  format = (current) => String(Math.round(current)),
  grade = ratingToGrade,
  onChange,
  onPotentialChange,
  children,
}: RatingSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ target: 'value' | 'potential'; key: string } | null>(null);
  const gesture = useRef(0);
  const changed = original != null && original !== value;
  const potentialChanged =
    potential != null && originalPotential != null && originalPotential !== potential;
  const currentGrade = grade ? grade(value) : 'none';

  const clampValue = (next: number) => Math.min(max, Math.max(min, Math.round(next)));
  const clampPotential = (next: number) =>
    Math.min(potentialMax, Math.max(value, Math.round(next)));
  const setValue = (next: number, key: string) => {
    const clamped = clampValue(next);
    if (clamped !== value) onChange(clamped, key);
  };
  const setPotential = (next: number, key: string) => {
    if (potential == null || !onPotentialChange) return;
    const clamped = clampPotential(next);
    if (clamped !== potential) onPotentialChange(clamped, key);
  };
  const stepBy = (delta: number) => {
    const next = step(value, delta);
    // A step always moves (a km/h step that rounds back to the same rating moves by one).
    setValue(next === value ? value + Math.sign(delta) : next, `${id}:step`);
  };

  const valueAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return value;
    const share = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return trackMin + share * (trackMax - trackMin);
  };
  const xOf = (rating: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const share = Math.max(0, Math.min(1, (rating - trackMin) / (trackMax - trackMin)));
    return rect.left + share * rect.width;
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    gesture.current += 1;
    const nearPotential =
      potential != null &&
      onPotentialChange != null &&
      Math.abs(event.clientX - xOf(potential)) < 16 &&
      Math.abs(event.clientX - xOf(potential)) <= Math.abs(event.clientX - xOf(value));
    const target = nearPotential ? 'potential' : 'value';
    drag.current = { target, key: `${id}:${target}:drag:${gesture.current}` };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const next = valueAt(event.clientX);
    if (target === 'value') setValue(next, drag.current.key);
    else setPotential(next, drag.current.key);
  };
  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) return;
    const next = valueAt(event.clientX);
    if (current.target === 'value') setValue(next, current.key);
    else setPotential(next, current.key);
  };
  const endDrag = () => {
    drag.current = null;
  };

  const keyHandler = (target: 'value' | 'potential') => (event: KeyboardEvent<HTMLDivElement>) => {
    const current = target === 'value' ? value : (potential ?? value);
    const keyName = `${id}:${target}:key`;
    const apply = (next: number) =>
      target === 'value' ? setValue(next, keyName) : setPotential(next, keyName);
    const moves: Record<string, () => void> = {
      ArrowRight: () => apply(target === 'value' ? step(current, 1) : current + 1),
      ArrowUp: () => apply(target === 'value' ? step(current, 1) : current + 1),
      ArrowLeft: () => apply(target === 'value' ? step(current, -1) : current - 1),
      ArrowDown: () => apply(target === 'value' ? step(current, -1) : current - 1),
      PageUp: () => apply(target === 'value' ? step(current, 5) : current + 5),
      PageDown: () => apply(target === 'value' ? step(current, -5) : current - 5),
      Home: () => apply(target === 'value' ? min : value),
      End: () => apply(target === 'value' ? max : potentialMax),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    move();
  };

  return (
    <div
      className={`debug-slider${changed || potentialChanged ? ' debug-slider--changed' : ''}`}
      data-grade={currentGrade}
    >
      <div className="debug-slider__head">
        <span className="debug-slider__label">{label}</span>
        {grade && (
          <span className={`debug-grade debug-grade--${currentGrade}`}>{currentGrade}</span>
        )}
        <strong className="debug-slider__value">{format(value)}</strong>
        {changed && <span className="debug-was">元 {format(original)}</span>}
        {potential != null && (
          <span
            className={`debug-slider__potential${potentialChanged ? ' debug-slider__potential--changed' : ''}`}
          >
            潜在 {format(potential)}
            {potentialChanged && (
              <span className="debug-was">（元 {format(originalPotential)}）</span>
            )}
          </span>
        )}
      </div>
      <div className="debug-slider__body">
        <StepButton label="−5" ariaLabel={`${label}を5下げる`} onStep={() => stepBy(-5)} />
        <StepButton label="−1" ariaLabel={`${label}を1下げる`} onStep={() => stepBy(-1)} />
        <div
          ref={trackRef}
          className="debug-slider__track"
          data-swipe-ignore=""
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        >
          <div
            className={`debug-slider__fill debug-grade-fill--${currentGrade}`}
            style={{ width: pct(value, trackMin, trackMax) }}
          />
          {potential != null && (
            <>
              <div
                className="debug-slider__room"
                style={{
                  left: pct(value, trackMin, trackMax),
                  width: `calc(${pct(potential, trackMin, trackMax)} - ${pct(value, trackMin, trackMax)})`,
                }}
              />
              <div
                className="debug-slider__potential-mark"
                role="slider"
                tabIndex={onPotentialChange ? 0 : -1}
                aria-label={`${label}の潜在`}
                aria-valuemin={value}
                aria-valuemax={potentialMax}
                aria-valuenow={potential}
                aria-valuetext={format(potential)}
                style={{ left: pct(potential, trackMin, trackMax) }}
                onKeyDown={keyHandler('potential')}
              />
            </>
          )}
          <div
            className="debug-slider__thumb"
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={value}
            aria-valuetext={grade ? `${format(value)}（${currentGrade}）` : format(value)}
            style={{ left: pct(value, trackMin, trackMax) }}
            onKeyDown={keyHandler('value')}
          />
        </div>
        <StepButton label="+1" ariaLabel={`${label}を1上げる`} onStep={() => stepBy(1)} />
        <StepButton label="+5" ariaLabel={`${label}を5上げる`} onStep={() => stepBy(5)} />
      </div>
      {children}
    </div>
  );
}

/** Choices laid out as chips that wrap (positions, growth types...), one of them pressed. */
export function ChipGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  original,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  onChange(next: T): void;
  original?: T;
}) {
  const changed = original != null && original !== value;
  const originalLabel = options.find((option) => option.value === original)?.label ?? original;
  return (
    <div className={`debug-chips${changed ? ' debug-chips--changed' : ''}`}>
      <span className="debug-chips__label">{label}</span>
      <div className="debug-chips__options" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`debug-chip${option.value === value ? ' debug-chip--selected' : ''}`}
            aria-pressed={option.value === value}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {changed && <span className="debug-was">元 {originalLabel}</span>}
    </div>
  );
}
