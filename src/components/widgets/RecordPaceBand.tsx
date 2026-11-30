import { useGameState } from '../../state/gameState';
import { crownCategoriesText, paceText } from '../../state/recordPace';
import { PacePlayer, TeamAbbreviation } from './SeasonPaceWatch';
import { useSeasonPace } from './useSeasonPace';

/**
 * One line on the dashboard while a player the user follows (his club or a 推し選手) is on
 * a single-season record pace or in a crown race. The full list is in 記録 › 記録ウォッチ.
 */
export function RecordPaceBand() {
  const game = useGameState();
  const { pace, crowns } = useSeasonPace();
  const followed = (teamKey: string, playerId: string) =>
    teamKey === game.playerTeam || game.favorites.includes(playerId);
  const items = [
    ...crowns
      .filter((entry) => followed(entry.teamKey, entry.playerId))
      .map((entry) => ({
        key: `crown:${entry.crown}:${entry.playerId}`,
        playerId: entry.playerId,
        playerName: entry.playerName,
        teamKey: entry.teamKey,
        text: `${entry.crown}争い ${crownCategoriesText(entry)}`,
      })),
    ...pace
      .filter((entry) => followed(entry.teamKey, entry.playerId))
      .map((entry) => ({
        key: `pace:${entry.metric}:${entry.playerId}`,
        playerId: entry.playerId,
        playerName: entry.playerName,
        teamKey: entry.teamKey,
        text: `${paceText(entry)} ／ シーズン最多 ${entry.recordText}`,
      })),
  ];
  const lead = items[0];
  if (!lead) return null;
  return (
    <div className="record-pace-band" role="status" aria-label="記録ペース">
      <span className="record-pace-band__label">記録ペース</span>
      <span className="record-pace-band__text">
        <PacePlayer playerId={lead.playerId} name={lead.playerName} />{' '}
        <TeamAbbreviation teamKey={lead.teamKey} /> {lead.text}
      </span>
      {items.length > 1 && (
        <span className="record-pace-band__more">ほか{items.length - 1}件は記録ウォッチへ</span>
      )}
    </div>
  );
}
