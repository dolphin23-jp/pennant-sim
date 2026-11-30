import { FOREIGN_GN, FOREIGN_NAME_POOLS, FOREIGN_PLAYER_BALANCE, FOREIGN_SN } from '../data';
import { clamp, gaussian, random } from './random';
import type { ForeignOrigin, ForeignPlayerProfile, Player, Team } from './types';

const ORIGINS = Object.keys(FOREIGN_PLAYER_BALANCE.originWeights) as ForeignOrigin[];

function weightedOrigin(): ForeignOrigin {
  const roll = random();
  let cumulative = 0;
  for (const origin of ORIGINS) {
    cumulative += FOREIGN_PLAYER_BALANCE.originWeights[origin];
    if (roll < cumulative) return origin;
  }
  return 'その他';
}

function initialContractYears(): number {
  const roll = random();
  if (roll < FOREIGN_PLAYER_BALANCE.contractYearWeights.oneYear) return 1;
  if (
    roll <
    FOREIGN_PLAYER_BALANCE.contractYearWeights.oneYear +
      FOREIGN_PLAYER_BALANCE.contractYearWeights.twoYears
  )
    return 2;
  return 3;
}

function initialAdaptationFactor(): number {
  const balance = FOREIGN_PLAYER_BALANCE.adaptation;
  const tailRoll = random();
  if (tailRoll < balance.immediateBreakthroughRate)
    return (
      balance.breakthroughMinimum +
      random() * (balance.breakthroughMaximum - balance.breakthroughMinimum)
    );
  if (tailRoll < balance.immediateBreakthroughRate + balance.disappointmentRate)
    return (
      balance.disappointmentMinimum +
      random() * (balance.disappointmentMaximum - balance.disappointmentMinimum)
    );
  return clamp(
    gaussian(balance.standardMean, balance.standardDeviation),
    balance.disappointmentMinimum,
    balance.breakthroughMinimum,
  );
}

export function createForeignPlayerProfile(arrivalYear: number): ForeignPlayerProfile {
  return {
    origin: weightedOrigin(),
    arrivalYear,
    contractYearsRemaining: initialContractYears(),
    npbSeasons: 0,
    adaptationFactor: initialAdaptationFactor(),
  };
}

/**
 * A foreign player's name moved into the name pool of his origin, so a Korean import gets a
 * Korean name and a Cuban one a Latin American name. The name is drawn from the combined
 * pools when the player is generated, before his origin is known; each half keeps its
 * relative position when it moves to the origin's pool, so no extra randomness is drawn and
 * every seeded league stays exactly as it was. A name from outside the pools (an old save,
 * an edited player) is returned unchanged.
 */
export function foreignNameForOrigin(drawnName: string, origin: ForeignOrigin): string {
  const [surname = '', givenName = '', ...rest] = drawnName.split(' ');
  const surnames: readonly string[] = FOREIGN_SN,
    givenNames: readonly string[] = FOREIGN_GN,
    surnameIndex = surnames.indexOf(surname),
    givenNameIndex = givenNames.indexOf(givenName);
  if (rest.length || surnameIndex < 0 || givenNameIndex < 0) return drawnName;
  const pool =
    Object.values(FOREIGN_NAME_POOLS).find((entry) =>
      (entry.origins as readonly string[]).includes(origin),
    ) ?? FOREIGN_NAME_POOLS.northAmerica;
  const moved = (index: number, from: readonly string[], to: readonly string[]): string =>
    to[Math.floor((index * to.length) / from.length)] as string;
  return `${moved(surnameIndex, surnames, pool.surnames)} ${moved(givenNameIndex, givenNames, pool.givenNames)}`;
}

export function isForeignPlayer(player: Player): boolean {
  return Boolean(
    player.foreignProfile ||
    player.signedVia?.includes('外国人') ||
    player.note?.includes('外国人'),
  );
}

export function foreignPerformanceMultiplier(player: Player): number {
  return isForeignPlayer(player)
    ? clamp(
        player.foreignProfile?.adaptationFactor ?? 1,
        FOREIGN_PLAYER_BALANCE.adaptation.minimumFactor,
        FOREIGN_PLAYER_BALANCE.adaptation.maximumFactor,
      )
    : 1;
}

export function countForeignPlayers(team: Team): number {
  return [...team.pitchers, ...team.fielders].filter(isForeignPlayer).length;
}

export function canRegisterForeignPlayer(team: Team): boolean {
  return countForeignPlayers(team) < FOREIGN_PLAYER_BALANCE.registeredLimit;
}

/** A roster move may not take a club over the foreign-player limit. A club already over it
 * (an old save) may still trade as long as the move does not add to the excess. */
export function tradeRespectsForeignLimit(before: Team, after: Team): boolean {
  const count = countForeignPlayers(after);
  return count <= FOREIGN_PLAYER_BALANCE.registeredLimit || count <= countForeignPlayers(before);
}
