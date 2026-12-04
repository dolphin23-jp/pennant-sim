import { createContext, useContext, useEffect } from 'react';

import type { ClubProspectScoutView, Player, Teams } from '../../../engine';

/**
 * What the offseason screen is working on until it completes. The season's rosters stay
 * as they were until then, so App's player detail reads from here while the offseason is
 * open: who is whose after this winter's moves, the market players being browsed, and
 * edits made in the detail (コンバート練習, debug edits), which land in the offseason's
 * rosters instead of being overwritten when the offseason completes.
 */
export interface OffseasonWorkspace {
  teams: Teams;
  /** Lists browsed outside the rosters (FA, foreign players, draft prospects), each
   * navigated on its own in the player detail. */
  markets: readonly (readonly Player[])[];
  /** Players retired or released so far this winter. */
  retired?: readonly Player[];
  /** Players in MLB so far this winter. */
  overseas?: readonly Player[];
  /** Rookies drafted by the user's club in the in-progress draft. */
  ownDraftIds?: ReadonlySet<string>;
  /** The club's scouting report on a player it can only estimate (a draft prospect, a
   * foreign player new to Japan), or null for anyone it can see as they are. */
  scoutingFor?(player: Player): ClubProspectScoutView | null;
  updatePlayer(player: Player): void;
}

export const OffseasonWorkspaceContext = createContext<OffseasonWorkspace | null>(null);

export const PublishOffseasonWorkspaceContext = createContext<
  (workspace: OffseasonWorkspace | null) => void
>(() => undefined);

export function useOffseasonWorkspace(): OffseasonWorkspace | null {
  return useContext(OffseasonWorkspaceContext);
}

/** Hands the workspace to App for as long as the offseason screen is mounted. Pass a
 * memoized object: every new one re-renders App. */
export function usePublishOffseasonWorkspace(workspace: OffseasonWorkspace): void {
  const publish = useContext(PublishOffseasonWorkspaceContext);
  useEffect(() => {
    publish(workspace);
  }, [publish, workspace]);
  useEffect(() => () => publish(null), [publish]);
}
