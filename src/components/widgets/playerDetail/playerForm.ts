import type { MotionOverride, Player } from '../../../engine';
import {
  lookOf,
  MOTION_CHOICES,
  motionOf,
  styleFor,
  type ArmSlot,
  type BatAngle,
  type HomeRunBat,
  type LegKick,
  type Style,
} from '../../live/broadcast/style';

/*
 * フォーム in the player detail: how the player moves in the broadcast (style.ts), in words,
 * and the kinds the user can pin (`Player.motion`). Each kind left to 自動 is the one drawn
 * from the player's id, ratings and hands.
 */

export const ARM_LABEL: Record<ArmSlot, string> = {
  over: 'オーバースロー',
  three: 'スリークォーター',
  side: 'サイドスロー',
  under: 'アンダースロー',
};

export const LEG_KICK_LABEL: Record<LegKick, string> = {
  high: '足を高く上げる',
  lift: '足を上げる',
  toe: 'つま先で合わせる',
  slide: 'すり足',
};

export const BAT_ANGLE_LABEL: Record<BatAngle, string> = {
  flat: 'バットを寝かせる',
  angled: '斜めに構える',
  tall: 'バットを立てる',
};

export const HOME_RUN_BAT_LABEL: Record<HomeRunBat, string> = {
  drop: 'その場に置く',
  toss: '軽く放る',
  flip: '高く放り投げる',
};

const THROWS_LABEL: Record<'右' | '左', string> = { 右: '右投げ', 左: '左投げ' };
const ONE_HAND_LABEL = { one: '片手で振り抜く', two: '両手で振り切る' } as const;

/** One kind of form: what the player does now, what 自動 would be, and the choices. */
export interface FormRow {
  key: keyof MotionOverride;
  label: string;
  /** The choice the user pinned ('' for 自動). */
  pinned: string;
  /** What the player does now, and with nothing pinned. */
  current: string;
  auto: string;
  options: { value: string; label: string }[];
}

const throwsWord = (style: Style) => (style.throws === 'L' ? '左' : '右');
const oneHandWord = (style: Style) => (style.swing.oneHand ? 'one' : 'two');

/** The player's form, kind by kind: a pitcher's arm slot; a position player's leg kick, bat,
 * finish, bat after a home run and throwing hand (a pitcher's throwing hand is the data's). */
export function formRows(player: Player): FormRow[] {
  const style = styleFor(player.id, lookOf(player));
  const auto = styleFor(player.id, lookOf({ ...player, motion: undefined }));
  const pinned = motionOf(player.motion) ?? {};
  const row = <T extends string>(
    key: keyof MotionOverride,
    label: string,
    labels: Record<T, string>,
    choices: readonly T[],
    now: (style: Style) => T,
    pin: string | undefined,
  ): FormRow => ({
    key,
    label,
    pinned: pin ?? '',
    current: labels[now(style)],
    auto: labels[now(auto)],
    options: choices.map((value) => ({ value, label: labels[value] })),
  });
  if (player.isP)
    return [row('arm', '投げ方', ARM_LABEL, MOTION_CHOICES.arm, (s) => s.kind.arm, pinned.arm)];
  return [
    row(
      'legKick',
      '足の上げ方',
      LEG_KICK_LABEL,
      MOTION_CHOICES.legKick,
      (s) => s.kind.legKick,
      pinned.legKick,
    ),
    row('bat', 'バットの構え', BAT_ANGLE_LABEL, MOTION_CHOICES.bat, (s) => s.kind.bat, pinned.bat),
    row(
      'oneHand',
      'フィニッシュ',
      ONE_HAND_LABEL,
      ['two', 'one'] as const,
      oneHandWord,
      pinned.oneHand === undefined ? undefined : pinned.oneHand ? 'one' : 'two',
    ),
    row(
      'homeRunBat',
      '本塁打のバット',
      HOME_RUN_BAT_LABEL,
      MOTION_CHOICES.homeRunBat,
      (s) => s.celebrate.bat,
      pinned.homeRunBat,
    ),
    row('throws', '送球', THROWS_LABEL, MOTION_CHOICES.throws, throwsWord, pinned.throws),
  ];
}

/** The player with one kind pinned to `value` ('' back to 自動); without `motion` once
 * nothing is pinned. */
export function withMotion(player: Player, key: keyof MotionOverride, value: string): Player {
  const motion: Record<string, unknown> = { ...motionOf(player.motion) };
  if (value === '') delete motion[key];
  else motion[key] = key === 'oneHand' ? value === 'one' : value;
  const kept = motionOf(motion);
  return kept ? { ...player, motion: kept } : withoutMotion(player);
}

/** The player with nothing pinned. */
export function withoutMotion(player: Player): Player {
  const rest = { ...player };
  delete rest.motion;
  return rest;
}

/** The habits before the pitch, in words. */
export function routineText(player: Player): string {
  const { routine } = styleFor(player.id, lookOf(player));
  const habits = player.isP
    ? [
        routine.gesture === 'cap' && '帽子のつばに触れる',
        routine.gesture === 'brow' && '額の汗をぬぐう',
        routine.gesture === 'sleeve' && 'ユニフォームの袖を引く',
        routine.nod && '捕手のサインにうなずく',
      ]
    : [
        routine.tap && 'バットで本塁をたたく',
        routine.swings > 0 && `素振り${routine.swings}回`,
        routine.touch === 'helmet' && 'ヘルメットに手をやる',
        routine.touch === 'gloves' && '手袋を締め直す',
      ];
  const said = habits.filter((habit): habit is string => Boolean(habit));
  return said.length ? said.join('、') : player.isP ? 'すぐに構えに入る' : 'すぐに構える';
}

/** After a home run, in words (a position player's). */
export function celebrationText(player: Player): string {
  const { celebrate } = styleFor(player.id, lookOf(player));
  const bat = {
    drop: 'バットをその場に置いて走り出し',
    toss: 'バットを軽く放って打球を見送り',
    flip: 'バットを高く放り投げて打球を見送り',
  }[celebrate.bat];
  const trot = {
    none: '',
    pump: '、三塁を回ってガッツポーズ',
    point: '、三塁を回って指を突き上げ',
  }[celebrate.trot];
  const home = {
    step: '本塁をしっかり踏む',
    jump: '本塁に跳び乗る',
    point: '本塁で両手を天に突き上げる',
    clap: '本塁で手をたたく',
  }[celebrate.home];
  return `${bat}${trot}、${home}`;
}

/** How the age and the 調子 show in the form now, in words (null when they do not). */
export function formMoodText(player: Player): string | null {
  const notes: string[] = [];
  if (player.age >= 32)
    notes.push(
      player.isP
        ? '年齢とともに足の上げ方が小さくなっています。'
        : '年齢とともに足の上げ方とバットの揺れが小さくなっています。',
    );
  else if (player.age <= 23) notes.push('若さがあり、動きが少し大きめです。');
  const condition = typeof player.form === 'number' ? player.form : 0;
  if (!player.isP) {
    if (condition >= 4) notes.push('好調で、構えたバットがよく揺れています。');
    else if (condition <= -4) notes.push('不調で、構えたバットの揺れが小さくなっています。');
    const now = styleFor(player.id, lookOf(player));
    const calm = styleFor(player.id, lookOf({ ...player, form: 0 }));
    if (now.routine.swings > calm.routine.swings) notes.push('打席の前の素振りが1回増えています。');
  }
  return notes.length ? notes.join('') : null;
}
