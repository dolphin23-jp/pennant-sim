import type { NarrativeEventContext } from '../narrative/types';
import {
  CENTRAL,
  CLUB_PLAN_BALANCE,
  FREE_AGENCY_BALANCE,
  MLB_BALANCE,
  PACIFIC,
  PLAYER_DEVELOPMENT_BALANCE,
  SPECIAL_INDEX,
  TINFO,
} from '../data';
import { clubPlanFor } from './clubPlan';
import {
  budgetRoom,
  financeOf,
  hasDomesticFreeAgency,
  hasOverseasFreeAgency,
  marketSalary,
  renewalFloorSalary,
  roundSalary,
  salaryOf,
  type SeasonOutcome,
} from './contracts';
import { isForeignPlayer } from './foreign';
import { growPlayer } from './growth';
import { generateMlbSeason } from './leagueHistory';
import { contractTerms, freeAgentContractYears, withoutMarketFields } from './market';
import type { RosterExit } from './offseason';
import { clamp, random, randomInt } from './random';
import { calcOVR } from './ratings';
import { ensureSpecialLevels, syncSpecialsFromLevels } from './specials';
import type { FreeAgentRank, Player, PlayerParams, Team, TeamKey, Teams } from './types';

const teamKeys = (): TeamKey[] => [...CENTRAL, ...PACIFIC];
const playerOvr = (player: Player): number => calcOVR(player, player.isP ? undefined : player.pos);

const winPctOf = (outcome: SeasonOutcome | undefined, teamKey: TeamKey): number => {
  const standing = outcome?.standings[teamKey];
  return standing && standing.w + standing.l > 0 ? standing.w / (standing.w + standing.l) : 0.5;
};

function withoutPlayers(team: Team, ids: ReadonlySet<string>): Team {
  return {
    ...team,
    pitchers: team.pitchers.filter((player) => !ids.has(player.id)),
    fielders: team.fielders.filter((player) => !ids.has(player.id)),
  };
}

export interface MlbDeparture {
  teamKey: TeamKey;
  player: Player;
  route: 'overseasFreeAgency' | 'posting';
}

function mlbChance(player: Player, route: MlbDeparture['route'], winPct: number): number {
  const balance = FREE_AGENCY_BALANCE;
  const ovr = playerOvr(player);
  if (ovr < balance.mlbMinimumOvr || player.age < balance.mlbMinimumAge) return 0;
  if (player.age > balance.mlbMaximumAge) return 0;
  const base =
    route === 'overseasFreeAgency'
      ? balance.overseasFreeAgencyChance
      : // A contender is slower to let its star go through the posting system.
        balance.postingChance * (winPct < 0.5 ? 1.3 : 0.8);
  const chance =
    (base + (ovr - balance.mlbMinimumOvr) * balance.mlbChancePerOvr) *
    (player.age >= balance.lateCareerAge ? balance.lateCareerMultiplier : 1);
  return clamp(chance, 0, balance.mlbMaximumChance);
}

/** A player leaving for MLB: the record of the exit, the player as MLB has them, and the
 * news of it. */
function departForMlb(
  teamKey: TeamKey,
  player: Player,
  route: MlbDeparture['route'],
  year: number,
  context?: NarrativeEventContext,
): { exit: RosterExit; abroad: Player } {
  context?.emit({
    type: 'transaction',
    id: `transaction:release:${context.year}:${teamKey}:${player.id}`,
    year: context.year,
    date: context.date,
    transactionKind: 'release',
    playerId: player.id,
    playerName: player.name,
    fromTeamKey: teamKey,
    exitReason: 'mlbTransfer',
    terms:
      route === 'posting'
        ? 'ポスティングシステムを利用してMLB球団と契約した。'
        : '海外FA権を行使してMLB球団と契約した。',
  });
  return {
    exit: {
      teamKey,
      playerId: player.id,
      name: player.name,
      age: player.age,
      isPitcher: player.isP,
      ovr: playerOvr(player),
      reason: 'mlbTransfer',
      player,
    },
    abroad: { ...player, tk: 'foreign', abroadSince: year, homeTeam: teamKey },
  };
}

/**
 * The league's stars leaving for MLB: with overseas FA rights once their contract is up,
 * or earlier through the posting system with their club's consent, the club taking the
 * transfer fee into its reserve. `consentWithheldBy` is the club whose consent is the
 * user's to give: its players who want to be posted are returned as `postingRequests` for
 * the user to answer (a winter the CPU runs turns them down, as an unanswered request is).
 * Every candidate's move is drawn all the same, so the draws never depend on that club.
 */
export function resolveMlbDepartures(
  teams: Teams,
  options: { year: number; outcome?: SeasonOutcome; consentWithheldBy?: TeamKey | null },
  context?: NarrativeEventContext,
): {
  teams: Teams;
  exits: RosterExit[];
  departures: MlbDeparture[];
  abroad: Player[];
  postingRequests: MlbDeparture[];
} {
  const next = { ...teams };
  const exits: RosterExit[] = [];
  const departures: MlbDeparture[] = [];
  const abroad: Player[] = [];
  const postingRequests: MlbDeparture[] = [];
  for (const teamKey of teamKeys()) {
    const team = next[teamKey];
    const leaving = new Set<string>();
    let fees = 0;
    for (const player of [...team.pitchers, ...team.fielders]) {
      if (isForeignPlayer(player) || player.mlbSeasons != null) continue;
      const route: MlbDeparture['route'] | null =
        hasOverseasFreeAgency(player) && (player.contractYears ?? 0) <= 0
          ? 'overseasFreeAgency'
          : (player.serviceYears ?? 0) >= FREE_AGENCY_BALANCE.postingMinimumServiceYears
            ? 'posting'
            : null;
      if (!route || random() >= mlbChance(player, route, winPctOf(options.outcome, teamKey)))
        continue;
      if (route === 'posting' && teamKey === options.consentWithheldBy) {
        postingRequests.push({ teamKey, player, route });
        continue;
      }
      leaving.add(player.id);
      departures.push({ teamKey, player, route });
      const departed = departForMlb(teamKey, player, route, options.year, context);
      abroad.push(departed.abroad);
      exits.push(departed.exit);
      // A posted player's MLB club pays his old club the transfer fee (譲渡金), into its
      // reserve, as when the user consents (postPlayerToMlb).
      if (route === 'posting') fees += postingFee(player);
    }
    if (leaving.size) {
      const finance = financeOf(team);
      next[teamKey] = {
        ...withoutPlayers(team, leaving),
        ...(fees > 0 ? { finance: { ...finance, reserve: (finance.reserve ?? 0) + fees } } : {}),
      };
    }
  }
  return { teams: next, exits, departures, abroad, postingRequests };
}

/** The transfer fee (譲渡金) an MLB club pays for a posted player. */
export function postingFee(player: Player): number {
  return roundSalary(
    Math.max(salaryOf(player), marketSalary(player)) * FREE_AGENCY_BALANCE.postingFeeSalaryYears,
  );
}

/**
 * The user's club consents to a posting: the player signs with an MLB club, and the
 * transfer fee goes into the club's reserve (内部留保).
 */
export function postPlayerToMlb(
  teams: Teams,
  teamKey: TeamKey,
  playerId: string,
  year: number,
  context?: NarrativeEventContext,
): { teams: Teams; exit: RosterExit; abroad: Player; fee: number } | null {
  const team = teams[teamKey];
  const player = [...team.pitchers, ...team.fielders].find((entry) => entry.id === playerId);
  if (!player) return null;
  const fee = postingFee(player);
  const departed = departForMlb(teamKey, player, 'posting', year, context);
  const finance = financeOf(team);
  return {
    teams: {
      ...teams,
      [teamKey]: {
        ...withoutPlayers(team, new Set([playerId])),
        finance: { ...finance, reserve: (finance.reserve ?? 0) + fee },
      },
    },
    exit: departed.exit,
    abroad: departed.abroad,
    fee,
  };
}

/** The user's club keeps a player who asked to be posted: the player stays, and opens the
 * next season out of sorts (調子 starts low; see restPlayerOverWinter). */
export function refusePosting(teams: Teams, teamKey: TeamKey, playerId: string): Teams {
  const team = teams[teamKey];
  const sulk = (player: Player): Player =>
    player.id === playerId ? { ...player, postingRefused: true } : player;
  return {
    ...teams,
    [teamKey]: { ...team, pitchers: team.pitchers.map(sulk), fielders: team.fielders.map(sulk) },
  };
}

/**
 * A year in MLB for the league's departed stars: the season they played there
 * (generateMlbSeason, kept in mlbStats), then a winter's development on its playing time as
 * at home. After a couple of seasons the older ones start coming back; a returning player
 * enters the domestic market drawn to the old club, with what MLB left behind
 * (applyMlbExperience). One who stays past their playing days retires there (`retired`).
 */
export function advanceOverseasPlayers(
  overseas: readonly Player[],
  year: number,
): { overseas: Player[]; returning: Player[]; retired: Player[] } {
  const balance = FREE_AGENCY_BALANCE;
  const staying: Player[] = [];
  const returning: Player[] = [];
  const retired: Player[] = [];
  for (const player of overseas) {
    const played = withMlbSeason(player, year);
    const season = played.mlbStats?.find((record) => record.year === year);
    const grown = growPlayer(played, season?.stats);
    const home = grown.homeTeam ? TINFO[grown.homeTeam].press : null;
    if (grown.age > balance.retireAbroadAge) {
      const finished: Player = {
        ...withoutMarketFields(grown),
        tk: grown.homeTeam ?? 'foreign',
        ...(grown.homeTeam ? { homeTeam: grown.homeTeam } : {}),
        mlbRetiredYear: year,
      };
      retired.push(finished);
      continue;
    }
    const yearsAbroad = year - (grown.abroadSince ?? year);
    const chance =
      yearsAbroad < balance.minimumYearsAbroad
        ? 0
        : clamp(
            balance.returnChance +
              Math.max(0, grown.age - balance.returnAge) * balance.returnChancePerYearOfAge,
            0,
            balance.maximumReturnChance,
          );
    if (random() >= chance) {
      staying.push(grown);
      continue;
    }
    const experienced = applyMlbExperience(grown, year);
    returning.push({
      ...experienced,
      mlbSeasons: yearsAbroad,
      tk: 'FA',
      ask: marketSalary(experienced),
      askYears: experienced.age <= 33 ? 2 : 1,
      note: home ? `MLB帰り（元${home}・MLB${yearsAbroad}年）` : `MLB帰り（MLB${yearsAbroad}年）`,
    });
  }
  return { overseas: staying, returning, retired };
}

/** The player with the MLB season `year` on the record: from the season after leaving, once. */
function withMlbSeason(player: Player, year: number): Player {
  if (player.abroadSince == null || year <= player.abroadSince) return player;
  if (player.mlbStats?.some((record) => record.year === year)) return player;
  return {
    ...player,
    mlbStats: [...(player.mlbStats ?? []), generateMlbSeason(player, year, random)],
  };
}

const APPROACH_PARAMETER = { bat: 'dc', pit: 'ctrl' } as const;
const RUST_PARAMETERS = {
  bat: ['cf', 'cb', 'pw'],
  pit: ['vel', 'ctrl', 'nobi'],
} as const satisfies Record<'bat' | 'pit', ReadonlyArray<keyof PlayerParams>>;

/**
 * 7d: what MLB's seasons leave a player with on coming home (MLB_BALANCE.returnEffects): an
 * approach sharpened against the best (選球眼 or コントロール) for each season as a regular in
 * the majors, and 対エース○ or ピンチ◎ after three of them; each season wholly in the minors
 * costs a little of the player's best rating. The changes are kept in `mlbReturn`.
 */
export function applyMlbExperience(player: Player, year: number): Player {
  const effects = MLB_BALANCE.returnEffects;
  const seasons = player.mlbStats ?? [];
  const regularSeasons = seasons.filter(
    (record) => record.level === 'majors' && record.regular,
  ).length;
  const minorSeasons = seasons.filter((record) => record.level === 'minors').length;
  const side = player.isP ? 'pit' : 'bat';
  const params = { ...player.p };
  const changes: Array<{ param: keyof PlayerParams; diff: number }> = [];
  const shift = (param: keyof PlayerParams, diff: number) => {
    const before = Number(params[param] ?? 50);
    const after = clamp(
      before + diff,
      PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.minimumRating,
      PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating,
    );
    if (after === before) return;
    (params as unknown as Record<string, unknown>)[param] = after;
    changes.push({ param, diff: after - before });
  };
  const gain = Math.min(
    effects.maximumApproachGain,
    regularSeasons * effects.approachGainPerRegularSeason,
  );
  if (gain > 0) shift(APPROACH_PARAMETER[side], gain);
  let rust = 0;
  for (let index = 0; index < minorSeasons; index += 1)
    rust += randomInt(effects.rustPerMinorSeason[0], effects.rustPerMinorSeason[1]);
  rust = Math.min(effects.maximumRust, rust);
  if (rust > 0) {
    const best = [...RUST_PARAMETERS[side]].sort(
      (first, second) => Number(params[second] ?? 0) - Number(params[first] ?? 0),
    )[0]!;
    shift(best, -rust);
  }
  let newSpecial: string | undefined;
  let specialLevels = player.specialLevels;
  if (regularSeasons >= effects.seasonsForSpecial) {
    const levels = ensureSpecialLevels(player);
    if (side === 'pit' && levels.px) {
      // Three seasons closing out MLB games leave no room for ピンチ×.
      specialLevels = Object.fromEntries(
        Object.entries(levels).filter(([id]) => id !== 'px'),
      ) as typeof levels;
      newSpecial = 'ピンチ×を克服';
    } else {
      const id = side === 'pit' ? 'po' : 'ace';
      const special = SPECIAL_INDEX[id]!;
      if ((levels[id] ?? 0) < special.tierMax) {
        specialLevels = { ...levels, [id]: (levels[id] ?? 0) + 1 };
        newSpecial = special.n;
      }
    }
  }
  if (!changes.length && !newSpecial) return player;
  // A rating MLB raised is one the player keeps: the ceiling is at least where it now stands.
  const pot = { ...player.pot };
  for (const change of changes)
    if (change.diff > 0)
      (pot as Record<string, unknown>)[change.param] = Math.max(
        Number(pot[change.param] ?? 0),
        Number(params[change.param] ?? 0),
      );
  return syncSpecialsFromLevels({
    ...player,
    p: params,
    pot,
    ...(specialLevels ? { specialLevels } : {}),
    mlbReturn: { year, changes, ...(newSpecial ? { newSpecial } : {}) },
  });
}

/** A/B/C by the player's salary rank among his club's Japanese players. */
function freeAgentRank(team: Team, player: Player): FreeAgentRank {
  const ordered = [...team.pitchers, ...team.fielders]
    .filter((candidate) => !isForeignPlayer(candidate))
    .sort((first, second) => salaryOf(second) - salaryOf(first));
  const place = ordered.findIndex((candidate) => candidate.id === player.id) + 1;
  if (place > 0 && place <= FREE_AGENCY_BALANCE.rankASalaryPlaces) return 'A';
  if (place > 0 && place <= FREE_AGENCY_BALANCE.rankBSalaryPlaces) return 'B';
  return 'C';
}

function declareChance(team: Team, player: Player, winPct: number): number {
  const balance = FREE_AGENCY_BALANCE;
  const ovr = playerOvr(player);
  if (ovr < balance.minimumDeclareOvr) return 0;
  const market = marketSalary(player);
  const underpaid = clamp(
    (market / Math.max(1, salaryOf(player)) - 1) * balance.underpaidDeclareWeight,
    0,
    balance.maximumUnderpaidBonus,
  );
  return clamp(
    balance.baseDeclareChance +
      underpaid +
      (ovr >= balance.starOvr ? balance.starDeclareBonus : 0) +
      (winPct < 0.45 ? balance.losingClubDeclareBonus : 0) +
      (budgetRoom(team) < market ? balance.tightBudgetDeclareBonus : 0) -
      (player.age >= balance.veteranAge ? balance.veteranDeclarePenalty : 0),
    0,
    balance.maximumDeclareChance,
  );
}

/** The player as he enters the market: asking for his market salary over the years his
 * age supports, and remembering the club he left. */
function onMarket(player: Player, teamKey: TeamKey, rank: FreeAgentRank): Player {
  return {
    ...player,
    tk: 'FA',
    faFrom: teamKey,
    faRank: rank,
    ask: marketSalary(player),
    askYears: freeAgentContractYears(player),
    note: `国内FA（${rank}ランク）`,
  };
}

/**
 * Whether a club keeps a player who stays on a multi-year deal (宣言残留の複数年契約): a
 * player worth a regular's place. A rebuilding club ties up only its young players and lets
 * the others test the market (7b).
 */
function offersStayDeal(player: Player, rebuilding: () => boolean): boolean {
  if (playerOvr(player) < FREE_AGENCY_BALANCE.minimumDeclareOvr + 5) return false;
  return player.age <= CLUB_PLAN_BALANCE.youngAge || !rebuilding();
}

/**
 * FA宣言: players holding domestic FA rights whose contract is up decide whether to test
 * the market. Underpaid players, stars, and players on losing or cash-strapped clubs are
 * the likeliest to go. A player who stays and is worth a regular's place usually signs a
 * multi-year deal instead, which keeps the player off the market until it ends
 * (offersStayDeal), at the market's pay, within the 減額制限 of the current salary.
 */
export function declareFreeAgents(
  teams: Teams,
  options: {
    outcome?: SeasonOutcome;
    /** The club the user runs this winter: its players who stay are not extended behind the
     * user's back (the user offers extensions on the contract screen). */
    userTeam?: TeamKey | null;
  } = {},
): { teams: Teams; declared: Player[] } {
  const next = { ...teams };
  const declared: Player[] = [];
  for (const teamKey of teamKeys()) {
    const team = next[teamKey];
    const winPct = winPctOf(options.outcome, teamKey);
    const leaving = new Set<string>();
    const extended = new Map<string, Player>();
    let plan: ReturnType<typeof clubPlanFor> | null = null;
    const rebuilding = () => (plan ??= clubPlanFor(team, options.outcome)).mode === 'rebuild';
    for (const player of [...team.pitchers, ...team.fielders]) {
      if (!hasDomesticFreeAgency(player) || (player.contractYears ?? 0) > 0) continue;
      if (random() < declareChance(team, player, winPct)) {
        leaving.add(player.id);
        declared.push(onMarket(player, teamKey, freeAgentRank(team, player)));
      } else if (
        offersStayDeal(player, rebuilding) &&
        random() < 0.5 &&
        teamKey !== options.userTeam
      ) {
        const years = Math.max(2, Math.min(4, freeAgentContractYears(player)));
        // At the market's pay (which falls past the decline age), within the 減額制限 of the
        // current salary. 7b: before, never below the current salary, so a veteran at the top
        // of the scale kept it two years at a time to the end of a career.
        extended.set(player.id, {
          ...player,
          salary: roundSalary(
            Math.max(renewalFloorSalary(player) ?? 0, marketSalary(player) * 0.95),
          ),
          contractYears: years,
        });
      }
    }
    const extend = (player: Player) => extended.get(player.id) ?? player;
    next[teamKey] = withoutPlayers(
      {
        ...team,
        pitchers: team.pitchers.map(extend),
        fielders: team.fielders.map(extend),
      },
      leaving,
    );
  }
  return { teams: next, declared };
}

/**
 * 宣言残留: a declared free agent nobody signed returns to his club on a one-year deal below
 * his asking price. Other unsigned players (the journeymen pool) simply leave the market.
 */
export function returnUnsignedFreeAgents(
  teams: Teams,
  remaining: Player[],
  context?: NarrativeEventContext,
): { teams: Teams; returned: Player[] } {
  const next = { ...teams };
  const returned: Player[] = [];
  for (const player of remaining) {
    const teamKey = player.faFrom;
    if (!teamKey) continue;
    const rest = withoutMarketFields(player);
    const salary = roundSalary(Math.max(salaryOf(rest), (player.ask ?? 0) * 0.8));
    const back: Player = {
      ...rest,
      tk: teamKey,
      salary,
      contractYears: 1,
      faExercisedAt: player.serviceYears ?? 0,
    };
    const team = next[teamKey];
    next[teamKey] = back.isP
      ? { ...team, pitchers: [...team.pitchers, back] }
      : { ...team, fielders: [...team.fielders, back] };
    returned.push(back);
    context?.emit({
      type: 'transaction',
      id: `transaction:faSigning:${context.year}:${teamKey}:${player.id}`,
      year: context.year,
      date: context.date,
      transactionKind: 'faSigning',
      playerId: player.id,
      playerName: player.name,
      fromTeamKey: teamKey,
      toTeamKey: teamKey,
      terms: contractTerms(salary, 1),
    });
  }
  return { teams: next, returned };
}
