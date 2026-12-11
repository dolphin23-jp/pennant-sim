import { formatManYen, type Player } from '../../../engine';
import type {
  ContractDesk as Desk,
  ContractDeskGroup,
  ContractDeskRow,
} from '../../../state/contractDesk';
import { roleLabel, roomText, uiPlayerOverall } from '../../../state/offseasonView';
import { Button, Card, SectionTitle } from '../../ui';
import { ForeignRecallList, type ForeignRecall } from './ForeignRecallList';
import { SalaryRoll } from './SalaryRoll';

const GROUPS: ReadonlyArray<{ id: ContractDeskGroup; label: string; lead: string; open: boolean }> =
  [
    {
      id: 'renewal',
      label: '今オフ契約更改',
      lead: '来季の年俸は、契約更改で見込まれる額です。',
      open: true,
    },
    { id: 'foreign', label: '外国人', lead: '契約の年数は来季からの残りです。', open: true },
    { id: 'contract', label: '複数年契約', lead: '来季も今の契約が続きます。', open: false },
  ];

function change(row: ContractDeskRow): string {
  const diff = row.nextSeason - row.thisSeason;
  if (diff === 0) return '';
  return `（${diff > 0 ? '+' : '−'}${formatManYen(Math.abs(diff))}）`;
}

/**
 * 8b 契約デスク: every contract of the club on one card at the contract step: next season's
 * pay with the 契約更改 counted in, who is up for renewal, FA rights and the foreign
 * contracts, with the step's own choices (引退・戦力外) and the foreign players' (自由契約,
 * or keeping one the staff did not renew) made from the same rows.
 */
export function ContractDesk({
  desk,
  retireIds,
  releaseIds,
  retireCandidateIds,
  releaseCandidateIds,
  foreignFull,
  onToggleRetire,
  onToggleRelease,
  onReleaseForeign,
  onResignForeign,
  recalls = [],
  onRecallForeign,
  onSelectPlayer,
  accent,
}: {
  desk: Desk;
  retireIds: readonly string[];
  releaseIds: readonly string[];
  /** Players the step lets the club retire (35 and over). */
  retireCandidateIds: ReadonlySet<string>;
  /** Players the step lets the club cut (戦力外). */
  releaseCandidateIds: ReadonlySet<string>;
  /** The foreign registrations are full: nobody can be kept after all. */
  foreignFull: boolean;
  onToggleRetire(playerId: string): void;
  onToggleRelease(playerId: string): void;
  onReleaseForeign(player: Player): void;
  onResignForeign(player: Player): void;
  /** 8b: foreign players let go this winter (自由契約) who can still be called back. */
  recalls?: readonly ForeignRecall[];
  onRecallForeign?(player: Player): void;
  onSelectPlayer(player: Player): void;
  accent: string;
}) {
  const room = desk.budget - desk.payroll;
  const roomAfter = desk.budget - desk.payrollAfterCuts;
  const cutting = desk.payrollAfterCuts !== desk.payroll;
  return (
    <Card ariaLabel="契約デスク" className="contract-desk">
      <div className="offseason-scene-banner offseason-scene-banner--negotiation">
        <p className="offseason-scene-banner__eyebrow">CONTRACT DESK</p>
        <SectionTitle>契約デスク</SectionTitle>
        <p className="offseason-step__note">
          来季の契約をまとめています。ここでの年俸総額と余力は、FA・外国人・トレードの段階でも同じ数字を使います。
        </p>
      </div>
      <div className="market-budget contract-desk__summary" aria-label="来季の年俸総額と予算">
        <span>来季の年俸総額 {formatManYen(desk.payroll)}（更改見込みを含む）</span>
        <span>実質予算 {formatManYen(desk.budget)}</span>
        <strong className={room >= 0 ? 'market-budget__room' : 'market-budget__room--over'}>
          {roomText(room)}
        </strong>
        {cutting && (
          <span className="contract-desk__after">
            引退・戦力外の予定を反映すると {formatManYen(desk.payrollAfterCuts)}（
            {roomText(roomAfter)}）
          </span>
        )}
      </div>

      {desk.declared.length > 0 && (
        <p className="contract-desk__declared">
          FA宣言した選手：{desk.declared.map((player) => player.name).join('、')}
          。FAの段階で、宣言残留の交渉ができます。
        </p>
      )}

      {desk.foreignReleases.length > 0 && (
        <section className="contract-desk__releases" aria-label="契約を更新しなかった外国人">
          <h3 className="contract-desk__heading">スタッフが契約を更新しなかった外国人</h3>
          <p className="offseason-step__note">
            このまま退団します。残す場合は、今季の年俸で1年の再契約ができます。
            {foreignFull && ' 外国人登録が上限のため、いまは再契約できません。'}
          </p>
          <ul className="contract-desk__release-list">
            {desk.foreignReleases.map((player) => (
              <li key={player.id}>
                <button
                  type="button"
                  className="roster-player-button"
                  onClick={() => onSelectPlayer(player)}
                  aria-label={`${player.name}の詳細を表示`}
                >
                  {player.name}
                </button>
                <span>
                  {player.age}歳・{roleLabel(player)}・OVR {uiPlayerOverall(player)}・
                  {formatManYen(player.salary ?? 0)}
                </span>
                <Button
                  color={accent}
                  disabled={foreignFull}
                  onClick={() => onResignForeign(player)}
                  ariaLabel={`${player.name}と1年の再契約を結ぶ`}
                >
                  再契約（1年）
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {onRecallForeign && (
        <ForeignRecallList
          recalls={recalls}
          onRecall={onRecallForeign}
          onSelectPlayer={onSelectPlayer}
        />
      )}

      {GROUPS.map((group) => {
        const rows = desk.rows.filter((row) => row.group === group.id);
        if (!rows.length) return null;
        const total = rows.reduce((sum, row) => sum + row.nextSeason, 0);
        return (
          <details key={group.id} className="disclosure contract-desk__group" open={group.open}>
            <summary>
              {group.label}（{rows.length}人・来季 {formatManYen(total)}）
            </summary>
            <p className="offseason-step__note">{group.lead}</p>
            <div className="contract-desk__scroll">
              <table className="contract-desk__table">
                <caption className="visually-hidden">{group.label}</caption>
                <thead>
                  <tr>
                    <th scope="col">選手</th>
                    <th scope="col">役割</th>
                    <th scope="col">年齢</th>
                    <th scope="col">今季</th>
                    <th scope="col">来季</th>
                    <th scope="col">契約・権利</th>
                    <th scope="col">
                      <span className="visually-hidden">操作</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <DeskRow
                      key={row.player.id}
                      row={row}
                      index={index}
                      retiring={retireIds.includes(row.player.id)}
                      cut={releaseIds.includes(row.player.id)}
                      canRetire={retireCandidateIds.has(row.player.id)}
                      canCut={releaseCandidateIds.has(row.player.id)}
                      onToggleRetire={onToggleRetire}
                      onToggleRelease={onToggleRelease}
                      onReleaseForeign={onReleaseForeign}
                      onSelectPlayer={onSelectPlayer}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </Card>
  );
}

function DeskRow({
  row,
  index,
  retiring,
  cut,
  canRetire,
  canCut,
  onToggleRetire,
  onToggleRelease,
  onReleaseForeign,
  onSelectPlayer,
}: {
  row: ContractDeskRow;
  /** The row's place in its group, which staggers the 契約更改 rolls. */
  index: number;
  retiring: boolean;
  cut: boolean;
  canRetire: boolean;
  canCut: boolean;
  onToggleRetire(playerId: string): void;
  onToggleRelease(playerId: string): void;
  onReleaseForeign(player: Player): void;
  onSelectPlayer(player: Player): void;
}) {
  const { player } = row;
  const leaving = retiring || cut;
  return (
    <tr className={leaving ? 'contract-desk__row--leaving' : undefined}>
      <td>
        {player.jerseyNumber !== undefined && (
          <span className="jersey-pill">#{player.jerseyNumber}</span>
        )}
        <button
          type="button"
          className="roster-player-button"
          onClick={() => onSelectPlayer(player)}
          aria-label={`${player.name}の詳細を表示`}
        >
          {player.name}
        </button>
      </td>
      <td>{roleLabel(player)}</td>
      <td>{player.age}歳</td>
      <td>{formatManYen(row.thisSeason)}</td>
      <td>
        {leaving ? (
          <span className="contract-desk__leaving">{retiring ? '引退予定' : '戦力外予定'}</span>
        ) : (
          <>
            {row.group === 'renewal' ? (
              <SalaryRoll value={row.nextSeason} previous={row.thisSeason} row={index} />
            ) : (
              formatManYen(row.nextSeason)
            )}
            <span className="contract-desk__change">{change(row)}</span>
          </>
        )}
      </td>
      <td>
        {row.contract}
        {row.note && <span className="contract-desk__note">{row.note}</span>}
      </td>
      <td className="contract-desk__actions">
        {canRetire && (
          <label className="ui-check">
            <input
              type="checkbox"
              checked={retiring}
              onChange={() => onToggleRetire(player.id)}
              aria-label={`${player.name}を引退させる`}
            />
            引退
          </label>
        )}
        {canCut && (
          <label className="ui-check">
            <input
              type="checkbox"
              checked={cut}
              onChange={() => onToggleRelease(player.id)}
              aria-label={`${player.name}を戦力外にする`}
            />
            戦力外
          </label>
        )}
        {row.group === 'foreign' && (
          <button
            type="button"
            className="contract-desk__release"
            onClick={() => onReleaseForeign(player)}
            aria-label={`${player.name}を自由契約にする`}
          >
            自由契約
          </button>
        )}
      </td>
    </tr>
  );
}
