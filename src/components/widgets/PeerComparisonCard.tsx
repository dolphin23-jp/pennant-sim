import { useMemo, useState } from 'react';

import { buildPeerComparison, formatWar, type Player } from '../../engine';
import { describePeerRivalrySummary } from '../../presentation/prose';
import { useGameState } from '../../state/gameState';
import { Card, SectionTitle, SegmentedControl } from '../ui';

export function PeerComparisonCard({
  player,
  onSelectPlayer,
}: {
  player: Player;
  onSelectPlayer(target: Player): void;
}) {
  const game = useGameState();
  const [mode, setMode] = useState<'sameAge' | 'sameDraftYear'>('sameAge');

  const comparison = useMemo(
    () =>
      buildPeerComparison(
        player,
        game.teams,
        game.retiredPlayers,
        game.leagueCareerAccumulated,
        game.season.year,
        mode,
      ),
    [player, game.teams, game.retiredPlayers, game.leagueCareerAccumulated, game.season.year, mode],
  );

  const summaryProse = useMemo(
    () =>
      describePeerRivalrySummary(
        player,
        comparison.entries,
        comparison.targetRank,
        comparison.totalPeers,
        mode,
      ),
    [player, comparison.entries, comparison.targetRank, comparison.totalPeers, mode],
  );

  return (
    <Card className="detail-card detail-card--wide" ariaLabel="同世代・同期ライバル比較">
      <div className="peer-comp__head">
        <SectionTitle>同世代・同期ドラフト ライバル比較</SectionTitle>
        <SegmentedControl<'sameAge' | 'sameDraftYear'>
          ariaLabel="ライバル比較の基準"
          value={mode}
          onChange={setMode}
          options={[
            { id: 'sameAge', label: `同年齢（${player.age}歳世代）` },
            { id: 'sameDraftYear', label: '同期入団世代' },
          ]}
        />
      </div>

      <p className="prose-peer-summary">{summaryProse}</p>

      <div className="table-scroll">
        <table className="peer-comp-table">
          <caption className="visually-hidden">同世代・同期ライバルの通算WARランキング</caption>
          <thead>
            <tr>
              <th scope="col">順</th>
              <th scope="col">選手</th>
              <th scope="col">所属</th>
              <th scope="col">入団区分</th>
              <th scope="col">現OVR</th>
              <th scope="col">通算WAR</th>
              <th scope="col">通算実績</th>
            </tr>
          </thead>
          <tbody>
            {comparison.entries.map((entry, idx) => {
              const displayRank = entry.isTarget && idx >= 6 ? comparison.targetRank : idx + 1;
              return (
                <tr
                  key={entry.player.id}
                  className={entry.isTarget ? 'peer-comp-table__target' : undefined}
                >
                  <td>{displayRank}</td>
                  <td>
                    {entry.isTarget ? (
                      <strong>{entry.player.name}</strong>
                    ) : (
                      <button
                        type="button"
                        className="roster-player-button"
                        onClick={() => onSelectPlayer(entry.player)}
                      >
                        {entry.player.name}
                      </button>
                    )}
                  </td>
                  <td>{entry.teamLabel}</td>
                  <td>{entry.draftBadge}</td>
                  <td>{entry.ovr}</td>
                  <td>
                    <strong>{formatWar(entry.careerWar)}</strong>
                  </td>
                  <td>{entry.careerHeadline}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
