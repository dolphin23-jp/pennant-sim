import { PLAYER_DEVELOPMENT_BALANCE, SPECIAL_INDEX } from '../data';
import { calcOVR, hasPositionAptitude } from './ratings';
import { clamp, hashSeed, seededRandom } from './random';
import { ensureSpecialLevels, syncSpecialsFromLevels } from './specials';
import type { MentorHistoryEntry, Player, PlayerParams, SpecialAbility, Team } from './types';

export const MAX_MENTORSHIP_PAIRS_PER_OFFSEASON = 2;

const NEGATIVE_SPECIAL_IDS = new Set(['px', 'ldx', 'cx', 'fbx']);

const PARAM_LABELS: Partial<Record<keyof PlayerParams, string>> = {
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

function candidateParams(mentor: Player, apprentice: Player): Array<keyof PlayerParams> {
  if (mentor.isP) return ['ctrl', 'nobi', 'stam', 'fld', 'vel'];
  const base: Array<keyof PlayerParams> = ['cf', 'cb', 'pw', 'dc', 'df', 'arm', 'sp'];
  if (hasPositionAptitude(mentor, '捕手') && hasPositionAptitude(apprentice, '捕手')) {
    base.unshift('ld');
  }
  return base;
}

function findTransferableSpecials(mentor: Player, apprentice: Player): SpecialAbility[] {
  const mentorLevels = ensureSpecialLevels(mentor);
  const appLevels = ensureSpecialLevels(apprentice);
  const out: SpecialAbility[] = [];
  for (const [id, level] of Object.entries(mentorLevels)) {
    if (level <= 0 || NEGATIVE_SPECIAL_IDS.has(id)) continue;
    const def = SPECIAL_INDEX[id];
    if (!def || def.rarity === 'gold') continue;
    if (id === 'ld_art' && !hasPositionAptitude(apprentice, '捕手')) continue;
    const cur = appLevels[id] ?? 0;
    if (cur < def.tierMax) out.push(def);
  }
  return out;
}

/** Veterans aged >= 30 with OVR >= 60 who can lead an offseason joint-training camp (#2). */
export function eligibleMentors(team: Team): Player[] {
  return [...team.fielders, ...team.pitchers]
    .filter((p) => p.age >= 30 && calcOVR(p, p.isP ? undefined : p.pos) >= 60)
    .sort((a, b) => calcOVR(b, b.isP ? undefined : b.pos) - calcOVR(a, a.isP ? undefined : a.pos));
}

/** Young players aged <= 25 matching the mentor's pitcher/fielder side. */
export function eligibleApprentices(team: Team, mentor: Player): Player[] {
  const pool = mentor.isP ? team.pitchers : team.fielders;
  return pool
    .filter((p) => p.id !== mentor.id && p.age <= 25)
    .sort((a, b) => a.age - b.age || calcOVR(b, b.pos) - calcOVR(a, a.pos));
}

export interface MentorshipPreview {
  strengths: string[];
  transferableSpecialName: string | null;
}

export function previewMentorshipPair(mentor: Player, apprentice: Player): MentorshipPreview {
  const params = candidateParams(mentor, apprentice);
  const ranked = params
    .map((key) => ({
      key,
      mentorVal: Number(mentor.p[key] ?? 50),
      gap: Number(mentor.p[key] ?? 50) - Number(apprentice.p[key] ?? 50),
    }))
    .sort((a, b) => b.mentorVal * 0.65 + b.gap * 0.35 - (a.mentorVal * 0.65 + a.gap * 0.35));

  const strengths = ranked
    .slice(0, 2)
    .map((r) => `${PARAM_LABELS[r.key] ?? String(r.key)}（師匠${r.mentorVal}）`);
  const specials = findTransferableSpecials(mentor, apprentice);
  return {
    strengths,
    transferableSpecialName: specials[0]?.n ?? null,
  };
}

export interface MentorshipResult {
  apprentice: Player;
  entry: MentorHistoryEntry;
  deltaOvr: number;
}

/**
 * Executes an offseason veteran-apprentice joint training camp (#2).
 * Uses `seededRandom(hashSeed(...))` so main game RNG is 100% untouched.
 */
export function applyMentorshipPair(
  mentor: Player,
  apprentice: Player,
  year: number,
): MentorshipResult {
  const rng = seededRandom(hashSeed(`mentorship:v1:${year}:${mentor.id}:${apprentice.id}`));
  const maxRating = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
  const maxPot = PLAYER_DEVELOPMENT_BALANCE.potentialCeiling.elite;

  const params = { ...apprentice.p };
  const pot = { ...apprentice.pot };
  const candidates = candidateParams(mentor, apprentice)
    .map((key) => ({
      key,
      score:
        Number(mentor.p[key] ?? 50) * 0.6 +
        Math.max(0, Number(mentor.p[key] ?? 50) - Number(apprentice.p[key] ?? 50)) * 0.55,
    }))
    .sort((a, b) => b.score - a.score);

  const pickCount = rng() < 0.65 ? 2 : 1;
  const topPool = candidates.slice(0, Math.min(3, candidates.length));
  const boostedParams: string[] = [];

  for (let i = 0; i < pickCount && topPool.length > 0; i += 1) {
    const idx = Math.floor(rng() * topPool.length);
    const chosen = topPool.splice(idx, 1)[0]!;
    const key = chosen.key;
    const before = Number(params[key] ?? 50);
    const mentorVal = Number(mentor.p[key] ?? 60);
    const rawBoost = mentorVal >= 78 ? 3 + Math.floor(rng() * 2) : 2 + Math.floor(rng() * 2);
    const gain = key === 'vel' ? Math.max(1, Math.round(rawBoost * 0.6)) : rawBoost;
    const after = clamp(before + gain, 1, maxRating);
    if (after > before) {
      (params as unknown as Record<string, unknown>)[key] = after;
      const curPot = Number(pot[key] ?? before + 4);
      if (after + 2 > curPot) {
        (pot as Record<string, unknown>)[key] = Math.min(maxPot, Math.max(after + 2, curPot + 2));
      }
      boostedParams.push(`${PARAM_LABELS[key] ?? String(key)}+${after - before}`);
    }
  }

  let specialLevels = { ...ensureSpecialLevels(apprentice) };
  let inheritedSpecial: string | null = null;
  const transferable = findTransferableSpecials(mentor, apprentice);
  if (transferable.length > 0 && rng() < 0.48) {
    const chosenSp = transferable[Math.floor(rng() * transferable.length)]!;
    const prevLv = specialLevels[chosenSp.id] ?? 0;
    const nextLv = Math.min(chosenSp.tierMax, prevLv + 1);
    if (nextLv > prevLv) {
      specialLevels = { ...specialLevels, [chosenSp.id]: nextLv };
      inheritedSpecial = prevLv === 0 ? `${chosenSp.n}習得` : `${chosenSp.n} Lv${nextLv}`;
    }
  }

  const summaryParts = [...boostedParams, ...(inheritedSpecial ? [inheritedSpecial] : [])];
  const summary = summaryParts.length > 0 ? summaryParts.join('・') : '基礎技術向上';

  const entry: MentorHistoryEntry = {
    year,
    mentorId: mentor.id,
    mentorName: mentor.name,
    boostedParams,
    inheritedSpecial,
    summary,
  };

  const nextApprentice = syncSpecialsFromLevels({
    ...apprentice,
    p: params,
    pot,
    specialLevels,
    mentorHistory: [...(apprentice.mentorHistory ?? []), entry],
  });
  const deltaOvr =
    calcOVR(nextApprentice, nextApprentice.isP ? undefined : nextApprentice.pos) -
    calcOVR(apprentice, apprentice.isP ? undefined : apprentice.pos);

  return { apprentice: nextApprentice, entry, deltaOvr };
}
