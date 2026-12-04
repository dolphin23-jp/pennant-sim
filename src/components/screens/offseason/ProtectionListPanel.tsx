import { FREE_AGENCY_BALANCE } from '../../../data';
import { isForeignPlayer } from '../../../engine';
import type { Player, Team } from '../../../engine';
import { uiPlayerOverall, roleLabel } from '../../../state/offseasonView';
import { Button } from '../../ui';

/**
 * The club's 人的補償 protected list. Signing another club's A/B-rank free agent lets that
 * club take one of the players left off it (or cash, when none is worth a place). Foreign
 * players and the free agent just signed are never on the compensation list.
 */
export function ProtectionListPanel({
  team,
  protectedIds,
  custom,
  onToggle,
  onReset,
  onSelectPlayer,
}: {
  team: Team;
  /** The players protected now (the user's list, or the default one). */
  protectedIds: readonly string[];
  /** Whether the user has edited the list. */
  custom: boolean;
  onToggle(playerId: string): void;
  onReset(): void;
  onSelectPlayer(player: Player): void;
}) {
  const limit = FREE_AGENCY_BALANCE.protectedPlayers;
  const shielded = new Set(protectedIds);
  const domestic = [...team.pitchers, ...team.fielders]
    .filter((player) => !isForeignPlayer(player))
    .sort(
      (first, second) =>
        Number(shielded.has(second.id)) - Number(shielded.has(first.id)) ||
        uiPlayerOverall(second) - uiPlayerOverall(first),
    );
  const count = domestic.filter((player) => shielded.has(player.id)).length;
  const full = count >= limit;
  return (
    <details className="winter-panel protection-list">
      <summary className="winter-panel__summary">
        <span className="winter-panel__title">
          プロテクトリスト（{count}/{limit}人）
        </span>
        <span className="winter-panel__note">
          {custom ? '自分で選んだリスト' : 'おすすめ（OVRと伸びしろの上位）'}
        </span>
      </summary>
      <p className="winter-panel__note">
        他球団のA・Bランク選手を獲得すると、相手球団はリスト外の日本人選手から1人を人的補償として指名します（該当者がいなければ金銭補償）。外国人選手と、獲得したFA選手本人は対象外です。
      </p>
      <div className="winter-panel__toolbar">
        <Button onClick={onReset} color="var(--color-surface-muted)" disabled={!custom}>
          おすすめに戻す
        </Button>
        {full && (
          <span className="winter-panel__note">
            上限に達しています。外してから追加してください。
          </span>
        )}
      </div>
      <ul className="winter-panel__list protection-list__list">
        {domestic.map((player) => {
          const checked = shielded.has(player.id);
          return (
            <li key={player.id} className="protection-list__row">
              <label className="protection-list__check">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && full}
                  onChange={() => onToggle(player.id)}
                  aria-label={`${player.name}をプロテクトする`}
                />
              </label>
              <button
                type="button"
                className="roster-player-button winter-panel__name"
                onClick={() => onSelectPlayer(player)}
                aria-label={`${player.name}の詳細を表示`}
              >
                {player.name}
              </button>
              <span className="winter-panel__meta">
                <span>{roleLabel(player)}</span>
                <span>{player.age}歳</span>
                <span>OVR {uiPlayerOverall(player)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
