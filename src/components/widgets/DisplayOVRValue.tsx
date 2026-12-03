import { displayOVR } from '../../engine';
import type { FieldPosition, Player } from '../../engine';

export function DisplayOVRValue({
  player,
  position,
}: {
  player: Player;
  position?: FieldPosition;
  compact?: boolean;
}) {
  const total = displayOVR(player, position);
  return (
    <strong
      aria-label={`OVR ${total}`}
      className={total >= 80 ? 'metric-highlight' : undefined}
      style={{ whiteSpace: 'nowrap' }}
    >
      {total}
    </strong>
  );
}
