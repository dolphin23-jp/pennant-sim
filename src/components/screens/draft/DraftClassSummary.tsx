import { TINFO } from '../../../data';
import { displayPotentialOVR, type DraftPick, type Player, type TeamKey } from '../../../engine';
import { signedProspect } from '../../../state/draftBoard';
import { roleLabel, uiPlayerOverall } from '../../../state/offseasonView';
import { Button, Card, SectionTitle } from '../../ui';

/** ドラフト結果: the user's class, before the winter closes and the new season opens. */
export function DraftClassSummary({
  picks,
  playerTeam,
  accent,
  onSelectPlayer,
  onConfirm,
}: {
  picks: readonly DraftPick[];
  playerTeam: TeamKey;
  accent: string;
  onSelectPlayer(player: Player): void;
  onConfirm(): void;
}) {
  const own = picks
    .filter((pick) => pick.teamKey === playerTeam)
    .sort((first, second) => first.round - second.round);
  return (
    <Card ariaLabel="ドラフト結果" className="draft-summary">
      <SectionTitle>ドラフト結果</SectionTitle>
      <p className="draft-summary__lead">
        {TINFO[playerTeam].n}の指名選手は{own.length}人です。名前を押すと能力を確認できます。
      </p>
      <table className="draft-summary__table">
        <caption className="visually-hidden">自球団の指名選手</caption>
        <thead>
          <tr>
            <th scope="col">順位</th>
            <th scope="col">選手</th>
            <th scope="col">ポジション</th>
            <th scope="col">年齢</th>
            <th scope="col" className="draft-summary__origin">
              経歴
            </th>
            <th scope="col" className="draft-summary__num">
              総合
            </th>
            <th scope="col" className="draft-summary__num">
              潜在
            </th>
          </tr>
        </thead>
        <tbody>
          {own.map((pick) => (
            <tr key={pick.id}>
              <td className="draft-summary__round">{pick.round}位</td>
              <td className="draft-summary__player">
                <button
                  type="button"
                  className="roster-player-button"
                  onClick={() => onSelectPlayer(signedProspect(pick))}
                  aria-label={`${pick.round}位 ${pick.name}の詳細を表示`}
                >
                  {pick.name}
                </button>
              </td>
              <td className="draft-summary__role">{roleLabel(pick)}</td>
              <td className="draft-summary__age">{pick.age}歳</td>
              <td className="draft-summary__origin">{pick.draftOrigin ?? '—'}</td>
              <td className="draft-summary__num">{uiPlayerOverall(pick)}</td>
              <td className="draft-summary__num">{displayPotentialOVR(pick) ?? '―'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="draft-summary__actions">
        <Button onClick={onConfirm} color={accent}>
          オフシーズンを終えて開幕へ
        </Button>
      </div>
    </Card>
  );
}
