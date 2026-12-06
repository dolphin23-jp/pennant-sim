import { PLAYER_DEVELOPMENT_BALANCE } from '../data';
import type { DraftPick } from './draft';
import { clamp, hashSeed, seededRandom, shuffled } from './random';
import { unadaptedPlayer } from './foreign';
import { displayOVR, velocityToKmh } from './ratings';
import { playerCeilingOVR } from './teamAnalysis';
import type { Player, PlayerParams, TeamKey } from './types';

export type ScoutConfidenceTier = 'S' | 'A' | 'B' | 'C';
export type AbilityGrade = 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

export interface ScoutedAbilityItem {
  key: string;
  label: string;
  shortLabel: string;
  estimated: number;
  min: number;
  max: number;
  grade: AbilityGrade;
  isVelocity?: boolean;
  displayText: string;
}

export interface ClubProspectScoutView {
  prospectId: string;
  teamKey: TeamKey;
  scoutingPower: number;
  /** Club's estimated current OVR (specials-inclusive standard OVR scale). */
  estimatedOvr: number;
  ovrRange: [number, number];
  /** Club's estimated peak OVR ceiling. */
  estimatedPotOvr: number;
  potRange: [number, number];
  confidenceTier: ScoutConfidenceTier;
  confidenceLabel: string;
  /** 0..1: how well-known this prospect's amateur track record is across all clubs. */
  trackRecordCertainty: number;
  abilityEstimates: ScoutedAbilityItem[];
  /** Composite draft score perceived by this specific club. */
  perceivedDraftScore: number;
}

export interface ProAdaptationOutcome {
  kind: 'smooth' | 'sleeper' | 'wall';
  summary: string;
}

export function ratingToGrade(value: number): AbilityGrade {
  if (value >= 90) return 'S';
  if (value >= 80) return 'A';
  if (value >= 70) return 'B';
  if (value >= 60) return 'C';
  if (value >= 50) return 'D';
  if (value >= 40) return 'E';
  if (value >= 30) return 'F';
  return 'G';
}

/**
 * Famous Koshien / University Japan / Industrial tournament stars are heavily scouted on video
 * and radar guns, so clubs agree closely on their current floor; raw developmental HS arms/bats
 * leave much wider room for club-by-club scouting eyes to diverge.
 */
export function prospectTrackRecordCertainty(prospect: Player): number {
  const tier = prospect.preProHistory?.profileTier;
  let base =
    tier === 'national-elite'
      ? 0.84
      : tier === 'national'
        ? 0.66
        : tier === 'regional'
          ? 0.44
          : 0.24;
  if (prospect.generationalTalent) base = Math.max(base, 0.88);
  if (prospect.draftOrigin === '社会人') base = Math.min(0.9, base + 0.12);
  else if (prospect.draftOrigin === '大卒') base = Math.min(0.88, base + 0.06);
  else if (prospect.draftOrigin === '高卒') base = Math.max(0.18, base - 0.06);
  return clamp(base, 0.16, 0.92);
}

function breakingBallComposite(player: Player): number {
  const pitches = player.p.pitches ?? [];
  if (!pitches.length) return 42;
  const sorted = [...pitches]
    .map((p) => Math.round(p.brk * 0.55 + p.shr * 0.25 + p.ctl * 0.2))
    .sort((a, b) => b - a);
  const top = sorted[0] ?? 40;
  const second = sorted[1] ?? top * 0.65;
  const depthBonus = Math.min(8, Math.max(0, pitches.length - 1) * 3);
  return clamp(Math.round(top * 0.68 + second * 0.25 + depthBonus), 25, 110);
}

function signedNoise(seedKey: string): number {
  const rng = seededRandom(hashSeed(seedKey));
  // Triangular distribution in [-1, 1] so extreme misreads happen occasionally while most cluster near 0
  return rng() - rng();
}

/** 8b スカウト派遣: the user's club sends its scouts to watch a prospect again, this many
 * times a draft and at most twice to one player; each visit narrows the estimates. */
export const SCOUT_VISIT_BALANCE = {
  perDraft: 3,
  perProspect: 2,
  /** Each visit multiplies the half-widths of the estimates by this. */
  narrowing: 0.5,
  /** And raises the confidence the report is read with by this much. */
  confidence: 8,
} as const;

/**
 * Deterministic club-specific scouting report for a draft prospect.
 * Higher `scoutingPower` and higher `trackRecordCertainty` shrink error bars on both
 * individual abilities and future potential, and so does each scouting visit (8b): the
 * error is drawn as a share of the band, so a narrower band also brings the estimate
 * closer to the player as he is.
 */
export function scoutProspectForClub(
  prospect: Player,
  teamKey: TeamKey,
  scoutingPower = 68,
  year = 2026,
  /** How well-known the player is, in place of the amateur track record's (0..1). */
  knownCertainty?: number,
  /** 8b: the club's scouting visits to the player this draft (SCOUT_VISIT_BALANCE). */
  visits = 0,
): ClubProspectScoutView {
  const power = clamp(scoutingPower, 45, 98);
  const certainty = knownCertainty ?? prospectTrackRecordCertainty(prospect);
  const visited = clamp(Math.floor(visits), 0, SCOUT_VISIT_BALANCE.perProspect);
  const narrowing = SCOUT_VISIT_BALANCE.narrowing ** visited;
  const widest = visited ? 1 : 2;
  // 0.08 (elite scouting + national star) .. 1.0 (weak scouting + unknown raw prospect)
  const skillAccuracyFactor = clamp((102 - power) / 54, 0.14, 1.05);
  const ovrHalfBand = Math.max(
    1,
    Math.round(8.5 * skillAccuracyFactor * (1 - certainty * 0.58) * narrowing),
  );
  // Future ceiling is inherently harder to read than present skill!
  const potHalfBand = Math.max(
    widest,
    Math.round(14.5 * skillAccuracyFactor * (1 - certainty * 0.42) * narrowing),
  );
  const abilityHalfBand = Math.max(
    widest,
    Math.round(13 * skillAccuracyFactor * (1 - certainty * 0.5) * narrowing),
  );

  const trueOvr = displayOVR(prospect, prospect.isP ? undefined : prospect.pos);
  const truePotOvr = Math.max(trueOvr, playerCeilingOVR(prospect));

  const ovrBias = Math.round(
    signedNoise(`scout-ovr:${year}:${teamKey}:${prospect.id}`) * ovrHalfBand,
  );
  const potBias = Math.round(
    signedNoise(`scout-pot:${year}:${teamKey}:${prospect.id}`) * potHalfBand,
  );

  // No ceiling on the estimates: the best prospects of a class differ at the top as well,
  // on the same scale as 潜在OVR everywhere else (displayPotentialOVR).
  const estimatedOvr = Math.max(25, trueOvr + ovrBias);
  const estimatedPotOvr = Math.max(estimatedOvr, truePotOvr + potBias);

  const ovrRange: [number, number] = [
    Math.max(20, estimatedOvr - ovrHalfBand),
    Math.max(25, estimatedOvr + ovrHalfBand),
  ];
  const potRange: [number, number] = [
    Math.max(30, ovrRange[0], estimatedPotOvr - potHalfBand),
    Math.max(35, ovrRange[1], estimatedPotOvr + potHalfBand),
  ];

  const combinedConfidence =
    power * 0.62 + certainty * 38 + visited * SCOUT_VISIT_BALANCE.confidence;
  const confidenceTier: ScoutConfidenceTier =
    combinedConfidence >= 78
      ? 'S'
      : combinedConfidence >= 66
        ? 'A'
        : combinedConfidence >= 54
          ? 'B'
          : 'C';
  const confidenceLabel =
    confidenceTier === 'S'
      ? '確度S（裏付け十分）'
      : confidenceTier === 'A'
        ? '確度A（高精度）'
        : confidenceTier === 'B'
          ? '確度B（標準誤差あり）'
          : '確度C（未知数・振れ幅大）';

  const rawSkills: Array<{
    key: string;
    label: string;
    shortLabel: string;
    trueVal: number;
    isVelocity?: boolean;
  }> = prospect.isP
    ? [
        {
          key: 'vel',
          label: '球速',
          shortLabel: '球速',
          trueVal: Number(prospect.p.vel ?? 50),
          isVelocity: true,
        },
        { key: 'ctrl', label: '制球', shortLabel: '制球', trueVal: Number(prospect.p.ctrl ?? 50) },
        {
          key: 'stam',
          label: 'スタミナ',
          shortLabel: 'スタ',
          trueVal: Number(prospect.p.stam ?? 50),
        },
        {
          key: 'nobi',
          label: '球威・ノビ',
          shortLabel: '球威',
          trueVal: Number(prospect.p.nobi ?? 50),
        },
        {
          key: 'brk',
          label: '変化球',
          shortLabel: '変化',
          trueVal: breakingBallComposite(prospect),
        },
        {
          key: 'fld',
          label: '守備・牽制',
          shortLabel: '守備',
          trueVal: Number(prospect.p.fld ?? 50),
        },
      ]
    : [
        {
          key: 'meet',
          label: 'ミート',
          shortLabel: 'ミ',
          trueVal: Math.round((Number(prospect.p.cf ?? 50) + Number(prospect.p.cb ?? 50)) / 2),
        },
        { key: 'pw', label: 'パワー', shortLabel: 'パ', trueVal: Number(prospect.p.pw ?? 50) },
        { key: 'dc', label: '選球眼', shortLabel: '選', trueVal: Number(prospect.p.dc ?? 50) },
        { key: 'sp', label: '走力', shortLabel: '走', trueVal: Number(prospect.p.sp ?? 50) },
        { key: 'df', label: '守備力', shortLabel: '守', trueVal: Number(prospect.p.df ?? 50) },
        { key: 'arm', label: '肩力', shortLabel: '肩', trueVal: Number(prospect.p.arm ?? 50) },
      ];

  const abilityEstimates: ScoutedAbilityItem[] = rawSkills.map((item) => {
    // Velocity on a radar gun is much better known than spin/command/eye!
    const localBand = item.isVelocity
      ? Math.max(2, Math.round(abilityHalfBand * 0.45))
      : abilityHalfBand;
    const err = Math.round(
      signedNoise(`scout-skill:${year}:${teamKey}:${prospect.id}:${item.key}`) * localBand,
    );
    const estimated = clamp(item.trueVal + err, 20, 115);
    const min = clamp(estimated - localBand, 15, 115);
    const max = clamp(estimated + localBand, 20, 120);
    const grade = ratingToGrade(estimated);
    const displayText = item.isVelocity
      ? `${velocityToKmh(estimated)}km/h前後`
      : localBand <= 4
        ? `${grade} (${estimated})`
        : `${grade} (${min}〜${max})`;
    return {
      key: item.key,
      label: item.label,
      shortLabel: item.shortLabel,
      estimated,
      min,
      max,
      grade,
      isVelocity: item.isVelocity,
      displayText,
    };
  });

  // Perceived draft value: balances immediate readiness and scouted ceiling, discounted slightly
  // when uncertainty is wide so clubs don't blindly pile onto every raw 18yo with noisy ceiling.
  // Read as the clubs always have (current OVR to 99, ceiling to 105), so CPU drafts pick
  // as before whatever the screens show.
  const scoreOvr = Math.min(99, estimatedOvr);
  const upsideGap = Math.max(0, clamp(estimatedPotOvr, scoreOvr, 105) - scoreOvr);
  const uncertaintyDiscount = confidenceTier === 'C' ? 2.4 : confidenceTier === 'B' ? 1.0 : 0;
  const youthBonus = prospect.age <= 19 ? 1.5 : prospect.age <= 22 ? 0.6 : 0;
  const starAura = certainty >= 0.8 ? 2.2 : 0;
  const perceivedDraftScore =
    scoreOvr * 0.66 + upsideGap * 0.62 + youthBonus + starAura - uncertaintyDiscount;

  return {
    prospectId: prospect.id,
    teamKey,
    scoutingPower: power,
    estimatedOvr,
    ovrRange,
    estimatedPotOvr,
    potRange,
    confidenceTier,
    confidenceLabel,
    trackRecordCertainty: certainty,
    abilityEstimates,
    perceivedDraftScore,
  };
}

/**
 * Moderate pro-entry adaptation ("ほどほどに"):
 * - Proven amateur stars (`national-elite` / `generationalTalent`) almost always translate cleanly.
 * - Ordinary/developmental draftees stay true ~74% of the time, hit a mild pro wall ~12% of the time
 *   (college aluminum -> wood bat or jump in pro velocity), or blossom as a ~14% sleeper!
 */
export function applyProEntryAdaptation(
  picks: DraftPick[],
  year: number,
): {
  picks: DraftPick[];
  outcomes: Record<string, ProAdaptationOutcome>;
} {
  const outcomes: Record<string, ProAdaptationOutcome> = {};
  const maxRating = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
  const adapted = picks.map((pick) => {
    const rng = seededRandom(hashSeed(`pro-entry-adapt:${year}:${pick.id}`));
    const certainty = prospectTrackRecordCertainty(pick);
    const roll = rng();

    const keys: Array<Exclude<keyof PlayerParams, 'pitches'>> = pick.isP
      ? ['vel', 'ctrl', 'stam', 'nobi']
      : ['cf', 'cb', 'pw', 'dc', 'sp'];

    // High-pedigree stars have much lower bust probability
    const wallThreshold = certainty >= 0.8 ? 0.05 : certainty >= 0.6 ? 0.09 : 0.13;
    const sleeperThreshold = wallThreshold + (certainty >= 0.8 ? 0.11 : 0.15);

    if (roll < wallThreshold) {
      const nextPot = { ...pick.pot };
      const chosen = shuffled(keys, rng).slice(0, 2);
      const delta = certainty >= 0.8 ? 3 : 4 + Math.floor(rng() * 4); // -3 .. -7 (moderate!)
      for (const k of chosen) {
        const cur = Number(pick.p[k] ?? 45);
        const pot = Number(nextPot[k] ?? cur);
        nextPot[k] = Math.max(cur, pot - delta);
      }
      const summary = pick.isP
        ? 'プロの一軍打線の選球眼と球威基準への適応にやや時間を要する気配'
        : '木製バットとプロのキレある変化球への対応に少し課題が見えたキャンプ序盤';
      outcomes[pick.id] = { kind: 'wall', summary };
      return { ...pick, pot: nextPot };
    }

    if (roll < sleeperThreshold) {
      const nextP = { ...pick.p };
      const nextPot = { ...pick.pot };
      const potCap =
        pick.potentialClass === 'elite'
          ? PLAYER_DEVELOPMENT_BALANCE.potentialCeiling.elite
          : PLAYER_DEVELOPMENT_BALANCE.potentialCeiling.standard;
      const chosen = shuffled(keys, rng).slice(0, 2);
      for (const k of chosen) {
        const cur = Number(nextP[k] ?? 45);
        const pot = Number(nextPot[k] ?? cur);
        const pGain = 2 + Math.floor(rng() * 3); // +2..+4
        const potGain = 4 + Math.floor(rng() * 5); // +4..+8
        nextPot[k] = Math.min(potCap, pot + potGain);
        nextP[k] = Math.min(maxRating, Number(nextPot[k]), cur + pGain);
      }
      const summary = pick.isP
        ? 'プロの最新トラックマン指導がピタリと噛み合い、アマ時代以上の球威を発揮'
        : 'プロの練習環境と木製バットへの順応が抜群で、スカウト想定を上回る伸びしろを開花';
      outcomes[pick.id] = { kind: 'sleeper', summary };
      return { ...pick, p: nextP, pot: nextPot };
    }

    outcomes[pick.id] = {
      kind: 'smooth',
      summary: 'スカウト陣の事前レポート通りの持ち味を発揮し、順調にプロのスタートラインへ',
    };
    return pick;
  });

  return { picks: adapted, outcomes };
}

/** How well a foreign player's record abroad is known: years of minor- and major-league
 * numbers, video and radar guns, but not one game against Japanese pitching or hitting. */
const FOREIGN_TRACK_RECORD_CERTAINTY = 0.5;

/** Whether a club can only estimate this foreign player: one who has yet to play a season
 * in Japan (how they take to it is anyone's guess). */
export function isScoutedForeignPlayer(player: Player): boolean {
  return Boolean(player.foreignProfile && player.foreignProfile.npbSeasons <= 0);
}

/**
 * A club's scouting report on a foreign player who has not yet played in Japan: the
 * player's abilities read with the club's scouting error, around what they are before any
 * adaptation. The adaptation itself (ForeignPlayerProfile.adaptationFactor) is not in it:
 * that only shows once the player plays here.
 */
export function scoutForeignPlayerForClub(
  player: Player,
  teamKey: TeamKey,
  scoutingPower: number,
  year: number,
): ClubProspectScoutView {
  return scoutProspectForClub(
    unadaptedPlayer(player),
    teamKey,
    scoutingPower,
    year,
    FOREIGN_TRACK_RECORD_CERTAINTY,
  );
}
