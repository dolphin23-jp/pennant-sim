import { useState } from 'react';

import { FIELD_POSITIONS } from '../../../data';
import { cancelPositionConversion, startPositionConversion } from '../../../engine';
import type { Player } from '../../../engine';
import type { FieldPosition } from '../../../presentation/prose';
import { Button } from '../../ui';

/** Starts or stops practice at a new position (コンバート練習), for the user's own players. */
export function ConversionControls({
  player,
  onUpdatePlayer,
}: {
  player: Player;
  onUpdatePlayer(player: Player): void;
}) {
  const [target, setTarget] = useState<FieldPosition | ''>('');
  const active = player.conversionTarget;
  const candidates = FIELD_POSITIONS.filter((pos) => {
    if (pos === player.pos) return false;
    const apt = player.positions?.find((entry) => entry.pos === pos)?.apt ?? 0;
    return apt < 45;
  });

  if (active) {
    const apt = player.positions?.find((entry) => entry.pos === active.pos)?.apt ?? 0;
    return (
      <div className="conversion-controls">
        <span className="conversion-controls__status">
          {active.pos}への守備適性訓練中（{active.startedAge}歳開始・現在適性{apt}%）
        </span>
        <Button
          onClick={() => onUpdatePlayer(cancelPositionConversion(player))}
          color="var(--color-surface-muted)"
          ariaLabel="守備位置コンバート練習を中止"
        >
          練習を中止
        </Button>
      </div>
    );
  }

  return (
    <div className="conversion-controls">
      {candidates.length ? (
        <>
          <select
            aria-label="コンバート練習の対象ポジション"
            className="ui-select"
            value={target}
            onChange={(event) => setTarget(event.target.value as FieldPosition | '')}
          >
            <option value="">コンバート先のポジションを選択</option>
            {candidates.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>
          <Button
            onClick={() => target && onUpdatePlayer(startPositionConversion(player, target))}
            disabled={!target}
            color="var(--color-surface-muted)"
            ariaLabel="選択したポジションのコンバート練習を開始"
          >
            コンバート練習を開始
          </Button>
        </>
      ) : (
        <span className="conversion-controls__none">
          適性の低い（45%未満の）別ポジションがありません。
        </span>
      )}
    </div>
  );
}
