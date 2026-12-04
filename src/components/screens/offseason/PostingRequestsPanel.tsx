import { formatManYen, postingFee, salaryOf } from '../../../engine';
import type { Player, Team } from '../../../engine';
import type { PostingRequest } from '../../../state/offseasonProgress';
import { uiPlayerOverall, roleLabel } from '../../../state/offseasonView';
import { useSettings } from '../../../state/settings';
import { useConfirm } from '../../ConfirmDialog';
import { Button } from '../../ui';

/**
 * The club's players who asked to be posted to MLB this winter. Consent sends the player to
 * an MLB club for a transfer fee (譲渡金) that goes into the reserve; refusal keeps the
 * player, who opens the season out of sorts. A request left unanswered is refused.
 */
export function PostingRequestsPanel({
  requests,
  team,
  onPost,
  onRefuse,
  onSelectPlayer,
}: {
  requests: PostingRequest[];
  /** The club as it stands: the players are shown as they are now. */
  team: Team;
  onPost(request: PostingRequest): void;
  onRefuse(request: PostingRequest): void;
  onSelectPlayer(player: Player): void;
}) {
  const confirm = useConfirm();
  const { skipConfirmations } = useSettings();
  if (!requests.length) return null;
  const current = (player: Player) =>
    [...team.pitchers, ...team.fielders].find((entry) => entry.id === player.id) ?? player;
  const post = async (request: PostingRequest) => {
    const player = current(request.player);
    const fee = postingFee(player);
    if (
      !skipConfirmations &&
      !(await confirm({
        title: `${player.name}のポスティングを容認しますか？`,
        message:
          `${player.name}（${roleLabel(player)}・${player.age}歳・OVR ${uiPlayerOverall(player)}）は` +
          `MLB球団へ移籍します。譲渡金${formatManYen(fee)}が内部留保に入り、` +
          `年俸${formatManYen(salaryOf(player))}が年俸総額から外れます。`,
        confirmLabel: '容認する',
        danger: true,
      }))
    )
      return;
    onPost(request);
  };
  const open = requests.filter((request) => !request.decision).length;
  return (
    <section className="winter-panel posting-requests" aria-label="ポスティング移籍の希望">
      <div className="winter-panel__head">
        <h3 className="winter-panel__title">ポスティング移籍の希望（{requests.length}人）</h3>
        <p className="winter-panel__note">
          MLB挑戦を希望しています。容認すれば譲渡金が入り、拒否すれば残留しますが、不満から調子を落として開幕を迎えます。
          {open ? '回答しないまま次へ進むと拒否になります。' : ''}
        </p>
      </div>
      <ul className="winter-panel__list">
        {requests.map((request) => {
          const player = current(request.player);
          return (
            <li key={player.id} className="winter-panel__row">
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
                <span>年俸{formatManYen(salaryOf(player))}</span>
                <span>譲渡金{formatManYen(postingFee(player))}</span>
              </span>
              {request.decision ? (
                <span
                  className={`winter-panel__status winter-panel__status--${request.decision}`}
                  role="status"
                >
                  {request.decision === 'posted' ? 'MLBへ移籍' : '残留（不満あり）'}
                </span>
              ) : (
                <span className="winter-panel__actions">
                  <Button
                    onClick={() => onRefuse(request)}
                    color="var(--color-surface-muted)"
                    ariaLabel={`${player.name}のポスティングを拒否する`}
                  >
                    拒否
                  </Button>
                  <Button
                    onClick={() => void post(request)}
                    color="var(--color-accent)"
                    ariaLabel={`${player.name}のポスティングを容認する`}
                  >
                    容認
                  </Button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
