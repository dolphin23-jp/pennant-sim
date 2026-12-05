import { BS, CATCH_SP, CS2, PS, SPECIAL_INDEX } from '../../../data';
import {
  aptitudeRank,
  bestLineup,
  displayOVR,
  formatManYen,
  hasPositionAptitude,
  popularityOf,
  salaryOf,
  specialLevel,
  TEMPERAMENT_LABEL,
  temperamentOf,
  topStarters,
  velocityToKmh,
} from '../../../engine';
import type {
  FieldPosition,
  PitchDefinition,
  Player,
  PlayerParams,
  SpecialAbility,
  Teams,
} from '../../../engine';
import { breakLevel } from '../pitchArsenal';
import { DEBUG_POTENTIAL_MAX, DEBUG_RATING_MAX, DEBUG_RATING_MIN } from '../playerEdit';

/* ------------------------------------------------------------------ the abilities */

export type ParamKey = Exclude<keyof PlayerParams, 'pitches'>;
export interface ParamField {
  key: ParamKey;
  label: string;
}

const BATTER_FIELDS: ParamField[] = [
  { key: 'cf', label: '直球対応' },
  { key: 'cb', label: '変化対応' },
  { key: 'pw', label: '長打力' },
  { key: 'dc', label: '選球眼' },
  { key: 'sp', label: '走力' },
  { key: 'df', label: '守備力' },
  { key: 'arm', label: '肩力' },
  { key: 'bnt', label: 'バント' },
  { key: 'stam', label: 'スタミナ' },
];
const CATCHER_FIELD: ParamField = { key: 'ld', label: 'リード' };
const PITCHER_FIELDS: ParamField[] = [
  { key: 'vel', label: '球速' },
  { key: 'ctrl', label: '制球' },
  { key: 'stam', label: 'スタミナ' },
  { key: 'nobi', label: 'ノビ' },
  { key: 'fld', label: '守備' },
];

/** The abilities the editor shows for this player. リード goes with catcher aptitude, born or
 * converted (a batter partway through catcher conversion has it without being a catcher). */
export function paramFieldsFor(player: Player): ParamField[] {
  if (player.isP) return PITCHER_FIELDS;
  return hasPositionAptitude(player, '捕手') ? [...BATTER_FIELDS, CATCHER_FIELD] : BATTER_FIELDS;
}

/** Which special-ability pool applies to this player, as the engine reads them (pitcher
 * specials + 鉄人 for pitchers; batter specials + 勝負強さ/対エース○ for hitters; catcher-only
 * specials for anyone with catcher aptitude). */
export function specialPoolFor(player: Player): SpecialAbility[] {
  if (player.isP) return [...PS, ...CS2.filter((special) => special.id === 'iron')];
  const pool = [...BS, ...CS2.filter((special) => special.id !== 'iron')];
  if (hasPositionAptitude(player, '捕手')) pool.push(...CATCH_SP);
  return pool;
}

const clampRating = (value: number) =>
  Math.min(DEBUG_RATING_MAX, Math.max(DEBUG_RATING_MIN, Math.round(value)));
const clampPotential = (value: number, current: number) =>
  Math.min(DEBUG_POTENTIAL_MAX, Math.max(current, Math.round(value)));

/** A current value: the potential follows it up when it would pass it. */
export function withParam(player: Player, key: ParamKey, value: number): Player {
  const next = clampRating(value);
  const potential = Number(player.pot[key] ?? player.p[key] ?? next);
  return {
    ...player,
    p: { ...player.p, [key]: next },
    pot: { ...player.pot, [key]: Math.max(potential, next) },
  };
}

/** A potential: never below the current value. */
export function withPotential(player: Player, key: ParamKey, value: number): Player {
  const current = Number(player.p[key] ?? DEBUG_RATING_MIN);
  return { ...player, pot: { ...player.pot, [key]: clampPotential(value, current) } };
}

export function withPitch(player: Player, index: number, patch: Partial<PitchDefinition>): Player {
  return {
    ...player,
    p: {
      ...player.p,
      pitches: (player.p.pitches ?? []).map((pitch, at) =>
        at === index ? { ...pitch, ...patch } : pitch,
      ),
    },
  };
}

/** Every ability up or down by `delta` (pitches' 球威 and 制球 too), potentials kept at least
 * level with the new values. */
export function shiftAbilities(player: Player, delta: number): Player {
  let next = player;
  for (const { key } of paramFieldsFor(player)) {
    const current = Number(player.p[key] ?? 50);
    next = withParam(next, key, current + delta);
  }
  if (player.isP) {
    next = {
      ...next,
      p: {
        ...next.p,
        pitches: (player.p.pitches ?? []).map((pitch) => ({
          ...pitch,
          shr: clampRating(pitch.shr + delta),
          ctl: clampRating(pitch.ctl + delta),
        })),
      },
    };
  }
  return next;
}

/** 潜在を現在値に合わせる: no room left to grow. */
export function potentialToCurrent(player: Player): Player {
  const pot = { ...player.pot };
  for (const { key } of paramFieldsFor(player)) pot[key] = Number(player.p[key] ?? 50);
  return { ...player, pot };
}

/** 現在値を潜在まで上げる: grown all the way. */
export function currentToPotential(player: Player): Player {
  let next = player;
  for (const { key } of paramFieldsFor(player)) {
    const current = Number(player.p[key] ?? 50);
    const potential = Number(player.pot[key] ?? current);
    if (potential > current) next = withParam(next, key, potential);
  }
  return next;
}

/* ------------------------------------------------------------------ the level presets */

export type LevelPreset = 'bench' | 'regular' | 'title' | 'elite';
export const LEVEL_PRESETS: Array<{ id: LevelPreset; label: string }> = [
  { id: 'bench', label: '控え' },
  { id: 'regular', label: '一軍レギュラー' },
  { id: 'title', label: 'タイトル級' },
  { id: 'elite', label: '超一流' },
];

/** The 総合力 the presets aim at: the player's OVR at their own position (or role). */
export const overallOf = (player: Player): number =>
  player.isP ? displayOVR(player) : displayOVR(player, player.pos as FieldPosition | undefined);

const percentile = (values: number[], share: number): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? null;
};

/**
 * What each level means in this league, read from it rather than fixed (the OVR scale moves
 * as a league ages): 控え is the middle bench player (the middle reliever for a pitcher), 一軍
 * レギュラー the middle regular (starter), タイトル級 the top tenth of them and 超一流 the top 3%.
 */
export type PresetKind = 'batter' | 'starter' | 'relief';
export const presetKindOf = (player: Player): PresetKind =>
  player.isP ? (player.role === '先発' ? 'starter' : 'relief') : 'batter';

export function levelTargets(teams: Teams | null, kind: PresetKind): Record<LevelPreset, number> {
  const regulars: number[] = [];
  const bench: number[] = [];
  const starters: number[] = [];
  const relievers: number[] = [];
  for (const team of Object.values(teams ?? {})) {
    const lineup = bestLineup(team).slice(0, 9);
    const inLineup = new Set(lineup.map((entry) => entry.id));
    for (const entry of lineup) regulars.push(displayOVR(entry, entry._assignedPos ?? entry.pos));
    for (const entry of team.fielders)
      if (!inLineup.has(entry.id)) bench.push(displayOVR(entry, entry.pos));
    const rotation = topStarters(team).slice(0, 6);
    for (const entry of rotation) starters.push(displayOVR(entry));
    for (const entry of team.pitchers) if (entry.role !== '先発') relievers.push(displayOVR(entry));
  }
  const top = kind === 'starter' ? starters : kind === 'relief' ? relievers : regulars;
  const low = kind === 'batter' ? bench : relievers;
  // A league without enough players (an edited save): the scale of a new world.
  return {
    bench: percentile(low, 0.5) ?? 31,
    // The middle reliever is not on the 一軍 every day: a regular one is in the top quarter.
    regular: percentile(top, kind === 'relief' ? 0.75 : 0.5) ?? 60,
    title: percentile(top, 0.9) ?? 100,
    elite: percentile(top, 0.97) ?? 115,
  };
}

/** Every ability moved by the same amount, as far as it takes to bring the player's 総合力 closest to
 * `target`. */
export function shiftToward(player: Player, target: number): Player {
  let low: number = -DEBUG_RATING_MAX;
  let high: number = DEBUG_RATING_MAX;
  // The smallest shift that reaches the target (the overall only grows with the shift).
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (overallOf(shiftAbilities(player, middle)) >= target) high = middle;
    else low = middle + 1;
  }
  const reached = shiftAbilities(player, low);
  const short = shiftAbilities(player, low - 1);
  return Math.abs(overallOf(short) - target) < Math.abs(overallOf(reached) - target)
    ? short
    : reached;
}

/* ------------------------------------------------------------------ 変化量 and aptitude steps */

/** The rating a 変化量 level is set to: the current one when it already reads that level,
 * otherwise the middle of the level's band. */
const BREAK_LEVEL_RATING = [0, 18, 31, 44, 56, 68, 82, 96];
export function breakRatingForLevel(level: number, current: number): number {
  if (breakLevel(current) === level) return current;
  return BREAK_LEVEL_RATING[Math.max(1, Math.min(7, level))] ?? current;
}

export const APTITUDE_STEPS = ['なし', 'G', 'F', 'E', 'D', 'C', 'B', 'A', 'S'] as const;
export type AptitudeStep = (typeof APTITUDE_STEPS)[number];
const APTITUDE_STEP_VALUE: Record<Exclude<AptitudeStep, 'なし'>, number> = {
  G: 25,
  F: 40,
  E: 50,
  D: 60,
  C: 70,
  B: 80,
  A: 90,
  S: 100,
};
export function aptitudeStepOf(value: number): AptitudeStep {
  return value <= 0 ? 'なし' : (aptitudeRank(value) as AptitudeStep);
}
/** The aptitude a step is set to: kept when it already reads that rank. */
export function aptitudeForStep(step: AptitudeStep, current: number): number {
  if (step === 'なし') return 0;
  if (current > 0 && aptitudeRank(current) === step) return current;
  return APTITUDE_STEP_VALUE[step];
}

/* ------------------------------------------------------------------ undo / redo */

export interface EditHistory {
  past: Player[];
  present: Player;
  future: Player[];
  /** The last edit's key: edits under the same key in a row (one drag, a run of ±) are one
   * step to undo. */
  lastKey: string | null;
}

const HISTORY_LIMIT = 100;

export const startHistory = (player: Player): EditHistory => ({
  past: [],
  present: player,
  future: [],
  lastKey: null,
});

export function pushEdit(history: EditHistory, next: Player, key?: string): EditHistory {
  if (next === history.present) return history;
  if (key && key === history.lastKey) return { ...history, present: next, future: [] };
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    lastKey: key ?? null,
  };
}

export function undoEdit(history: EditHistory): EditHistory {
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    lastKey: null,
  };
}

export function redoEdit(history: EditHistory): EditHistory {
  const [next, ...rest] = history.future;
  if (!next) return history;
  return { past: [...history.past, history.present], present: next, future: rest, lastKey: null };
}

/* ------------------------------------------------------------------ what changed */

export interface EditChange {
  label: string;
  from: string;
  to: string;
}

const paramText = (key: ParamKey, value: number | undefined) =>
  value == null ? '―' : key === 'vel' ? `${velocityToKmh(value)}km/h` : String(Math.round(value));

/** Every difference between the saved player and the edited one, in the editor's order. */
export function describeEdits(before: Player, after: Player): EditChange[] {
  const changes: EditChange[] = [];
  const add = (label: string, from: string, to: string) => {
    if (from !== to) changes.push({ label, from, to });
  };
  add('名前', before.name, after.name);
  add('年齢', `${before.age}歳`, `${after.age}歳`);
  if (after.isP) add('役割', before.role ?? '―', after.role ?? '―');
  else add('本職の守備位置', String(before.pos ?? '―'), String(after.pos ?? '―'));
  add('投', before.hand?.th ?? '右', after.hand?.th ?? '右');
  add('打', before.hand?.bat ?? '右', after.hand?.bat ?? '右');
  add('成長タイプ', before.mat, after.mat);
  add('潜在クラス', before.potentialClass ?? 'standard', after.potentialClass ?? 'standard');
  add(
    '規格外素材',
    before.generationalTalent ? 'あり' : 'なし',
    after.generationalTalent ? 'あり' : 'なし',
  );
  // 人気 and 年俸 are read from ability until they are first set: they count as changed only
  // when set here, not when an ability edit moves the value they fall back to.
  if (before.popularity !== after.popularity)
    add('人気', String(popularityOf(before)), String(popularityOf(after)));
  if (before.salary !== after.salary)
    add('年俸', formatManYen(salaryOf(before)), formatManYen(salaryOf(after)));
  add('契約年数', `${before.contractYears ?? 0}年`, `${after.contractYears ?? 0}年`);
  add('FA年数（在籍）', `${before.serviceYears ?? 0}年`, `${after.serviceYears ?? 0}年`);
  add('故障日数', `${before.injuryDays ?? 0}日`, `${after.injuryDays ?? 0}日`);
  add('疲労', String(Math.round(before.fatigue ?? 0)), String(Math.round(after.fatigue ?? 0)));
  add('気質', TEMPERAMENT_LABEL[temperamentOf(before)], TEMPERAMENT_LABEL[temperamentOf(after)]);
  add(
    '登録',
    before.activeRoster === false ? '二軍' : '一軍',
    after.activeRoster === false ? '二軍' : '一軍',
  );

  for (const { key, label } of paramFieldsFor(after)) {
    add(label, paramText(key, before.p[key]), paramText(key, after.p[key]));
    add(
      `${label}（潜在）`,
      paramText(key, before.pot[key] ?? before.p[key]),
      paramText(key, after.pot[key] ?? after.p[key]),
    );
  }

  const beforePitches = new Map((before.p.pitches ?? []).map((pitch) => [pitch.type, pitch]));
  const afterPitches = new Map((after.p.pitches ?? []).map((pitch) => [pitch.type, pitch]));
  for (const [type, pitch] of afterPitches) {
    const was = beforePitches.get(type);
    if (!was) {
      changes.push({ label: `球種 ${type}`, from: 'なし', to: '追加' });
      continue;
    }
    add(`${type} 球威`, String(was.shr), String(pitch.shr));
    if (type !== '直球')
      add(`${type} 変化量`, String(breakLevel(was.brk)), String(breakLevel(pitch.brk)));
    add(`${type} 制球`, String(was.ctl), String(pitch.ctl));
  }
  for (const type of beforePitches.keys())
    if (!afterPitches.has(type)) changes.push({ label: `球種 ${type}`, from: 'あり', to: '削除' });

  if (!after.isP) {
    const aptitudeText = (player: Player, pos: string) => {
      const value = player.positions?.find((entry) => entry.pos === pos)?.apt ?? 0;
      return value > 0 ? `${aptitudeRank(value)}（${value}）` : 'なし';
    };
    const positions = new Set([
      ...(before.positions ?? []).map((entry) => entry.pos),
      ...(after.positions ?? []).map((entry) => entry.pos),
    ]);
    for (const pos of positions)
      add(`守備適性 ${pos}`, aptitudeText(before, pos), aptitudeText(after, pos));
  }

  const specialIds = new Set([
    ...Object.keys(before.specialLevels ?? {}),
    ...Object.keys(after.specialLevels ?? {}),
    ...(before.specials ?? []).map((special) => special.id),
    ...(after.specials ?? []).map((special) => special.id),
  ]);
  for (const id of specialIds) {
    const levelText = (player: Player) => {
      const level = specialLevel(player, id);
      return level > 0 ? `Lv${level}` : 'なし';
    };
    add(SPECIAL_INDEX[id]?.n ?? id, levelText(before), levelText(after));
  }
  return changes;
}

/** One line per change, for the confirmation before saving. */
export const changeLines = (changes: readonly EditChange[]): string[] =>
  changes.map((change) => `${change.label}：${change.from} → ${change.to}`);
