import { useMemo } from 'react';

import type { Player } from '../../../engine';
import { EmptyState } from '../../ui';

interface GrowthPoint {
  age: number;
  value: number;
}

/** The ability OVR at each age, from the yearly growth log. */
export function GrowthChart({ player, overall }: { player: Player; overall: number }) {
  const points = useMemo<GrowthPoint[]>(() => {
    // Only the yearly growth entries carry an overall; awakening entries list rating changes
    // and would put a raw rating on an overall chart (and shift every age by one).
    const yearly = (player.growthLog ?? [])
      .filter((entry) => typeof entry.ovrAfter === 'number')
      .slice(-8);
    return yearly.map((entry, index) => ({
      // A yearly entry's year is the age of the season it closed; the overall is the next one's.
      age:
        entry.year > 0 && entry.year < 60
          ? entry.year + 1
          : player.age - (yearly.length - 1 - index),
      value: Math.round(entry.ovrAfter as number),
    }));
  }, [player]);

  const displayed = points.length === 1 ? [...points, { age: player.age, value: overall }] : points;
  if (!displayed.length) return <EmptyState>能力推移の履歴はまだありません。</EmptyState>;

  const width = 420;
  const height = 150;
  const padding = 24;
  const values = displayed.map((point) => point.value);
  const minimum = Math.min(...values) - 4;
  const maximum = Math.max(...values) + 4;
  const range = Math.max(1, maximum - minimum);
  const coordinates = displayed.map((point, index) => ({
    ...point,
    x:
      displayed.length === 1
        ? width / 2
        : padding + (index / (displayed.length - 1)) * (width - padding * 2),
    y: height - padding - ((point.value - minimum) / range) * (height - padding * 2),
  }));

  return (
    <svg
      className="growth-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`年齢ごとの能力OVRの推移。${displayed
        .map((point) => `${point.age}歳 ${point.value}`)
        .join('、')}`}
    >
      <line
        className="growth-chart__grid"
        x1={padding}
        y1={height - padding}
        x2={width - padding}
        y2={height - padding}
      />
      <polyline
        className="growth-chart__line"
        points={coordinates.map((point) => `${point.x},${point.y}`).join(' ')}
      />
      {coordinates.map((point) => (
        <g key={`${point.age}-${point.x}`}>
          <circle className="growth-chart__point" cx={point.x} cy={point.y} r={5} />
          <text className="growth-chart__label" x={point.x} y={height - 7}>
            {point.age}歳
          </text>
          <text className="growth-chart__label" x={point.x} y={point.y - 10}>
            {point.value}
          </text>
        </g>
      ))}
    </svg>
  );
}
