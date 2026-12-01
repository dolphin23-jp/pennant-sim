import { useMemo, useState } from 'react';

import { draftReportYears } from '../../../state/draftReport';
import { useGameState } from '../../../state/gameState';
import type { HistorySource } from '../../../state/history';
import { DraftReportView } from '../../widgets/DraftReportView';
import { useOffseasonWorkspace } from '../offseason/offseasonWorkspace';

/** 過去のドラフトを振り返る: the 記録 tab's ドラフト答え合わせ, folded under the draft
 * table once there is a past draft to grade. Built only when opened. */
export function PastDraftsPanel() {
  const game = useGameState();
  const workspace = useOffseasonWorkspace();
  const [open, setOpen] = useState(false);
  const years = useMemo(() => draftReportYears(game.narrativeEvents), [game.narrativeEvents]);
  const source: HistorySource = useMemo(
    () => ({
      teams: workspace?.teams ?? game.teams,
      retiredPlayers: workspace?.retired
        ? [...workspace.retired, ...game.retiredPlayers]
        : game.retiredPlayers,
      overseasPlayers: workspace?.overseas ? [...workspace.overseas] : game.overseasPlayers,
      leagueCareerAccumulated: game.leagueCareerAccumulated,
      yearlyStats: game.yearlyStats,
      championHistory: game.championHistory,
      awardHistory: game.awardHistory,
      honorHistory: game.honorHistory,
      narrativeEvents: game.narrativeEvents,
    }),
    [
      workspace,
      game.teams,
      game.retiredPlayers,
      game.overseasPlayers,
      game.leagueCareerAccumulated,
      game.yearlyStats,
      game.championHistory,
      game.awardHistory,
      game.honorHistory,
      game.narrativeEvents,
    ],
  );
  if (!years.length) return null;
  return (
    <details
      className="card draft-picked draft-history"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="draft-picked__summary">
        <span className="section-title">過去のドラフトを振り返る（{years[0]}年まで）</span>
      </summary>
      {open && <DraftReportView source={source} />}
    </details>
  );
}
