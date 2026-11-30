import type { CSSProperties } from 'react';

/** Props for a stats-table row: the user's own club gets a light tint of its color
 * (styles.css .stats-row--own). */
export function ownTeamRowProps(
  isOwnTeam: boolean,
  teamColor: string,
): { className?: string; style?: CSSProperties } {
  if (!isOwnTeam) return {};
  return {
    className: 'stats-row--own',
    style: { '--row-team-color': teamColor } as CSSProperties,
  };
}
