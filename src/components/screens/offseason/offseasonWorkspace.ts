import { createContext, useContext, useEffect } from 'react';

import type { Player, Teams } from '../../../engine';

/**
 * What the offseason screen is working on until it completes. The season's rosters stay
 * as they were until then, so App's player detail reads from here while the offseason is
 * open: who is whose after this winter's moves, the market players being browsed, and
 * edits made in the detail (コンバート練習, debug edits), which land in the offseason's
 * rosters instead of being overwritten when the offseason completes.
 */
export interface OffseasonWorkspace {
  teams: Teams;
  /** Lists browsed outside the rosters (FA, foreign players), each navigated on its own in
   * the player detail. */
  markets: readonly (readonly Player[])[];
  updatePlayer(player: Player): void;
}

export const PublishOffseasonWorkspaceContext = createContext<
  (workspace: OffseasonWorkspace | null) => void
>(() => undefined);

/** Hands the workspace to App for as long as the offseason screen is mounted. Pass a
 * memoized object: every new one re-renders App. */
export function usePublishOffseasonWorkspace(workspace: OffseasonWorkspace): void {
  const publish = useContext(PublishOffseasonWorkspaceContext);
  useEffect(() => {
    publish(workspace);
  }, [publish, workspace]);
  useEffect(() => () => publish(null), [publish]);
}
