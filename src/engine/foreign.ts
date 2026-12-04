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

/** The player before Japan has any say: what clubs can see of a foreign player who has yet
 * to play here (how they adapt is not known until they do). */
export function unadaptedPlayer(player: Player): Player {
  return player.foreignProfile && player.foreignProfile.adaptationFactor !== 1
    ? { ...player, foreignProfile: { ...player.foreignProfile, adaptationFactor: 1 } }
    : player;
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
 * every seeded league stays exactly as it was. The origin's pool is smaller than the
 * combined one, so several drawn names land on the same name: when `isTaken` says the
 * moved name belongs to someone else, the next name of the pool is tried (the given name
 * first, then the surname), still without a random draw, until a free one is found; with
 * the whole pool taken the moved name is kept (players are told apart by id). A name from
 * outside the pools (an old save, an edited player) is returned unchanged.
 */
export function foreignNameForOrigin(
  drawnName: string,
  origin: ForeignOrigin,
  isTaken: (name: string) => boolean = () => false,
): string {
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
  const poolSurnames: readonly string[] = pool.surnames,
    poolGivenNames: readonly string[] = pool.givenNames,
    movedSurname = Math.floor((surnameIndex * poolSurnames.length) / surnames.length),
    movedGivenName = Math.floor((givenNameIndex * poolGivenNames.length) / givenNames.length),
    nameAt = (step: number): string =>
      `${poolSurnames[(movedSurname + Math.floor((movedGivenName + step) / poolGivenNames.length)) % poolSurnames.length]} ${poolGivenNames[(movedGivenName + step) % poolGivenNames.length]}`;
  for (let step = 0; step < poolSurnames.length * poolGivenNames.length; step += 1) {
    const candidate = nameAt(step);
    if (!isTaken(candidate)) return candidate;
  }
  return nameAt(0);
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
