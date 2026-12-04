import type { PlayerParams } from './types';

/**
 * The short labels growth, coaching, mentoring and awakening notes use for a rating.
 * cf/cb are contact against fastballs and breaking balls (not against right/left-handers).
 */
export const PARAM_LABELS: Readonly<Partial<Record<keyof PlayerParams, string>>> = {
  vel: '球速',
  ctrl: '制球',
  stam: 'スタミナ',
  nobi: 'ノビ',
  fld: '投手守備',
  cf: 'ミート直',
  cb: 'ミート変',
  pw: 'パワー',
  dc: '選球眼',
  sp: '走力',
  df: '守備力',
  arm: '肩力',
  ld: 'リード',
};

export const paramLabel = (key: keyof PlayerParams): string => PARAM_LABELS[key] ?? String(key);
