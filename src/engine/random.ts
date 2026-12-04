type RandomSource = () => number;
let randomSource: RandomSource = Math.random;

/** One mulberry32 step: advances `holder.state` and returns a draw in [0, 1). */
function mulberry32Step(holder: { state: number }): number {
  holder.state = (holder.state + 0x6d2b79f5) >>> 0;
  let value = holder.state;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

/**
 * The game's main stream once a game is seeded: its seed, where it has got to, and how many
 * ids it has handed out. Kept in the save, so a reloaded game draws exactly what it would
 * have drawn without the reload (no rerolling a result by reloading), and a save reproduces
 * a bug report.
 */
export interface RandomState {
  seed: number;
  state: number;
  uidCount: number;
}

let main: { seed: number; state: number } | null = null;
let mainSource: RandomSource | null = null;
let uidCount = 0;

function startMain(seed: number, state: number, count: number): void {
  const holder = { seed: seed >>> 0, state: state >>> 0 };
  main = holder;
  mainSource = () => mulberry32Step(holder);
  randomSource = mainSource;
  uidCount = Math.max(0, Math.floor(count));
}

/** Starts the main stream from `seed` (a new game). */
export function seedMainRandom(seed: number): void {
  startMain(seed, seed, 0);
}

/** Puts the main stream back where a save left it. */
export function restoreMainRandom(saved: RandomState): void {
  startMain(saved.seed, saved.state, saved.uidCount);
}

/** The main stream's state for the save; null while draws come from elsewhere (Math.random,
 * or a test's configureRandom). */
export function mainRandomState(): RandomState | null {
  if (!main || randomSource !== mainSource) return null;
  return { seed: main.seed, state: main.state, uidCount };
}

/** A fresh seed from outside the game's own stream. */
export const freshSeed = (): number => Math.floor(Math.random() * 4294967296) >>> 0;

/** Draws from `source` (tests). Ids are made from the stream alone now; older callers that
 * still pass a clock as a second argument have it ignored. */
export function configureRandom(source: RandomSource, ...ignored: [clock?: () => number]): void {
  void ignored;
  randomSource = source;
  // A configured stream starts its ids afresh too, so the same stream makes the same ids.
  uidCount = 0;
  main = null;
  mainSource = null;
}
export function resetRandom(): void {
  randomSource = Math.random;
  main = null;
  mainSource = null;
  uidCount = 0;
}
export const random = (): number => randomSource();

/** A 32-bit FNV-1a hash, to derive a seed (or a fixed jitter) from text. */
export function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** A seeded random stream (mulberry32), independent of the main one. */
export function seededRandom(seed: number): RandomSource {
  const holder = { state: seed >>> 0 };
  return () => mulberry32Step(holder);
}

/**
 * Run `body` with every draw taken from `source`, then hand the main stream back exactly
 * where it was: something simulated apart from the season (the All-Star game) leaves the
 * season's own draws untouched.
 */
export function withRandomSource<T>(source: RandomSource, body: () => T): T {
  const main = randomSource;
  randomSource = source;
  try {
    return body();
  } finally {
    randomSource = main;
  }
}
export const randomInt = (min: number, max: number): number =>
  Math.floor(random() * (max - min + 1)) + min;
/**
 * A uniformly shuffled copy (Fisher–Yates). `sort(() => rng() - 0.5)` is not uniform: the
 * engine's sort compares unevenly, so items tend to stay near where they started.
 */
export function shuffled<T>(values: readonly T[], rng: RandomSource = random): T[] {
  const items = [...values];
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    [items[index], items[swap]] = [items[swap] as T, items[index] as T];
  }
  return items;
}
export const randomChoice = <T>(values: readonly T[]): T =>
  values[Math.floor(random() * values.length)] as T;
export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));
export function gaussian(mean: number, standardDeviation: number): number {
  let first = 0,
    second = 0;
  while (!first) first = random();
  while (!second) second = random();
  return (
    mean + standardDeviation * Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * second)
  );
}
export function weightedRandom<T>(values: readonly T[], weights: readonly number[]): T {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let threshold = random() * total;
  for (let index = 0; index < values.length; index += 1) {
    threshold -= weights[index] ?? 0;
    if (threshold <= 0) return values[index] as T;
  }
  return values[values.length - 1] as T;
}
/**
 * A new id: a draw from the main stream and a running count (kept with the stream in the
 * save), so the same seed hands out the same ids, and two ids never clash within a game.
 * The clock is no longer part of it: it made seeded runs differ.
 */
export const uid = (): string => {
  uidCount += 1;
  return random().toString(36).slice(2, 9) + uidCount.toString(36);
};
