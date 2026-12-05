import {
  ACTIVE_ROSTER_BALANCE,
  FIELD_POSITIONS,
  FOREIGN_PLAYER_BALANCE,
  PITCHER_USAGE_BALANCE,
} from '../data';
import { strategicBestLineup } from './aiStrategy';
import { farmFormBonus, type FarmStats } from './farmLeague';
import { isForeignPlayer } from './foreign';
import { bestLineup, calcOVR, effectiveOVR, hasPositionAptitude } from './ratings';
import type { Player, Team, TeamKey, Teams } from './types';

const healthy = (player: Player) => (player.injuryDays ?? 0) <= 0;
/** A knock (a light injury of a few games): an active player keeps his place, day-to-day. */
const dayToDay = (player: Player) =>
  player.activeRoster !== false &&
  player.injurySeverity === 'light' &&
  (player.injuryDays ?? 0) <= ACTIVE_ROSTER_BALANCE.dayToDayGames;
const keepsPlace = (player: Player) => healthy(player) || dayToDay(player);

const daysBetween = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The first day a player taken off the 一軍 can be registered again (NPB's ten days: sent
 * down on the 1st, back on the 11th at the earliest). Null for a player not sent down.
 */
export function registrationOpensOn(player: Player): string | null {
  if (!player.demotedOn || Number.isNaN(Date.parse(`${player.demotedOn}T00:00:00Z`))) return null;
  return addDays(player.demotedOn, ACTIVE_ROSTER_BALANCE.reregistrationDays);
}

/** Whether a player in the farm can be registered on `date` (any day when null: before the
 * season's first game and outside the season, moves are free). */
export function canRegisterOn(player: Player, date: string | null | undefined): boolean {
  const opens = registrationOpensOn(player);
  return !date || !opens || date >= opens;
}

export interface RosterMoveOptions {
  /** The day of the moves, in season: a player sent down is stamped with it, and one sent
   * down less than ten days before stays down. */
  date?: string | null;
  /** The season's 二軍成績: a farm line moves a player's rank for a place (昇格スコア). */
  farm?: FarmStats | null;
}

/** A player's registration changed on `date`: sent down, he carries the day; called up, he
 * no longer does. */
function withRegistration(player: Player, active: boolean, date: string | null | undefined) {
  if (active) {
    if (!player.demotedOn) return { ...player, activeRoster: true };
    const { demotedOn: _cleared, ...rest } = player;
    void _cleared;
    return { ...rest, activeRoster: true };
  }
  return { ...player, activeRoster: false, ...(date ? { demotedOn: date } : {}) };
}

function policyBonus(player: Player, team: Team): number {
  const policy = team.rosterPolicy;
  if (!policy || policy === 'balanced') return 0;
  if (policy === 'youth') {
    if (player.age > 25) return 0;
    const potGap = Math.max(
      0,
      ...Object.entries(player.pot ?? {}).map(([k, v]) => {
        const cur = player.p[k as keyof typeof player.p];
        return typeof v === 'number' && typeof cur === 'number' ? v - cur : 0;
      }),
    );
    return (26 - player.age) * 1.4 + Math.min(6, potGap * 0.14);
  }
  if (player.isP) return 0;
  if (policy === 'defense') return ((player.p.df ?? 50) + (player.p.arm ?? 50) - 100) * 0.12;
  if (policy === 'power') return ((player.p.pw ?? 50) - 55) * 0.18;
  if (policy === 'speed') return ((player.p.sp ?? 50) + (player.p.dc ?? 50) - 105) * 0.12;
  return 0;
}

/**
 * The club's 一軍 (active) registration: the rotation, the closers and the best of the
 * bullpen up to ACTIVE_ROSTER_BALANCE.pitchers, then the lineup, two catchers and the
 * best remaining fielders up to the limit. Injured players are sent down. In season
 * (`options.date`), a player sent down less than ten days before, or still playing his
 * rehab games in the farm, stays down (a catcher only while another can be found), and a
 * farm line moves a player's rank for a place. Players whose status does not change keep
 * their object, so unchanged saves stay unchanged.
 */
export function assignActiveRoster(team: Team, options: RosterMoveOptions = {}): Team {
  // The foreign players over NPB's 一軍 limit are left out one at a time, the least needed
  // first, and the 31 picked again without them.
  const excluded = new Set<string>();
  let picked = pickActiveRoster(team, options, excluded);
  for (let guard = 0; guard < 12; guard += 1) {
    const drop = foreignOverflow(team, picked);
    if (!drop) break;
    excluded.add(drop);
    picked = pickActiveRoster(team, options, excluded);
  }
  const { chosen } = picked;
  const flag = (player: Player): Player => {
    const active = chosen.has(player.id);
    return player.activeRoster === active ? player : withRegistration(player, active, options.date);
  };
  return { ...team, pitchers: team.pitchers.map(flag), fielders: team.fielders.map(flag) };
}

/** Why each registered player was picked: the rotation, closers and lineup are the core;
 * the bullpen and the bench are depth. */
type PickedFor = 'core' | 'depth';

/** Whether the foreign players among `active` (ids) fit NPB's 一軍 limit. */
function foreignSides(team: Team, active: (player: Player) => boolean) {
  return {
    pitchers: team.pitchers.filter((player) => active(player) && isForeignPlayer(player)),
    fielders: team.fielders.filter((player) => active(player) && isForeignPlayer(player)),
  };
}

/** The foreign player to leave out of a pick over the 一軍 limit (null when it fits): from
 * the side over three, else from both, depth before core, then the weakest. */
function foreignOverflow(
  team: Team,
  picked: { chosen: Set<string>; pickedFor: Map<string, PickedFor> },
): string | null {
  const { pitchers, fielders } = foreignSides(team, (player) => picked.chosen.has(player.id));
  const balance = FOREIGN_PLAYER_BALANCE;
  const candidates =
    pitchers.length > balance.activeSideLimit
      ? pitchers
      : fielders.length > balance.activeSideLimit
        ? fielders
        : pitchers.length + fielders.length > balance.activeLimit
          ? [...pitchers, ...fielders]
          : [];
  if (!candidates.length) return null;
  const weight = (player: Player) => (picked.pickedFor.get(player.id) === 'core' ? 1000 : 0);
  return [...candidates].sort((a, b) => weight(a) + calcOVR(a) - (weight(b) + calcOVR(b)))[0]!.id;
}

/**
 * Whether calling `player` up (sending `demotedId` down in a swap) would take the 一軍 past
 * NPB's foreign limit: four foreign players, three of one side.
 */
export function foreignRegistrationBlocked(
  team: Team,
  player: Player,
  demotedId: string | null = null,
): boolean {
  if (!isForeignPlayer(player)) return false;
  const active = (entry: Player) =>
    entry.id === player.id || (entry.activeRoster !== false && entry.id !== demotedId);
  const { pitchers, fielders } = foreignSides(team, active);
  const side = player.isP ? pitchers : fielders;
  return (
    side.length > FOREIGN_PLAYER_BALANCE.activeSideLimit ||
    pitchers.length + fielders.length > FOREIGN_PLAYER_BALANCE.activeLimit
  );
}

function pickActiveRoster(
  team: Team,
  options: RosterMoveOptions,
  excluded: ReadonlySet<string>,
): { chosen: Set<string>; pickedFor: Map<string, PickedFor> } {
  const balance = ACTIVE_ROSTER_BALANCE;
  const { date, farm } = options;
  const formBonus = (player: Player) =>
    farm && player.activeRoster === false ? farmFormBonus(farm[player.id]) : 0;
  // Rehab is played in the farm games: without them (a bare probe) nobody waits on it.
  const available = (player: Player) =>
    !excluded.has(player.id) &&
    keepsPlace(player) &&
    (player.activeRoster !== false ||
      ((!farm || (player.rehabGames ?? 0) <= 0) && canRegisterOn(player, date)));
  const pitcherRank = (player: Player) =>
    calcOVR(player) + policyBonus(player, team) + formBonus(player);
  const pitchers = team.pitchers.filter(available).sort((a, b) => pitcherRank(b) - pitcherRank(a));
  const chosen = new Set<string>();
  const pickedFor = new Map<string, PickedFor>();
  const take = (players: Player[], count: number, why: PickedFor = 'depth') => {
    for (const player of players) {
      if (count <= 0) break;
      if (chosen.has(player.id)) continue;
      chosen.add(player.id);
      pickedFor.set(player.id, why);
      count -= 1;
    }
  };
  take(
    pitchers.filter((player) => player.role === '先発'),
    balance.starters,
    'core',
  );
  take(
    pitchers.filter((player) => player.role === 'クローザー'),
    balance.closers,
    'core',
  );
  const pitcherSlots = () =>
    balance.pitchers - team.pitchers.filter((player) => chosen.has(player.id)).length;
  // A worn-out arm is sent down for a fresh one, as clubs do with a tired bullpen.
  const bullpenValue = (player: Player) =>
    pitcherRank(player) + (player.role === 'リリーフ' ? 5 : 0) - (player.fatigue ?? 0) * 0.4;
  take(
    [...pitchers].sort((a, b) => bullpenValue(b) - bullpenValue(a)),
    pitcherSlots(),
  );

  // A club with no catcher it may register calls one up all the same.
  const fielders = team.fielders.filter(
    (player) =>
      available(player) ||
      (!excluded.has(player.id) &&
        healthy(player) &&
        hasPositionAptitude(player, '捕手') &&
        !team.fielders.some((other) => available(other) && hasPositionAptitude(other, '捕手'))),
  );
  const allActive = {
    ...team,
    fielders: fielders.map((player) => ({ ...player, activeRoster: true })),
  };
  take(
    team.rosterPolicy ? strategicBestLineup(allActive).lineup : bestLineup(allActive),
    9,
    'core',
  );
  take(
    fielders
      .filter((player) => hasPositionAptitude(player, '捕手'))
      .sort(
        (a, b) =>
          effectiveOVR(b, '捕手') +
          policyBonus(b, team) -
          (effectiveOVR(a, '捕手') + policyBonus(a, team)),
      ),
    balance.catchers -
      fielders.filter((player) => chosen.has(player.id) && player.pos === '捕手').length,
  );
  // One glove for every infield position before the best bats fill the bench.
  for (const position of FIELD_POSITIONS)
    if (!fielders.some((player) => chosen.has(player.id) && hasPositionAptitude(player, position)))
      take(
        fielders
          .filter((player) => hasPositionAptitude(player, position))
          .sort((a, b) => effectiveOVR(b, position) - effectiveOVR(a, position)),
        1,
      );
  const fielderSlots = balance.limit - balance.pitchers;
  const benchRank = (player: Player) =>
    effectiveOVR(player, player.pos) + policyBonus(player, team) + formBonus(player);
  take(
    [...fielders].sort((a, b) => benchRank(b) - benchRank(a)),
    fielderSlots - fielders.filter((player) => chosen.has(player.id)).length,
  );
  return { chosen, pickedFor };
}

export function activeRosterCount(team: Team): { pitchers: number; fielders: number } {
  const active = (player: Player) => player.activeRoster !== false;
  return {
    pitchers: team.pitchers.filter(active).length,
    fielders: team.fielders.filter(active).length,
  };
}

/** Assign every club's registration (the start of a season). */
export function assignAllActiveRosters(teams: Teams): Teams {
  return Object.fromEntries(
    Object.entries(teams).map(([teamKey, team]) => [teamKey, assignActiveRoster(team)]),
  ) as Teams;
}

/**
 * Weekly roster moves during the season. Each club not excluded is reviewed when it has
 * never been, a week after its last review, or as soon as an active player is hurt.
 * `reviewed` remembers review dates across calls within one simulation run. Replaces
 * entries of `teams` in place, as the season loops do with game results.
 */
export function manageActiveRosters(
  teams: Teams,
  teamKeys: readonly TeamKey[],
  date: string,
  reviewed: Map<TeamKey, string>,
  excluded: TeamKey | null = null,
  farm: FarmStats | null = null,
): void {
  for (const teamKey of teamKeys) {
    if (teamKey === excluded) continue;
    const team = teams[teamKey];
    const last = reviewed.get(teamKey);
    const due =
      !last ||
      daysBetween(last, date) >= ACTIVE_ROSTER_BALANCE.reviewDays ||
      [...team.pitchers, ...team.fielders].some(
        (player) => player.activeRoster !== false && !keepsPlace(player),
      ) ||
      [...team.pitchers, ...team.fielders].every((player) => player.activeRoster === undefined) ||
      team.pitchers.filter(
        (player) =>
          player.activeRoster !== false &&
          player.role !== '先発' &&
          (player.fatigue ?? 0) >= PITCHER_USAGE_BALANCE.fatigue.maximumSelectable,
      ).length >= ACTIVE_ROSTER_BALANCE.tiredRelieversForMove;
    if (!due) continue;
    teams[teamKey] = assignActiveRoster(team, { date, farm });
    reviewed.set(teamKey, date);
  }
}

/** Why the user cannot make a registration move (null when it can be made). */
export type RosterMoveBlock =
  | { kind: 'full' }
  | { kind: 'injured' }
  | { kind: 'reregistration'; opensOn: string }
  | { kind: 'foreign' };

/** Whether a player in the farm can be called up on `date`, and why not. */
export function promotionBlock(player: Player, date: string | null): RosterMoveBlock | null {
  if (!healthy(player)) return { kind: 'injured' };
  if (!canRegisterOn(player, date))
    return { kind: 'reregistration', opensOn: registrationOpensOn(player)! };
  return null;
}

const replacePlayers = (team: Team, update: (player: Player) => Player): Team => ({
  ...team,
  pitchers: team.pitchers.map(update),
  fielders: team.fielders.map(update),
});

/**
 * The user's move of one player between the 一軍 and the farm, on `date` (null before the
 * season's first game, when moves are free). Refused, with the reason, when the 一軍 is
 * full or the player cannot be registered yet; a call-up ends a player's rehab.
 */
export function toggleActiveRoster(
  team: Team,
  playerId: string,
  date: string | null,
): { team: Team } | { block: RosterMoveBlock } {
  const player = [...team.pitchers, ...team.fielders].find((entry) => entry.id === playerId);
  if (!player) return { team };
  const promote = player.activeRoster === false;
  if (promote) {
    const block = promotionBlock(player, date);
    if (block) return { block };
    const activeTotal = [...team.pitchers, ...team.fielders].filter(
      (entry) => entry.activeRoster !== false,
    ).length;
    if (activeTotal >= ACTIVE_ROSTER_BALANCE.limit) return { block: { kind: 'full' } };
    if (foreignRegistrationBlocked(team, player)) return { block: { kind: 'foreign' } };
  }
  return {
    team: replacePlayers(team, (entry) => {
      if (entry.id !== playerId) return entry;
      const moved = withRegistration(entry, promote, date);
      if (!promote || !moved.rehabGames) return moved;
      const { rehabGames: _ended, ...rest } = moved;
      void _ended;
      return rest;
    }),
  };
}

/** A full 一軍 trades one player for another: the total never passes the limit. */
export function swapActiveRoster(
  team: Team,
  promotedId: string,
  demotedId: string,
  date: string | null,
): { team: Team } | { block: RosterMoveBlock } {
  const players = [...team.pitchers, ...team.fielders];
  const promoted = players.find((entry) => entry.id === promotedId);
  const demoted = players.find((entry) => entry.id === demotedId);
  if (!promoted || !demoted || promoted.activeRoster !== false || demoted.activeRoster === false)
    return { team };
  const block = promotionBlock(promoted, date);
  if (block) return { block };
  if (foreignRegistrationBlocked(team, promoted, demotedId)) return { block: { kind: 'foreign' } };
  return {
    team: replacePlayers(team, (entry) => {
      if (entry.id === demotedId) return withRegistration(entry, false, date);
      if (entry.id !== promotedId) return entry;
      const { rehabGames: _ended, ...rest } = withRegistration(entry, true, date);
      void _ended;
      return rest;
    }),
  };
}

/**
 * The day the user's moves count as made: the club's next game, once its season has
 * begun (null before its first game and after its last, when moves are free).
 */
export function rosterMoveDate(
  schedule: ReadonlyArray<{ date: string; homeKey: TeamKey; awayKey: TeamKey; played?: boolean }>,
  teamKey: TeamKey,
): string | null {
  const own = schedule.filter((game) => game.homeKey === teamKey || game.awayKey === teamKey);
  if (!own.some((game) => game.played)) return null;
  return own.find((game) => !game.played)?.date ?? null;
}
