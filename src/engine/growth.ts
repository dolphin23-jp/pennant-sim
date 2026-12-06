import { paramLabel } from './paramLabels';
import { emitGrowth } from './narrativeEvents';
import type { NarrativeEventContext } from '../narrative/types';
import type { FarmLine, FarmStats } from './farmLeague';
import {
  BS,
  CATCH_SP,
  FARM_BALANCE,
  GROW_P,
  MATURITY_PEAK_AGE,
  PLAYER_DEVELOPMENT_BALANCE,
  POSITION_CONVERSION_BALANCE,
  PS,
} from '../data';
import { generatePotential, pickSpecialAbilities } from './players';
import { calcOVR, hasPositionAptitude } from './ratings';
import {
  clamp,
  gaussian,
  hashSeed,
  random,
  randomChoice,
  randomInt,
  seededRandom,
  shuffled,
  withRandomSource,
} from './random';
import { ensureSpecialLevels, syncSpecialsFromLevels } from './specials';
import { trainingFocus, withTrainingFocus } from './training';
import type {
  AccumulatedStats,
  AwakeningEvent,
  AwakeningResult,
  FieldPosition,
  Maturity,
  Player,
  PlayerParams,
  PlayerStats,
  SpecialAbility,
  TeamKey,
  Teams,
} from './types';

/** リード (catcher game-calling) and the catcher-only special pool are normally rolled
 * once, at initial generation, only for a player who starts out at catcher - see
 * generateBatter. A player who later trains into catcher through position conversion
 * would otherwise carry ld:0 forever (quietly tanking their catcher OVR - calcOVR reads
 * `(params.ld ?? 0) * weights.ld`) and never get a shot at the catcher specials. This
 * backfills both, once, for anyone who currently has catcher aptitude (born or converted)
 * but no ld yet; it is a no-op once ld is set. Discipline (`dc`) is reused as a stand-in
 * for the "effectiveQuality" input generateBatter would have used, since both were
 * originally sampled from the same base (`effectiveQuality * 0.85`).
 */
export function ensureCatcherAttributes(player: Player): Player {
  if (player.isP || !hasPositionAptitude(player, '捕手') || player.p.ld) return player;
  const catcherAgeMultiplier =
      player.age <= 22
        ? 0.75
        : player.age <= 26
          ? 0.88
          : player.age <= 31
            ? 1
            : player.age <= 35
              ? 1.03
              : 1.01,
    qualityProxy = Number(player.p.dc ?? 50),
    gameCalling = clamp(Math.round(gaussian(qualityProxy, 12) * catcherAgeMultiplier), 20, 108);
  const params: PlayerParams = { ...player.p, ld: gameCalling };
  const potential: Player['pot'] = {
    ...player.pot,
    ld: generatePotential(gameCalling, 22, player.potentialClass ?? 'standard', 0),
  };
  const additionalLevels = pickSpecialAbilities(CATCH_SP, qualityProxy / 0.85, params);
  const specialLevels = { ...(player.specialLevels ?? {}) };
  for (const [id, level] of Object.entries(additionalLevels))
    if (!specialLevels[id]) specialLevels[id] = level;
  return syncSpecialsFromLevels({ ...player, p: params, pot: potential, specialLevels });
}

export function developmentAgeCoefficient(age: number, maturity: Maturity): number {
  const balance = PLAYER_DEVELOPMENT_BALANCE.careerCurve,
    yearsToPeak = MATURITY_PEAK_AGE[maturity] - age;
  if (yearsToPeak >= balance.yearsToPeak.farDevelopment)
    return balance.growthCoefficient.farDevelopment;
  if (yearsToPeak >= balance.yearsToPeak.development) return balance.growthCoefficient.development;
  if (yearsToPeak >= balance.yearsToPeak.rapidDevelopment)
    return balance.growthCoefficient.rapidDevelopment;
  if (yearsToPeak >= balance.yearsToPeak.peakApproach)
    return balance.growthCoefficient.peakApproach;

  const yearsPastPeak = -yearsToPeak;
  if (yearsPastPeak <= balance.yearsPastPeak.plateau) return balance.growthCoefficient.peakWindow;
  const maturityDecline =
    yearsPastPeak <= balance.yearsPastPeak.earlyDecline
      ? balance.declineCoefficient.earlyDecline
      : yearsPastPeak <= balance.yearsPastPeak.decline
        ? balance.declineCoefficient.decline
        : yearsPastPeak <= balance.yearsPastPeak.lateDecline
          ? balance.declineCoefficient.lateDecline
          : balance.declineCoefficient.finalDecline;
  return maturityDecline * agingDeclineMultiplier(age);
}

export function agingDeclineMultiplier(age: number): number {
  const balance = PLAYER_DEVELOPMENT_BALANCE.careerCurve.chronologicalDecline,
    years = Math.max(0, age - balance.startAge);
  return clamp(
    1 + years * balance.linearPerYear + years ** 2 * balance.quadraticPerYear,
    1,
    balance.maximumMultiplier,
  );
}
export function growthParameters(player: Player): Array<keyof PlayerParams> {
  return player.isP
    ? ['vel', 'ctrl', 'stam', 'nobi', 'fld']
    : [
        'cf',
        'cb',
        'pw',
        'dc',
        'sp',
        'df',
        'arm',
        'stam',
        ...(hasPositionAptitude(player, '捕手') ? (['ld'] as Array<keyof PlayerParams>) : []),
      ];
}
/**
 * Playing-time development bonus:
 * - Omitted `stats` (unit tests / silent pre-pro burn-in) returns 1.0 untouched.
 * - Top-team regulars earn up to +35% faster development from live NPB plate appearances /
 *   innings, in full from 600 PA, 520 outs (about 173 IP) or 60 games
 *   (PLAYER_DEVELOPMENT_BALANCE.playingTimeBonus).
 * - With the season's farm games (`farm`, possibly with no line for this player), the time out
 *   of the 一軍 is judged by the farm workload against a typical one (FARM_BALANCE.growth):
 *   a farm regular gains a little, a player who played nowhere loses as much; without them,
 *   farm / 0-game players keep 1.0x.
 */
export function playingTimeGrowthMultiplier(
  player: Player,
  stats?: PlayerStats,
  farm?: { line: FarmLine | undefined },
): number {
  const bonus = PLAYER_DEVELOPMENT_BALANCE.playingTimeBonus;
  const firstTeamShare =
    !player.isP && stats?.type === 'bat'
      ? stats.pa / bonus.fullPlateAppearances
      : player.isP && stats?.type === 'pit'
        ? Math.max(stats.ip3 / bonus.fullOuts, stats.g / bonus.fullGames)
        : 0;
  const firstTeam = 1 + clamp(firstTeamShare, 0, 1) * bonus.maximum;
  if (!farm) return stats ? firstTeam : 1;
  const balance = FARM_BALANCE.growth;
  const line = farm.line;
  const farmShare =
    !player.isP && line?.type === 'bat'
      ? line.pa / balance.regularPa
      : player.isP && line?.type === 'pit'
        ? Math.max(line.ip3 / balance.regularOuts, line.g / balance.regularGames)
        : 0;
  // Only the part of the season spent out of the 一軍 is the farm's to judge.
  const outOfFirstTeam = 1 - clamp(firstTeamShare, 0, 1);
  return firstTeam + outOfFirstTeam * (clamp(farmShare, 0, 1) - balance.pivot) * balance.slope;
}

export function ceilingBreakthroughMaxAge(maturity: Maturity): number {
  if (maturity === '超晩成') return 31;
  if (maturity === '晩成') return 29;
  return 26;
}

/**
 * 叩き上げ・遅咲き開花 (Ceiling Breakthrough):
 * Young players (<= 26, or <= 29/31 for 晩成/超晩成 late bloomers) who log real 一軍 playing
 * time gradually push 2-3 ability ceilings (`pot`) higher, allowing late-round / late-blooming
 * sleepers who earn playing time to blossom into genuine regulars or stars without consuming
 * draws from the main game RNG stream.
 */
function expandCeilingFromExperience(
  player: Player,
  potential: Player['pot'],
  parameterNames: ReadonlyArray<keyof PlayerParams>,
  stats?: PlayerStats,
): Player['pot'] {
  const maxAge = ceilingBreakthroughMaxAge(player.mat);
  if (!stats || player.age > maxAge || !parameterNames.length) return potential;
  const share =
    !player.isP && stats.type === 'bat'
      ? stats.pa / 360
      : player.isP && stats.type === 'pit'
        ? Math.max(stats.ip3 / 300, stats.g / 42)
        : 0;
  if (share < 0.32) return potential;

  const rng = seededRandom(hashSeed(`${player.id}:exp-pot:${player.age}:${stats.g}`));
  const isLateSleeper =
    (player.draftRound ?? 1) >= 4 ||
    Boolean(player.isDev) ||
    ((player.mat === '晩成' || player.mat === '超晩成') && player.age >= 26);
  const count = share >= 0.85 || isLateSleeper ? 3 : 2;
  const maxCeiling = PLAYER_DEVELOPMENT_BALANCE.potentialCeiling.elite;
  const nextPot: Player['pot'] = { ...potential };
  const pool = [...parameterNames];
  for (let i = 0; i < count && pool.length > 0; i += 1) {
    const pickIdx = Math.floor(rng() * pool.length);
    const param = pool.splice(pickIdx, 1)[0]!;
    const currentVal = Number(player.p[param] ?? 50);
    const currentPot = Number(nextPot[param] ?? currentVal + 4);
    const baseBoost = 1 + Math.floor(rng() * (isLateSleeper ? 4 : 3));
    const tightGapBonus = isLateSleeper && currentPot - currentVal <= 8 ? 2 : 0;
    const boosted = Math.min(
      maxCeiling,
      currentPot + Math.round((baseBoost + tightGapBonus) * clamp(share, 0.5, 1.2)),
    );
    (nextPot as Record<string, unknown>)[param] = boosted;
  }
  return nextPot;
}

export function growPlayer(
  player: Player,
  stats?: PlayerStats,
  farm?: { line: FarmLine | undefined },
): Player {
  const params = { ...player.p },
    parameterNames = growthParameters(player),
    potential = expandCeilingFromExperience(player, { ...player.pot }, parameterNames, stats),
    playingTimeMultiplier = playingTimeGrowthMultiplier(player, stats, farm),
    ageEffect = developmentAgeCoefficient(player.age, player.mat),
    currentOverall = calcOVR(player, player.pos),
    overallDeclineMultiplier =
      ageEffect < 0
        ? currentOverall >= 82
          ? 1.7
          : currentOverall >= 72
            ? 1.3
            : currentOverall >= 62
              ? 1
              : 0.72
        : 1;
  // 練習方針: empty under 'balanced', which leaves every growth step untouched.
  const focus = trainingFocus(player);
  const changes: Array<{ param: keyof PlayerParams; before: number; after: number; diff: number }> =
    [];
  for (const parameter of parameterNames) {
    const before = Number(params[parameter] ?? 50),
      definition = GROW_P[parameter];
    if (!definition) continue;
    const ceiling = Number(potential[parameter] ?? before + 5),
      gap = ceiling - before;
    let adjustedAgeEffect = ageEffect;
    if (ageEffect < 0) {
      adjustedAgeEffect = ageEffect * overallDeclineMultiplier;
      if (parameter === 'vel' || parameter === 'sp') adjustedAgeEffect *= 1.35;
      else if (parameter === 'ctrl' || parameter === 'dc' || parameter === 'ld')
        adjustedAgeEffect *= 0.62;
      else if (stats !== undefined && (parameter === 'cb' || parameter === 'fld'))
        adjustedAgeEffect *= 0.72;
    }
    const annualVariation = 0.55 + random() * 0.9,
      developmentGrowth =
        adjustedAgeEffect >= 0
          ? withTrainingFocus(
              focus,
              parameter,
              gap *
                definition.c *
                adjustedAgeEffect *
                annualVariation *
                playingTimeMultiplier *
                (player.potentialClass === 'elite'
                  ? player.generationalTalent
                    ? PLAYER_DEVELOPMENT_BALANCE.careerCurve.generationalGrowthMultiplier
                    : PLAYER_DEVELOPMENT_BALANCE.careerCurve.eliteGrowthMultiplier
                  : 1),
            )
          : before *
            definition.c *
            adjustedAgeEffect *
            PLAYER_DEVELOPMENT_BALANCE.careerCurve.currentRatingDeclineScale *
            annualVariation,
      randomVariation =
        (random() * 2 - 1) * PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maxAbsoluteChange,
      developedValue =
        developmentGrowth > 0
          ? Math.min(before + developmentGrowth, ceiling)
          : before + developmentGrowth,
      nextValue = Math.round(developedValue + randomVariation);
    (params as unknown as Record<string, unknown>)[parameter] = clamp(
      nextValue,
      PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.minimumRating,
      PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating,
    );
    const after = Number(params[parameter] ?? 50),
      difference = after - before;
    if (difference !== 0) changes.push({ param: parameter, before, after, diff: difference });
  }
  if (!changes.length) {
    const fallbackParameter = randomChoice(
      parameterNames.filter((parameter) => Boolean(GROW_P[parameter])),
    );
    const before = Number(params[fallbackParameter] ?? 50),
      preferredDirection = ageEffect > 0 ? 1 : ageEffect < 0 ? -1 : random() < 0.5 ? -1 : 1,
      step = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.fallbackStep,
      minimum = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.minimumRating,
      maximum = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
    let after = clamp(before + preferredDirection * step, minimum, maximum);
    if (after === before) after = clamp(before - preferredDirection * step, minimum, maximum);
    (params as unknown as Record<string, unknown>)[fallbackParameter] = after;
    changes.push({ param: fallbackParameter, before, after, diff: after - before });
  }
  if (player.isP && params.pitches?.length)
    params.pitches = developPitchRepertoire(player.p, params);
  const overallBefore = calcOVR(player, player.pos),
    updatedPlayer: Player = {
      ...player,
      p: params,
      ...(stats ? { pot: potential } : {}),
      age: player.age + 1,
      rookieSeason: undefined,
    },
    overallAfter = calcOVR(updatedPlayer, updatedPlayer.pos);
  updatedPlayer.growthLog = [
    ...(player.growthLog ?? []).slice(-9),
    {
      year: updatedPlayer.age - 1,
      ovrBefore: overallBefore,
      ovrAfter: overallAfter,
      delta: overallAfter - overallBefore,
      changes,
      // Recorded only under a focus, so 'balanced' entries keep their old shape.
      ...(focus.length ? { policy: player.trainPolicy } : {}),
    },
  ];
  return updatedPlayer;
}

/**
 * Breaking balls develop and fade with the pitcher's command and movement instead of
 * staying at their generation-day value. Otherwise a pitcher drafted at 18 kept a
 * teenager's breaking ball for his whole career while hitters' breaking-ball contact kept
 * growing, and league offence inflated decade by decade as generated veterans retired.
 * The fastball entry mirrors velocity. Each pitch's 制球 moves with the overall 制球 (since
 * 7a the walks read it): kept at its draft-day value, a veteran's pitches sat far below his
 * control and the walks would have drifted as the league turned over. Deterministic: no
 * random draws are added.
 */
export function developPitchRepertoire(
  before: PlayerParams,
  after: PlayerParams,
): NonNullable<PlayerParams['pitches']> {
  const change = (key: 'nobi' | 'ctrl') => Number(after[key] ?? 50) - Number(before[key] ?? 50),
    stuffChange = (change('nobi') + change('ctrl')) / 2,
    controlChange = change('ctrl'),
    { minimumRating, maximumRating } = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation,
    rating = (value: number) => clamp(Math.round(value), minimumRating, maximumRating);
  return (after.pitches ?? []).map((pitch) =>
    pitch.type === '直球'
      ? { ...pitch, shr: Number(after.vel ?? pitch.shr), ctl: rating(pitch.ctl + controlChange) }
      : {
          ...pitch,
          shr: rating(pitch.shr + stuffChange),
          brk: rating(pitch.brk + stuffChange),
          ctl: rating(pitch.ctl + controlChange),
        },
  );
}

/** Point a batter at an unfamiliar position, starting from a low, deliberately shaky
 * aptitude. Does nothing to their listed primary position (`pos`) or existing aptitudes -
 * this only opens a new one and marks it for gradual yearly practice. */
export function startPositionConversion(player: Player, pos: FieldPosition): Player {
  const balance = POSITION_CONVERSION_BALANCE.startingAptitude,
    positions = player.positions ?? [],
    existing = positions.find((entry) => entry.pos === pos),
    startingAptitude = existing ? existing.apt : randomInt(balance.minimum, balance.maximum),
    nextPositions = existing ? positions : [...positions, { pos, apt: startingAptitude }];
  return ensureCatcherAttributes({
    ...player,
    positions: nextPositions,
    conversionTarget: { pos, startedAge: player.age },
  });
}

export function cancelPositionConversion(player: Player): Player {
  if (!player.conversionTarget) return player;
  return { ...player, conversionTarget: undefined };
}

function conversionAgeFactor(age: number): number {
  const { ageFactor, ageThresholds } = POSITION_CONVERSION_BALANCE;
  if (age <= ageThresholds.young) return ageFactor.young;
  if (age <= ageThresholds.prime) return ageFactor.prime;
  if (age <= ageThresholds.veteran) return ageFactor.veteran;
  return ageFactor.late;
}

/** One offseason's worth of conversion practice. Aptitude climbs toward the practice
 * ceiling and the target clears itself once reached, so a converted player settles into
 * an ordinary secondary position going forward. */
export function advancePositionConversion(player: Player): Player {
  const target = player.conversionTarget;
  if (!target) return player;
  const balance = POSITION_CONVERSION_BALANCE,
    positions = player.positions ?? [],
    current = positions.find((entry) => entry.pos === target.pos)?.apt ?? 0;
  if (current >= balance.ceiling) return { ...player, conversionTarget: undefined };
  const gain =
      randomInt(balance.annualGain.minimum, balance.annualGain.maximum) *
      conversionAgeFactor(player.age),
    nextAptitude = Math.round(clamp(current + gain, 0, balance.ceiling)),
    nextPositions = positions.some((entry) => entry.pos === target.pos)
      ? positions.map((entry) =>
          entry.pos === target.pos ? { ...entry, apt: nextAptitude } : entry,
        )
      : [...positions, { pos: target.pos, apt: nextAptitude }];
  return {
    ...player,
    positions: nextPositions,
    conversionTarget: nextAptitude >= balance.ceiling ? undefined : target,
  };
}

function awakeningPotentialGap(player: Player): number {
  const parameterNames = growthParameters(player);
  return Math.max(
    0,
    ...parameterNames.map(
      (parameter) =>
        Number(player.pot?.[parameter] ?? player.p?.[parameter] ?? 50) -
        Number(player.p?.[parameter] ?? 50),
    ),
  );
}
export function checkAwakening(player: Player, inSeason: boolean): AwakeningResult | null {
  if ((player.awakeCount || 0) >= 3 && random() > 0.04) return null;
  if (player.seasonAwakenDone && inSeason) return null;
  const overall = calcOVR(player, player.pos),
    potentialGap = awakeningPotentialGap(player),
    ageFactor =
      player.age <= 21
        ? 3
        : player.age <= 23
          ? 2
          : player.age <= 25
            ? 0.9
            : player.age <= 27
              ? 0.3
              : 0.08,
    lowOverallFactor =
      overall <= 44 ? 3 : overall <= 50 ? 2 : overall <= 56 ? 0.85 : overall <= 62 ? 0.25 : 0.05,
    latentFactor =
      potentialGap >= 20 ? 1.4 : potentialGap >= 14 ? 0.9 : potentialGap >= 10 ? 0.52 : 0.18,
    probability =
      (inSeason
        ? PLAYER_DEVELOPMENT_BALANCE.awakening.inSeasonBaseRate
        : PLAYER_DEVELOPMENT_BALANCE.awakening.offseasonBaseRate) *
      ageFactor *
      lowOverallFactor *
      latentFactor *
      (player.isP && player.role !== '先発' ? 1.1 : 1);
  if (random() > probability) return null;
  const params = { ...player.p },
    potential = { ...player.pot },
    parameterNames = growthParameters(player),
    chosenParameters = shuffled(parameterNames).slice(0, random() < 0.25 ? 2 : 1),
    isBreakthrough = random() < 0.22,
    events: AwakeningEvent[] = [];
  for (const parameter of chosenParameters) {
    const boost = inSeason ? randomInt(7, 14) : randomInt(9, 18),
      currentValue = Number(params[parameter] ?? 50);
    (params as unknown as Record<string, unknown>)[parameter] = currentValue + boost;
    const boostedValue = Number(params[parameter]);
    if (isBreakthrough)
      potential[parameter] = Number(potential[parameter] ?? boostedValue + 5) + randomInt(6, 12);
    else potential[parameter] = Math.max(Number(potential[parameter] ?? 0), boostedValue + 3);
    events.push({ param: parameter, boost, isBreakthrough });
  }
  let newSpecial = null;
  const nextSpecialLevels = ensureSpecialLevels(player);
  if (isBreakthrough && random() < 0.42) {
    const pool = player.isP ? PS : BS,
      available = pool.filter((special) => (nextSpecialLevels[special.id] || 0) < special.tierMax);
    if (available.length) {
      newSpecial = randomChoice(available);
      nextSpecialLevels[newSpecial.id] = clamp(
        (nextSpecialLevels[newSpecial.id] || 0) + 1,
        0,
        newSpecial.tierMax,
      );
    }
  }
  return {
    player: syncSpecialsFromLevels({
      ...player,
      p: params,
      pot: potential,
      awakeCount: (player.awakeCount || 0) + 1,
      seasonAwakenDone: inSeason ? true : player.seasonAwakenDone,
      specialLevels: nextSpecialLevels,
      growthLog: [
        ...(player.growthLog || []),
        {
          year: player.age,
          type: 'awakening',
          isBreakthrough,
          events: events.map((event) => ({ param: event.param, boost: event.boost })),
          newSpecial: newSpecial?.n || null,
        },
      ],
    }),
    events,
    isBreakthrough,
    newSpecial,
  };
}
/**
 * 7d: the batting special a regular's season shows (PLAYER_DEVELOPMENT_BALANCE
 * .specialAcquisition): at most one a winter, or a level more of one already held.
 */
export function acquireSpecialFromPlay(
  player: Player,
  stats: PlayerStats | undefined,
): { player: Player; learned: SpecialAbility | null } {
  const balance = PLAYER_DEVELOPMENT_BALANCE.specialAcquisition;
  if (player.isP || stats?.type !== 'bat' || stats.pa < balance.minimumPlateAppearances)
    return { player, learned: null };
  const levels = ensureSpecialLevels(player),
    contact = (Number(player.p.cf ?? 50) + Number(player.p.cb ?? 50)) / 2;
  for (const rule of balance.batting) {
    const special = BS.find((each) => each.id === rule.id);
    if (!special || (levels[special.id] ?? 0) >= special.tierMax) continue;
    const rating = rule.rating === 'power' ? Number(player.p.pw ?? 50) : contact,
      chance = clamp((rating - rule.from) * rule.chancePerPoint, 0, rule.maximumChance);
    if (chance <= 0 || random() >= chance) continue;
    const learned = syncSpecialsFromLevels({
      ...player,
      specialLevels: { ...levels, [special.id]: (levels[special.id] ?? 0) + 1 },
    });
    const entry = learned.growthLog?.at(-1);
    return {
      player: entry
        ? {
            ...learned,
            growthLog: [...learned.growthLog!.slice(0, -1), { ...entry, newSpecial: special.n }],
          }
        : learned,
      learned: special,
    };
  }
  return { player, learned: null };
}

export function growthPhase(
  teams: Teams,
  context?: NarrativeEventContext,
  seasonStats?: AccumulatedStats,
  /** The season's 二軍成績: absent (a world before the farm games), the farm counts for nothing. */
  farmStats?: FarmStats,
): {
  teams: Teams;
  awakeEvents: Array<AwakeningResult & { tk: string; name: string }>;
} {
  const nextTeams = { ...teams },
    awakeEvents: Array<AwakeningResult & { tk: string; name: string }> = [];
  for (const teamKey of Object.keys(nextTeams) as Array<keyof Teams>) {
    const team = { ...nextTeams[teamKey] };
    team.pitchers = team.pitchers.map((pitcher) => {
      const grown = growPlayer(
        pitcher,
        seasonStats?.[pitcher.id],
        farmStats ? { line: farmStats[pitcher.id] } : undefined,
      );
      emitGrowth(context, teamKey, grown);
      grown.seasonAwakenDone = false;
      const awakening = checkAwakening(grown, false);
      if (awakening) {
        awakeEvents.push({ ...awakening, tk: teamKey, name: awakening.player.name });
        if (context)
          context.emit({
            type: 'development',
            id: `development:${context.year}:offseason:${awakening.player.id}:awakening`,
            year: context.year,
            date: context.date,
            teamKey,
            playerId: awakening.player.id,
            playerName: awakening.player.name,
            developmentKind: 'awakening',
            boosts: awakening.events.map((e) => ({ param: e.param, boost: e.boost })),
            isBreakthrough: awakening.isBreakthrough,
            newSpecial: awakening.newSpecial?.n ?? null,
          });
        return awakening.player;
      }
      return grown;
    });
    team.fielders = team.fielders.map((fielder) => {
      const grown = acquireSpecialFromPlay(
        advancePositionConversion(
          growPlayer(
            ensureCatcherAttributes(fielder),
            seasonStats?.[fielder.id],
            farmStats ? { line: farmStats[fielder.id] } : undefined,
          ),
        ),
        seasonStats?.[fielder.id],
      ).player;
      emitGrowth(context, teamKey, grown);
      grown.seasonAwakenDone = false;
      const awakening = checkAwakening(grown, false);
      if (awakening) {
        awakeEvents.push({ ...awakening, tk: teamKey, name: awakening.player.name });
        if (context)
          context.emit({
            type: 'development',
            id: `development:${context.year}:offseason:${awakening.player.id}:awakening`,
            year: context.year,
            date: context.date,
            teamKey,
            playerId: awakening.player.id,
            playerName: awakening.player.name,
            developmentKind: 'awakening',
            boosts: awakening.events.map((e) => ({ param: e.param, boost: e.boost })),
            isBreakthrough: awakening.isBreakthrough,
            newSpecial: awakening.newSpecial?.n ?? null,
          });
        return awakening.player;
      }
      return grown;
    });
    nextTeams[teamKey] = team;
  }
  return { teams: nextTeams, awakeEvents };
}

export interface MidSeasonShift {
  teamKey: TeamKey;
  playerId: string;
  playerName: string;
  age: number;
  deltaOvr: number;
  summary: string;
}

/**
 * Twice-yearly mid-season development & veteran wear checkpoint (end of interleague & Aug 31).
 * Uses a dedicated seeded stream so the main game RNG sequence is completely untouched.
 */
export function applyMidSeasonDevelopment(
  teams: Teams,
  seasonStats: AccumulatedStats,
  year: number,
  checkpoint: 'interleague' | 'august',
  /** Salts the stream so each save's midseason shifts are its own. */
  worldId = '',
): { teams: Teams; shifts: MidSeasonShift[] } {
  const shifts: MidSeasonShift[] = [];
  const minBatterPa = checkpoint === 'interleague' ? 75 : 165;
  const minPitcherOuts = checkpoint === 'interleague' ? 54 : 120;
  const minPitcherGames = checkpoint === 'interleague' ? 14 : 28;
  const maxRating = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
  const minRating = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.minimumRating;

  const nextTeams = withRandomSource(
    seededRandom(hashSeed(`midseason:${worldId ? `${worldId}:` : ''}${year}:${checkpoint}`)),
    () => {
      const out = { ...teams };
      for (const teamKey of Object.keys(out) as TeamKey[]) {
        const team = out[teamKey];
        const evolve = (player: Player): Player => {
          const st = seasonStats[player.id];
          const params = { ...player.p };
          const pot = { ...player.pot };
          const candidates = growthParameters(player);
          if (!candidates.length) return player;

          const activeEnough =
            st &&
            (st.type === 'bat'
              ? st.pa >= minBatterPa
              : st.ip3 >= minPitcherOuts || st.g >= minPitcherGames);

          // 1. Young / prime player gaining from live NPB reps
          const isLateBloomer = player.mat === '晩成' || player.mat === '超晩成';
          const midMaxAge = player.mat === '超晩成' ? 32 : player.mat === '晩成' ? 30 : 27;
          const midChance =
            player.age <= 23 ? 0.34 : isLateBloomer && player.age >= 27 ? 0.28 : 0.22;
          if (player.age <= midMaxAge && activeEnough && random() < midChance) {
            const count = random() < (isLateBloomer && player.age >= 27 ? 0.52 : 0.4) ? 2 : 1;
            const pool = [...candidates];
            const labels: string[] = [];
            for (let i = 0; i < count && pool.length > 0; i += 1) {
              const pKey = randomChoice(pool);
              pool.splice(pool.indexOf(pKey), 1);
              const before = Number(params[pKey] ?? 50);
              const ceiling = Math.max(before + 2, Number(pot[pKey] ?? before + 4));
              const gain = Math.min(randomInt(1, 3), Math.max(1, ceiling - before));
              const after = clamp(before + gain, minRating, maxRating);
              if (after > before) {
                (params as unknown as Record<string, unknown>)[pKey] = after;
                if (after > Number(pot[pKey] ?? 0)) {
                  (pot as Record<string, unknown>)[pKey] = after;
                }
                labels.push(`${paramLabel(pKey)}+${after - before}`);
              }
            }
            if (labels.length > 0) {
              const updated: Player = { ...player, p: params, pot };
              const delta =
                calcOVR(updated, updated.isP ? undefined : updated.pos) -
                calcOVR(player, player.isP ? undefined : player.pos);
              const kindLabel = isLateBloomer && player.age >= 27 ? '遅咲き開花' : '実戦成長';
              shifts.push({
                teamKey,
                playerId: player.id,
                playerName: player.name,
                age: player.age,
                deltaOvr: delta,
                summary: `${kindLabel}（${labels.join('・')}）`,
              });
              return updated;
            }
          }

          // 2. Veteran mid-season wear / decline (33+ years old)
          if (player.age >= 33 && activeEnough && random() < (player.age >= 36 ? 0.28 : 0.16)) {
            const wearKeys = (
              player.isP ? ['vel', 'stam', 'nobi'] : ['sp', 'pw', 'df', 'cf']
            ).filter((k) => candidates.includes(k as keyof PlayerParams)) as Array<
              keyof PlayerParams
            >;
            if (wearKeys.length > 0) {
              const pKey = randomChoice(wearKeys);
              const before = Number(params[pKey] ?? 50);
              const drop = randomInt(1, 2);
              const after = clamp(before - drop, minRating, maxRating);
              if (after < before) {
                (params as unknown as Record<string, unknown>)[pKey] = after;
                const updated: Player = { ...player, p: params };
                const delta =
                  calcOVR(updated, updated.isP ? undefined : updated.pos) -
                  calcOVR(player, player.isP ? undefined : player.pos);
                shifts.push({
                  teamKey,
                  playerId: player.id,
                  playerName: player.name,
                  age: player.age,
                  deltaOvr: delta,
                  summary: `勤続疲労・衰え（${paramLabel(pKey)}${after - before}）`,
                });
                return updated;
              }
            }
          }

          return player;
        };

        out[teamKey] = {
          ...team,
          pitchers: team.pitchers.map(evolve),
          fielders: team.fielders.map(evolve),
        };
      }
      return out;
    },
  );

  return { teams: nextTeams, shifts };
}

export function applyInSeasonAwakening(
  team: Teams[keyof Teams],
  eligiblePlayerIds?: ReadonlySet<string>,
): {
  team: Teams[keyof Teams];
  events: Array<AwakeningResult & { name: string; isP: boolean }>;
} {
  const events: Array<AwakeningResult & { name: string; isP: boolean }> = [],
    nextTeam = {
      ...team,
      pitchers: team.pitchers.map((pitcher) => {
        if (
          (eligiblePlayerIds && !eligiblePlayerIds.has(pitcher.id)) ||
          (pitcher.injuryDays ?? 0) > 0
        )
          return pitcher;
        const awakening = checkAwakening(pitcher, true);
        if (awakening) {
          events.push({ ...awakening, name: awakening.player.name, isP: true });
          return awakening.player;
        }
        return pitcher;
      }),
      fielders: team.fielders.map((fielder) => {
        if (
          (eligiblePlayerIds && !eligiblePlayerIds.has(fielder.id)) ||
          (fielder.injuryDays ?? 0) > 0
        )
          return fielder;
        const awakening = checkAwakening(fielder, true);
        if (awakening) {
          events.push({ ...awakening, name: awakening.player.name, isP: false });
          return awakening.player;
        }
        return fielder;
      }),
    };
  return { team: nextTeam, events };
}
