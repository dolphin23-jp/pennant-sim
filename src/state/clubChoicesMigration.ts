import { normalizedTrainPolicy } from '../engine/training';
import type { Player } from '../engine/types';

const isWholeNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value);

function validExtension(value: unknown): value is NonNullable<Player['extension']> {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Record<string, unknown>;
  return (
    isWholeNumber(raw.years) &&
    raw.years >= 1 &&
    raw.years <= 10 &&
    typeof raw.salary === 'number' &&
    Number.isFinite(raw.salary) &&
    raw.salary > 0 &&
    isWholeNumber(raw.agreedYear)
  );
}

/**
 * The choices the user makes for his own players (練習方針, a pending 契約延長 and the
 * season's refusal lock), checked on load: an unknown or mismatched policy becomes
 * 'balanced' (also the value for saves from before the setting existed) and malformed
 * contract fields are dropped. Valid players come back unchanged.
 */
export function migrateClubChoices(player: Player): Player {
  const trainPolicy = normalizedTrainPolicy(player.trainPolicy, player.isP);
  const extensionOk = player.extension == null || validExtension(player.extension);
  const lockOk = player.extensionRefusedYear == null || isWholeNumber(player.extensionRefusedYear);
  if (trainPolicy === player.trainPolicy && extensionOk && lockOk) return player;
  const next: Player = { ...player, trainPolicy };
  if (!extensionOk) delete next.extension;
  if (!lockOk) delete next.extensionRefusedYear;
  return next;
}
