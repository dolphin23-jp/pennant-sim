import { hashSeed } from '../../engine/random';

/**
 * Pure deterministic prose selection engine (#45).
 *
 * CRITICAL INVARIANT: Never calls `random()` from `../random`. Every choice is derived
 * solely from a 32-bit FNV-1a hash of a stable string key (`gameId`, `playerId`, `date`,
 * `atBatIndex`, etc.) so gameplay simulation, 100-season baselines, and RNG streams remain
 * 100% bit-identical whether prose is rendered once, 1,000 times, or never.
 */
export function proseHash(key: string): number {
  let h = hashSeed(`prose:v1:${key}`);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministically pick one element from a non-empty list using `key`. */
export function pickVariant<T>(key: string, options: readonly T[]): T {
  if (!options.length) {
    throw new Error(`pickVariant called with empty options for key "${key}"`);
  }
  const index = proseHash(key) % options.length;
  return options[index]!;
}

/** Deterministically pick two distinct elements from a list of at least two items. */
export function pickTwoDistinct<T>(key: string, options: readonly T[]): [T, T] {
  if (options.length < 2) {
    const only = options[0]!;
    return [only, only];
  }
  const firstIdx = proseHash(`${key}:a`) % options.length;
  const step = 1 + (proseHash(`${key}:b`) % (options.length - 1));
  const secondIdx = (firstIdx + step) % options.length;
  return [options[firstIdx]!, options[secondIdx]!];
}

/** Render a `{placeholder}` template string with safe string/number values. */
export function fillTemplate(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, token: string) => {
    const val = values[token];
    return val === undefined ? '' : String(val);
  });
}

/** Deterministically select a template and fill `{placeholder}` tokens. */
export function pickTemplate(
  key: string,
  templates: readonly string[],
  values: Readonly<Record<string, string | number>>,
): string {
  return fillTemplate(pickVariant(key, templates), values);
}

/**
 * Combinatorial 2-part deterministic prose builder (`leads.length * tails.length` unique outputs
 * for the exact same situation, distinguished by `key` such as gameId/date/atBatIndex/playedCount).
 */
export function pickCombo2(
  key: string,
  leads: readonly string[],
  tails: readonly string[],
  values: Readonly<Record<string, string | number>> = {},
  separator = '',
): string {
  const lead = fillTemplate(pickVariant(`${key}:c2L`, leads), values);
  const tail = fillTemplate(pickVariant(`${key}:c2T`, tails), values);
  return `${lead}${separator}${tail}`;
}

/**
 * Combinatorial 3-part deterministic prose builder (`leads * mids * tails` unique outputs).
 */
export function pickCombo3(
  key: string,
  leads: readonly string[],
  mids: readonly string[],
  tails: readonly string[],
  values: Readonly<Record<string, string | number>> = {},
  separator = '',
): string {
  const lead = fillTemplate(pickVariant(`${key}:c3L`, leads), values);
  const mid = fillTemplate(pickVariant(`${key}:c3M`, mids), values);
  const tail = fillTemplate(pickVariant(`${key}:c3T`, tails), values);
  return `${lead}${separator}${mid}${separator}${tail}`;
}
