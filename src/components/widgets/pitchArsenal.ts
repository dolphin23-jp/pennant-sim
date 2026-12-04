import { ratingToGrade, velocityToKmh } from '../../engine';
import type { AbilityGrade, Player } from '../../engine';

/**
 * Where each pitch type breaks, drawn from the catcher's side for a right-handed pitcher:
 * 0° is to the catcher's right (the glove side of a right-hander, where a slider goes) and
 * angles grow downward. A left-hander's chart is the mirror image. Pitches that break the
 * same way are a few degrees apart so their arrows do not cover each other.
 */
const BREAK_ANGLE: Record<string, number> = {
  カットボール: -8,
  スライダー: 12,
  カーブ: 50,
  フォーク: 90,
  チェンジアップ: 118,
  シンカー: 140,
  シュート: 172,
};
/** An unknown pitch type (an edited save, say) drops straight down like a split. */
const FALLBACK_ANGLE = 90;

/** 変化量 is shown on the familiar 1-7 scale. */
export const BREAK_LEVEL_MAX = 7;

export interface PitchArsenalEntry {
  type: string;
  isFastball: boolean;
  /** The engine's sharpness (キレ): the best breaking ball's drives strikeouts. */
  sharpness: number;
  sharpnessGrade: AbilityGrade;
  /** 変化量 from 1 to 7; 0 for the fastball. */
  breakLevel: number;
  command: number;
  commandGrade: AbilityGrade;
  /** The breaking ball the at-bat model uses for strikeouts (highest sharpness). */
  isOutPitch: boolean;
  /** Arrow direction for the chart, in degrees (0 = right, 90 = down), handedness applied. */
  angle: number;
}

export interface PitchArsenal {
  throwsLeft: boolean;
  fastballKmh: number | null;
  entries: PitchArsenalEntry[];
}

/**
 * Rating floors for 変化量 2-7. Tuned on a settled league, where the median breaking ball
 * (about 45) reads 3 and the top tenth (70 and up) reads 5 or more.
 */
const BREAK_LEVEL_FLOORS = [25, 38, 50, 62, 75, 90];

export function breakLevel(brk: number): number {
  return 1 + BREAK_LEVEL_FLOORS.filter((floor) => brk >= floor).length;
}

/** The pitcher's repertoire as the detail screen shows it, fastball first. */
export function describePitchArsenal(player: Player): PitchArsenal {
  const throwsLeft = player.hand.th === '左';
  const pitches = player.p.pitches ?? [];
  const breaking = pitches.filter((pitch) => pitch.type !== '直球');
  const outPitch = [...breaking].sort((a, b) => b.shr - a.shr)[0];
  const entries = pitches.map((pitch): PitchArsenalEntry => {
    const isFastball = pitch.type === '直球';
    const rightHandedAngle = BREAK_ANGLE[pitch.type] ?? FALLBACK_ANGLE;
    // Mirror across the vertical axis for a left-hander.
    const angle = throwsLeft ? 180 - rightHandedAngle : rightHandedAngle;
    // The fastball's sharpness mirrors velocity, which reads better as its own number.
    const sharpness = isFastball ? Number(player.p.nobi ?? pitch.shr) : pitch.shr;
    return {
      type: pitch.type,
      isFastball,
      sharpness,
      sharpnessGrade: ratingToGrade(sharpness),
      breakLevel: isFastball ? 0 : breakLevel(pitch.brk),
      command: pitch.ctl,
      commandGrade: ratingToGrade(pitch.ctl),
      isOutPitch: pitch === outPitch,
      angle,
    };
  });
  entries.sort((a, b) => Number(b.isFastball) - Number(a.isFastball));
  return {
    throwsLeft,
    fastballKmh: player.p.vel != null ? velocityToKmh(player.p.vel) : null,
    entries,
  };
}
