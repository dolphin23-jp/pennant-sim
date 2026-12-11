import type { CSSProperties } from 'react';

/** Which picture stands behind the moment (spectacle.css, showpiece.css): a feat is the
 * battery running to each other, a record or a career milestone the commemorative ball. */
export type CelebrationScene =
  'pennant' | 'firstStage' | 'finalStage' | 'japan' | 'farewell' | 'feat' | 'milestone';

/** Where each firework opens, as [x%, y%, delay ms, size px, colour]. */
const FIREWORKS: ReadonlyArray<readonly [number, number, number, number, 'gold' | 'red' | 'blue']> =
  [
    [18, 22, 150, 240, 'gold'],
    [80, 18, 650, 280, 'red'],
    [50, 8, 1150, 320, 'gold'],
    [30, 38, 1700, 200, 'blue'],
    [72, 40, 2250, 230, 'gold'],
    [12, 52, 2800, 190, 'red'],
    [88, 56, 3300, 210, 'blue'],
  ];

/**
 * The full-screen backdrop of a celebration: the generated picture of the moment, pushed in
 * slowly, with rotating light and fireworks over it when the moment is a win. Everything is
 * aria-hidden and lets clicks through to the overlay, which closes on a click. `still`
 * (演出を控えめに) keeps the picture and leaves out the motion and the fireworks.
 */
export function CelebrationStage({
  scene,
  festive = true,
  still = false,
}: {
  scene: CelebrationScene;
  festive?: boolean;
  still?: boolean;
}) {
  return (
    <div className={`celebration-stage celebration-stage--${scene}`} aria-hidden="true">
      <div className="celebration-stage__scene" />
      {festive && <div className="celebration-stage__rays" />}
      {festive && !still && (
        <div className="celebration-stage__fireworks">
          {FIREWORKS.map(([x, y, delay, size, tone], index) => (
            <i
              key={index}
              className={`celebration-stage__firework celebration-stage__firework--${tone}`}
              style={
                {
                  '--x': `${x}%`,
                  '--y': `${y}%`,
                  '--delay': `${delay}ms`,
                  '--size': `${size}px`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The prize itself over the card: the gold cup for a series won, the pennant for the league.
 * It rises into place, a glow breathes behind it, and a sheen crosses it inside its own
 * outline (the sprite is also its mask).
 */
export function CelebrationTrophy({ kind }: { kind: 'cup' | 'pennant' }) {
  return (
    <div className={`celebration-trophy celebration-trophy--${kind}`} aria-hidden="true">
      <span className="celebration-trophy__glow" />
      <span className="celebration-trophy__art" />
      <span className="celebration-trophy__shine" />
    </div>
  );
}

/** A vermilion seal pressed onto the card's corner: 優勝, 日本一, 突破. */
export function CelebrationSeal({ children }: { children: string }) {
  return (
    <span className="celebration-seal" aria-hidden="true">
      <span className="celebration-seal__text">{children}</span>
    </span>
  );
}
