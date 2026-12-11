import type { CSSProperties } from 'react';

import carBody from '../../assets/relief-car-body.webp';
import carWheelFront from '../../assets/relief-car-wheel-front.webp';
import carWheelRear from '../../assets/relief-car-wheel-rear.webp';
import runnerHelmet from '../../assets/runner-helmet.webp';
import { CYCLE_HITS, CYCLE_LABEL, type CycleProgress, type ParkLight } from './liveStage';
import type { LivePoint } from './liveTimeline';

/*
 * Wave 6 pieces of the live stage (live-stage.css); the viewer decides when each is shown and
 * leaves the moving ones out when effects are reduced.
 */

const CYCLE_SHORT: Readonly<Record<(typeof CYCLE_HITS)[number], string>> = {
  '1B': '単',
  '2B': '二',
  '3B': '三',
  HR: '本',
};

/**
 * サイクル安打: four diamonds for 単打・二塁打・三塁打・本塁打, lit for the kinds the batter
 * already has today; with one to go the missing one pulses, and all four light gold once
 * done. Shown from two kinds (one is no news).
 */
export function CycleWatch({ name, progress }: { name: string; progress: CycleProgress }) {
  if (!progress.stage) return null;
  const caption =
    progress.stage === 'done'
      ? 'サイクル安打達成！'
      : progress.stage === 'reach'
        ? `サイクルまで あと${CYCLE_LABEL[progress.missing[0]!]}`
        : `サイクルまで あと${progress.missing.length}種`;
  return (
    <div
      className={`live-cycle live-cycle--${progress.stage}`}
      role="note"
      aria-label={`${name} ${caption}`}
    >
      <span className="live-cycle__diamonds" aria-hidden="true">
        {CYCLE_HITS.map((hit, index) => (
          <span
            key={hit}
            className={[
              'live-cycle__diamond',
              progress.have[index] && 'live-cycle__diamond--on',
              progress.stage === 'reach' && !progress.have[index] && 'live-cycle__diamond--next',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <span>{CYCLE_SHORT[hit]}</span>
          </span>
        ))}
      </span>
      <span className="live-cycle__caption" aria-hidden="true">
        {caption}
      </span>
    </div>
  );
}

/**
 * The bullpen car brings the new pitcher in: it drives in from the left with its wheels
 * turning, stops under the name board, and drives off to the right. A fictional cart (a cap
 * for a bonnet) cut from one generated picture, the wheels separate so they can turn.
 */
export function LiveReliefCar({ name, durationMs }: { name: string; durationMs: number }) {
  return (
    <div
      className="live-relief"
      style={{ '--relief-ms': `${durationMs}ms` } as CSSProperties}
      role="status"
    >
      <div className="live-relief__board">
        <span className="live-relief__eyebrow">PITCHING CHANGE</span>
        <span className="live-relief__label">ピッチャー交代</span>
        <strong className="live-relief__name">{name}</strong>
      </div>
      <div className="live-relief__car" aria-hidden="true">
        <img className="live-relief__body" src={carBody} alt="" draggable={false} />
        <img
          className="live-relief__wheel live-relief__wheel--rear"
          src={carWheelRear}
          alt=""
          draggable={false}
        />
        <img
          className="live-relief__wheel live-relief__wheel--front"
          src={carWheelFront}
          alt=""
          draggable={false}
        />
        <span className="live-relief__dust" />
      </div>
    </div>
  );
}

/** A helmet on each occupied base, over a disc in the batting side's colour; each one pops
 * in as the runner arrives (keyed by base, so a runner who stays does not pop again). */
export function BaseHelmets({
  bases,
  points,
}: {
  bases: readonly boolean[];
  points: readonly LivePoint[];
}) {
  return (
    <g className="live-helmets">
      {points.map((point, index) =>
        bases[index] ? (
          <g key={index} className="live-helmet" transform={`translate(${point.x} ${point.y})`}>
            <ellipse cx="0" cy="1.6" rx="3.1" ry="1.25" className="live-helmet__disc" />
            <image
              href={runnerHelmet}
              x={-3.3}
              y={-4.9}
              width="6.6"
              height="6.6"
              className="live-helmet__icon"
            />
          </g>
        ) : null,
      )}
    </g>
  );
}

/** Gold sparks burst from the plate for each run in; more runs, more sparks. */
export function RunBurst({ at, runs }: { at: LivePoint; runs: number }) {
  const sparks = Math.min(36, 12 + runs * 6);
  return (
    <g className="live-run-burst" transform={`translate(${at.x} ${at.y})`}>
      <circle r="2.4" className="live-run-burst__ring" />
      {Array.from({ length: sparks }, (_, index) => {
        const angle = (index / sparks) * Math.PI * 2 + (index % 3) * 0.21;
        const reach = 6 + ((index * 7) % 6) + runs;
        return (
          <circle
            key={index}
            r={0.45 + (index % 3) * 0.18}
            className="live-run-burst__spark"
            style={
              {
                '--dx': `${(Math.cos(angle) * reach).toFixed(2)}px`,
                '--dy': `${(Math.sin(angle) * reach * 0.8 - 3).toFixed(2)}px`,
                '--delay': `${(index % 5) * 40}ms`,
              } as CSSProperties
            }
          />
        );
      })}
    </g>
  );
}

/** A home run's arc drawn as it flies, glowing, with a ring where it lands. */
export function HomeRunArc({ path, to, ms }: { path: string; to: LivePoint; ms: number }) {
  return (
    <g className="live-hr-arc" style={{ '--arc-ms': `${ms}ms` } as CSSProperties}>
      <path d={path} pathLength={1} className="live-hr-arc__glow" />
      <path d={path} pathLength={1} className="live-hr-arc__line" />
      <circle cx={to.x} cy={to.y} r="2.6" className="live-hr-arc__land" />
    </g>
  );
}

/** The light over an open park (day, dusk or night) and, some summer games, a shower. The
 * three skies are stacked and cross-fade as the innings go by. */
export function ParkSkyLayers({ light, shower }: { light: ParkLight | null; shower: boolean }) {
  return (
    <>
      {light && (
        <div className={`live-sky live-sky--${light}`} aria-hidden="true">
          <i className="live-sky__layer live-sky__layer--day" />
          <i className="live-sky__layer live-sky__layer--dusk" />
          <i className="live-sky__layer live-sky__layer--night" />
        </div>
      )}
      {shower && <div className="live-rain" aria-hidden="true" />}
    </>
  );
}
