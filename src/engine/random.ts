type RandomSource = () => number;
type NowSource = () => number;
let randomSource: RandomSource = Math.random;
let nowSource: NowSource = Date.now;
export function configureRandom(source: RandomSource, currentTime: NowSource = Date.now): void {
  randomSource = source;
  nowSource = currentTime;
}
export function resetRandom(): void {
  randomSource = Math.random;
  nowSource = Date.now;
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
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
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
export const uid = (): string =>
  random().toString(36).slice(2, 9) + nowSource().toString(36).slice(-4);
