import type { Player } from '../engine';
import type { FieldPosition } from '../presentation/prose';

/**
 * The three OVRs a screen can show, each with its own label and colour, so a player never
 * reads as 84 here and 98 there without saying why:
 * - overall (「OVR」): at the player's own position (a pitcher: the role), special abilities included.
 *   The same number on every list.
 * - position (「遊撃OVR」): at another position, after the 守備適性 penalty there.
 * - potential (「潜在OVR」): the estimated ceiling.
 */
export type OvrKind = 'overall' | 'position' | 'potential';

const POSITION_PREFIX: Record<FieldPosition, string> = {
  捕手: '捕手',
  一塁手: '一塁',
  二塁手: '二塁',
  三塁手: '三塁',
  遊撃手: '遊撃',
  左翼手: '左翼',
  中堅手: '中堅',
  右翼手: '右翼',
};

export const OVR_DESCRIPTIONS: Record<OvrKind, string> = {
  overall:
    '総合OVR：本職の守備位置（投手は役割）での評価です。基礎能力と特殊能力を合わせた、どの画面でも同じ値です。',
  position:
    '守備位置OVR：その守備位置に就いたときの評価です。本職以外では守備適性に応じて下がります。',
  potential:
    '潜在OVR：すべての能力が潜在の上限に届いたときのOVRです。どの画面でも同じ値で、成長期を過ぎて衰えに入った選手には表示しません。',
};

/** Which OVR a fielder's value at `position` is, and its label: 「OVR」 at their own position
 * (or with no position, or for a pitcher), 「遊撃OVR」 at another. */
export function ovrLabelAt(
  player: Player | null | undefined,
  position?: FieldPosition | null,
): { kind: OvrKind; label: string } {
  if (!player || player.isP || !position || position === player.pos)
    return { kind: 'overall', label: 'OVR' };
  return { kind: 'position', label: `${POSITION_PREFIX[position]}OVR` };
}

/** The class that colours an OVR label or value by its kind (styles.css). */
export const ovrKindClass = (kind: OvrKind): string => `ovr-kind ovr-kind--${kind}`;
