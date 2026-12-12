import { useMemo } from 'react';

import type { Player } from '../../../engine';
import { Button, Card, SectionTitle } from '../../ui';
import {
  celebrationText,
  formMoodText,
  formRows,
  routineText,
  withMotion,
  withoutMotion,
} from './playerForm';

/**
 * フォーム: how the player moves in the broadcast (投げ方, 足の上げ方, バットの構え…), the
 * habits before the pitch and after a home run, and how the age and the 調子 show. Each kind
 * can be pinned (`Player.motion`) or left to 自動; it changes the broadcast only, never the
 * results.
 */
export function FormCard({
  player,
  onUpdatePlayer,
  lockedReason,
}: {
  player: Player;
  /** Writes a pinned form back; without it the card only shows the form. */
  onUpdatePlayer?(player: Player): void;
  /** Why a change cannot be made now (games being played), if it cannot. */
  lockedReason?: string | null;
}) {
  const rows = useMemo(() => formRows(player), [player]);
  const routine = useMemo(() => routineText(player), [player]);
  const celebration = useMemo(() => (player.isP ? null : celebrationText(player)), [player]);
  const mood = useMemo(() => formMoodText(player), [player]);
  const editable = Boolean(onUpdatePlayer) && !lockedReason;
  const anyPinned = rows.some((row) => row.pinned !== '');

  return (
    <Card className="detail-card detail-card--wide player-form" ariaLabel="中継でのフォーム">
      <SectionTitle>フォーム</SectionTitle>
      <p className="player-form__caption">
        試合中継での動き方です。選手ごとに決まっていて、毎試合同じです。「自動」は能力や打席の左右から決まったもので、選び直しても成績には影響しません。
      </p>
      <div className="player-form__rows">
        {rows.map((row) =>
          editable ? (
            <label className="player-form__row ui-field" key={row.key}>
              <span className="player-form__label">{row.label}</span>
              <select
                className="ui-select"
                aria-label={`${player.name}の${row.label}`}
                value={row.pinned}
                onChange={(event) =>
                  onUpdatePlayer?.(withMotion(player, row.key, event.target.value))
                }
                data-swipe-ignore
              >
                <option value="">自動（{row.auto}）</option>
                {row.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="player-form__row" key={row.key}>
              <span className="player-form__label">{row.label}</span>
              <strong className="player-form__value">
                {row.current}
                {row.pinned !== '' && <span className="player-form__pinned">指定</span>}
              </strong>
            </div>
          ),
        )}
      </div>
      <dl className="player-form__habits">
        <div>
          <dt>{player.isP ? '投球の前' : '打席に入るとき'}</dt>
          <dd>{routine}</dd>
        </div>
        {celebration && (
          <div>
            <dt>本塁打のあと</dt>
            <dd>{celebration}</dd>
          </div>
        )}
      </dl>
      {mood && <p className="player-form__mood">{mood}</p>}
      {!player.isP && (
        <p className="player-form__note">
          送球の左右は中継での描き方です（捕手として守るときは右投げで描きます）。
        </p>
      )}
      {editable && anyPinned && (
        <div className="player-form__actions">
          <Button
            onClick={() => onUpdatePlayer?.(withoutMotion(player))}
            color="var(--color-surface-muted)"
            ariaLabel={`${player.name}のフォームをすべて自動に戻す`}
          >
            すべて自動に戻す
          </Button>
        </div>
      )}
      {onUpdatePlayer && lockedReason && <p className="player-form__locked">{lockedReason}</p>}
    </Card>
  );
}
