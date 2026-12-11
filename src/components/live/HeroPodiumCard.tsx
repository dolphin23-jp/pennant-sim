import { useEffect, type CSSProperties } from 'react';

import { sound } from '../../audio/sound';
import { TINFO } from '../../data';
import type { HeroPodium } from './heroPodium';

/**
 * Where the camera flashes go off: the two photographers' lenses in hero-podium.webp, in
 * the stage's own percentages (the stage shows the picture at 140%, from 14.3% across and
 * 16% down; see live-moments.css).
 */
const FLASHES = [
  { x: 74.1, y: 66.2, delay: 0.55 },
  { x: 83.3, y: 64.8, delay: 0.95 },
  { x: 74.1, y: 66.2, delay: 1.6 },
];

const CONFETTI = 18;

/**
 * F3 お立ち台: the hero of a win, named on the backdrop of the post-game podium while the
 * photographers' flashes go off, with their line in the box score and what they said.
 * Confetti for a walk-off, a 完封 seal for a shutout. Still without effects.
 */
export function HeroPodiumCard({ podium, animate }: { podium: HeroPodium; animate: boolean }) {
  const { hero } = podium;
  const team = TINFO[hero.teamKey];
  useEffect(() => {
    if (!animate) return;
    // The shutters, in step with the flashes.
    const timers = FLASHES.slice(0, 2).map((flash) =>
      window.setTimeout(() => sound.play('shutter'), flash.delay * 1000),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [animate]);
  return (
    <figure
      className={`hero-podium${animate ? ' hero-podium--live' : ''}`}
      style={{ '--hero-team': team.c } as CSSProperties}
      aria-label={`お立ち台：${hero.heroName}`}
    >
      <div className="hero-podium__stage">
        <div className="hero-podium__board" aria-hidden="true">
          <span className="hero-podium__badge">{hero.roleBadge}</span>
          <span
            className="hero-podium__name"
            data-long={hero.heroName.replace(/\s/g, '').length > 5 || undefined}
          >
            {hero.heroName}
          </span>
          <span className="hero-podium__team">
            {team.ab}
            {podium.number !== null && <b> #{podium.number}</b>}
          </span>
        </div>
        {animate &&
          FLASHES.map((flash, index) => (
            <span
              key={index}
              className="hero-podium__flash"
              style={
                {
                  '--x': `${flash.x}%`,
                  '--y': `${flash.y}%`,
                  '--delay': `${flash.delay}s`,
                } as CSSProperties
              }
              aria-hidden="true"
            />
          ))}
        {animate && podium.walkoff && (
          <span className="hero-podium__confetti" aria-hidden="true">
            {Array.from({ length: CONFETTI }, (_, index) => (
              <i
                key={index}
                style={
                  {
                    '--x': `${(index * 37 + 11) % 100}%`,
                    '--delay': `${((index * 7) % 10) / 10}s`,
                    '--spin': `${(index % 2 ? 1 : -1) * (160 + ((index * 53) % 200))}deg`,
                  } as CSSProperties
                }
              />
            ))}
          </span>
        )}
        {(podium.walkoff || podium.shutout) && (
          <span className="hero-podium__seal">{podium.walkoff ? 'サヨナラ' : '完封'}</span>
        )}
        <span className="hero-podium__kicker">ヒーローインタビュー</span>
      </div>
      <figcaption className="hero-podium__caption">
        <p className="hero-podium__line">
          <strong>{hero.heroName}</strong>
          <span>{hero.statSummary}</span>
        </p>
        <blockquote className="hero-podium__quote">{hero.quote}</blockquote>
      </figcaption>
    </figure>
  );
}
