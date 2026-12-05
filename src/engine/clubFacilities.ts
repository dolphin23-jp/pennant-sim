import { CENTRAL, FINANCE_BALANCE, PACIFIC, PLAYER_DEVELOPMENT_BALANCE } from '../data';
import { teamPayroll } from './contracts';
import { clamp, hashSeed, seededRandom, shuffled } from './random';
import type {
  ClubFacilities,
  ClubFacilitiesMap,
  FacilityDepartment,
  Player,
  PlayerParams,
  PostGameEvents,
  Team,
  TeamKey,
  Teams,
} from './types';

export const FACILITY_DEPARTMENTS: readonly FacilityDepartment[] = ['scouting', 'farm', 'medical'];

export const MAX_FACILITY_LEVEL = 5;

export const DEPARTMENT_LABELS: Record<FacilityDepartment, string> = {
  scouting: 'スカウト網・編成調査部',
  farm: '二軍育成・バイオメカニクス施設',
  medical: 'メディカル・コンディショニング部門',
};

export const DEPARTMENT_SHORT_LABELS: Record<FacilityDepartment, string> = {
  scouting: 'スカウト網',
  farm: '二軍施設',
  medical: 'メディカル',
};

export const DEPARTMENT_DESCRIPTIONS: Record<FacilityDepartment, string> = {
  scouting: 'ドラフト候補の個別能力・将来性の測定精度を高め、原石の発掘とハズレ回避を助けます。',
  farm: 'オフシーズンの若手・二軍選手の基礎能力の伸びを底上げし、潜在能力の開花を早めます。',
  medical:
    '負傷発生時の離脱期間（試合数）を短縮し、シーズン終盤の蓄積疲労・故障ダメージを抑えます。',
};

const UPGRADE_COST_BY_CURRENT_LEVEL: Record<number, number> = {
  1: 3000,
  2: 5000,
  3: 8000,
  4: 12000,
};

export function facilityUpgradeCost(currentLevel: number): number | null {
  if (currentLevel >= MAX_FACILITY_LEVEL) return null;
  return UPGRADE_COST_BY_CURRENT_LEVEL[clamp(Math.floor(currentLevel), 1, 4)] ?? null;
}

export function defaultClubFacilities(team: Team): ClubFacilities {
  const pol = team.pol;
  const jitter = hashSeed(`facility-init:${team.key}`);
  const scouting = pol.fa >= 7.2 || (jitter % 5 === 0 && pol.dev >= 6.5) ? 2 : 1;
  const farm = pol.dev >= 7.5 ? 2 : 1;
  const medical = pol.pitF >= 6.8 || (jitter >>> 4) % 5 === 0 ? 2 : 1;
  return { scouting, farm, medical };
}

export function initAllClubFacilities(teams: Teams): ClubFacilitiesMap {
  const map = {} as ClubFacilitiesMap;
  for (const key of [...CENTRAL, ...PACIFIC]) {
    map[key] = defaultClubFacilities(teams[key]);
  }
  return map;
}

export function normalizeClubFacilitiesMap(
  raw: Partial<Record<TeamKey, Partial<ClubFacilities>>> | undefined,
  teams: Teams,
): ClubFacilitiesMap {
  const base = initAllClubFacilities(teams);
  if (!raw) return base;
  for (const key of [...CENTRAL, ...PACIFIC]) {
    const entry = raw[key];
    if (!entry) continue;
    base[key] = {
      scouting: clamp(
        Math.round(Number(entry.scouting ?? base[key].scouting)),
        1,
        MAX_FACILITY_LEVEL,
      ),
      farm: clamp(Math.round(Number(entry.farm ?? base[key].farm)), 1, MAX_FACILITY_LEVEL),
      medical: clamp(Math.round(Number(entry.medical ?? base[key].medical)), 1, MAX_FACILITY_LEVEL),
    };
  }
  return base;
}

/**
 * Effective club scouting power (50..96). Combines the club's organizational DNA with its
 * scouting-network investment level (Lv1..Lv5 -> +0..+24).
 */
export function effectiveScoutingPower(team: Team, facilities?: ClubFacilities): number {
  const dnaHash = (hashSeed(`scout-dna:${team.key}`) % 9) - 4; // -4..+4
  const base = Math.round(54 + (team.pol.dev - 5) * 2.1 + (team.pol.fa - 5) * 1.4 + dnaHash);
  const level = clamp(
    facilities?.scouting ?? defaultClubFacilities(team).scouting,
    1,
    MAX_FACILITY_LEVEL,
  );
  const bonus = (level - 1) * 6;
  return clamp(base + bonus, 50, 96);
}

export function scoutingRankLabel(power: number): {
  rank: 'S' | 'A' | 'B' | 'C';
  label: string;
} {
  if (power >= 86) return { rank: 'S', label: '最高峰の調査網' };
  if (power >= 74) return { rank: 'A', label: '高精度スカウト網' };
  if (power >= 63) return { rank: 'B', label: '標準的な調査体制' };
  return { rank: 'C', label: '少数精鋭・目利き頼み' };
}

export function facilityEffectSummary(dept: FacilityDepartment, level: number): string {
  const lv = clamp(level, 1, MAX_FACILITY_LEVEL);
  if (dept === 'scouting') {
    const bonus = (lv - 1) * 6;
    return `調査精度 +${bonus}pt（評価誤差の縮小・潜在レンジ精密化）`;
  }
  if (dept === 'farm') {
    const pct = (lv - 1) * 5;
    return `若手・二軍の冬季成長ボーナス +${pct}%`;
  }
  const reduction = (lv - 1) * 6;
  return `負傷離脱期間 -${reduction}%軽減`;
}

export function availableFacilityFunds(team: Team): number {
  const finance = team.finance;
  if (!finance) return 0;
  const reserve = Math.max(0, finance.reserve ?? 0);
  const budgetSurplus = Math.max(0, finance.budget - teamPayroll(team));
  return reserve + budgetSurplus;
}

export function canUpgradeFacility(
  team: Team,
  facilities: ClubFacilities,
  dept: FacilityDepartment,
): { ok: boolean; cost: number | null; availableFunds: number; reason?: string } {
  const current = facilities[dept] ?? 1;
  const cost = facilityUpgradeCost(current);
  const availableFunds = availableFacilityFunds(team);
  if (cost === null) {
    return { ok: false, cost: null, availableFunds, reason: '最大レベルに到達しています' };
  }
  if (!team.finance) {
    return { ok: false, cost, availableFunds, reason: '球団資金データがありません' };
  }
  if (availableFunds < cost) {
    return {
      ok: false,
      cost,
      availableFunds,
      reason: `投資余力が不足しています（必要 ${cost.toLocaleString()}万 / 余力 ${availableFunds.toLocaleString()}万）`,
    };
  }
  return { ok: true, cost, availableFunds };
}

export function upgradeClubFacility(
  team: Team,
  facilities: ClubFacilities,
  dept: FacilityDepartment,
): { team: Team; facilities: ClubFacilities; cost: number } | null {
  const check = canUpgradeFacility(team, facilities, dept);
  if (!check.ok || check.cost === null || !team.finance) return null;
  const cost = check.cost;
  const nextTeam = spendFacilityFunds(team, cost);
  const nextFacilities: ClubFacilities = {
    ...facilities,
    [dept]: clamp((facilities[dept] ?? 1) + 1, 1, MAX_FACILITY_LEVEL),
  };
  return { team: nextTeam, facilities: nextFacilities, cost };
}

/**
 * What one department costs to keep running for a year at each level (万円). A level-1
 * department is the club's baseline and costs nothing extra; each level above it costs
 * more to keep than the last, so a club holds the top levels only while its money lasts.
 */
export const FACILITY_UPKEEP_BY_LEVEL: Readonly<Record<number, number>> = {
  1: 0,
  2: 600,
  3: 1500,
  4: 2800,
  5: 4500,
};

export function departmentUpkeep(level: number): number {
  return FACILITY_UPKEEP_BY_LEVEL[clamp(Math.floor(level), 1, MAX_FACILITY_LEVEL)] ?? 0;
}

/** The club's yearly facility upkeep (万円), all three departments together. */
export function facilityUpkeep(facilities: ClubFacilities): number {
  return FACILITY_DEPARTMENTS.reduce(
    (total, dept) => total + departmentUpkeep(facilities[dept]),
    0,
  );
}

export interface FacilityUpkeepRecord {
  teamKey: TeamKey;
  /** The upkeep the club paid this winter (万円), after any downgrade. */
  paid: number;
  /** Departments the club could not keep up, each down one level per step. */
  downgraded: Array<{ dept: FacilityDepartment; from: number; to: number }>;
}

/** Take an amount from the reserve first, then from the operating budget (a one-off cost
 * there: see TeamFinance.spentFromBudget). */
function spendFacilityFunds(team: Team, amount: number): Team {
  if (!team.finance || amount <= 0) return team;
  const reserve = Math.max(0, team.finance.reserve ?? 0);
  const fromReserve = Math.min(reserve, amount);
  const fromBudget = Math.min(Math.max(0, team.finance.budget), amount - fromReserve);
  return {
    ...team,
    finance: {
      ...team.finance,
      reserve: reserve - fromReserve,
      budget: team.finance.budget - fromBudget,
      spentFromBudget: (team.finance.spentFromBudget ?? 0) + fromBudget,
    },
  };
}

/**
 * What a club can put toward its upkeep: the reserve, the budget left over after payroll,
 * and the small overspend a club is allowed to complete a signing (the shortfall comes out
 * of the operating budget).
 */
export function upkeepFunds(team: Team): number {
  if (!team.finance) return 0;
  return availableFacilityFunds(team) + team.finance.budget * FINANCE_BALANCE.overspendAllowance;
}

/**
 * Every club pays its facilities' upkeep each winter, from the reserve and then the
 * operating budget. A club that cannot pay (see upkeepFunds) lets its dearest department
 * slip a level (the highest; scouting, farm, medical in that order on a tie) until it can.
 */
export function payFacilityUpkeep(
  teams: Teams,
  facilitiesMap: ClubFacilitiesMap,
): { teams: Teams; facilitiesMap: ClubFacilitiesMap; records: FacilityUpkeepRecord[] } {
  let nextTeams: Teams = teams;
  const nextMap: ClubFacilitiesMap = { ...facilitiesMap };
  const records: FacilityUpkeepRecord[] = [];
  for (const key of [...CENTRAL, ...PACIFIC]) {
    const team = nextTeams[key];
    if (!team?.finance) continue;
    let facilities = nextMap[key] ?? defaultClubFacilities(team);
    const funds = upkeepFunds(team);
    const downgraded: FacilityUpkeepRecord['downgraded'] = [];
    while (facilityUpkeep(facilities) > funds) {
      const dept = FACILITY_DEPARTMENTS.reduce((best, candidate) =>
        facilities[candidate] > facilities[best] ? candidate : best,
      );
      const from = facilities[dept];
      if (from <= 1) break;
      facilities = { ...facilities, [dept]: from - 1 };
      downgraded.push({ dept, from, to: from - 1 });
    }
    const paid = facilityUpkeep(facilities);
    nextMap[key] = facilities;
    if (paid > 0) nextTeams = { ...nextTeams, [key]: spendFacilityFunds(team, paid) };
    if (paid > 0 || downgraded.length) records.push({ teamKey: key, paid, downgraded });
  }
  return { teams: nextTeams, facilitiesMap: nextMap, records };
}

/** Upkeep the next level would add to the club's yearly bill. */
export function upkeepIncreaseOfUpgrade(currentLevel: number): number {
  if (currentLevel >= MAX_FACILITY_LEVEL) return 0;
  return departmentUpkeep(currentLevel + 1) - departmentUpkeep(currentLevel);
}

/**
 * CPU clubs with ample carryover reserve invest in at most one facility upgrade per winter,
 * keeping enough back for the next two years of the higher upkeep.
 * Uses an isolated deterministic PRNG so main simulation RNG is untouched.
 */
export function cpuAutoUpgradeFacilities(
  teams: Teams,
  facilitiesMap: ClubFacilitiesMap,
  playerTeam: TeamKey | null,
  year: number,
  /** Salts the draw so each save's clubs invest on their own, not in lockstep. */
  worldId = '',
): { teams: Teams; facilitiesMap: ClubFacilitiesMap } {
  let nextTeams: Teams = { ...teams };
  const nextMap: ClubFacilitiesMap = { ...facilitiesMap };
  for (const key of [...CENTRAL, ...PACIFIC]) {
    if (key === playerTeam) continue;
    const team = nextTeams[key];
    const current = nextMap[key] ?? defaultClubFacilities(team);
    const reserve = team.finance?.reserve ?? 0;
    const rng = seededRandom(
      hashSeed(`cpu-facility:${worldId ? `${worldId}:` : ''}${year}:${key}`),
    );
    const candidates = FACILITY_DEPARTMENTS.filter((dept) => {
      const cost = facilityUpgradeCost(current[dept]);
      if (cost === null) return false;
      const upkeepAfter = facilityUpkeep({ ...current, [dept]: current[dept] + 1 });
      return reserve >= cost + Math.max(3500, upkeepAfter * 2);
    });
    if (!candidates.length || rng() > 0.55) continue;
    const chosen = candidates[Math.floor(rng() * candidates.length)]!;
    const upgraded = upgradeClubFacility(team, current, chosen);
    if (upgraded) {
      nextTeams = { ...nextTeams, [key]: upgraded.team };
      nextMap[key] = upgraded.facilities;
    }
  }
  return { teams: nextTeams, facilitiesMap: nextMap };
}

function boostYoungPlayerFromFarm(
  player: Player,
  farmLevel: number,
  year: number,
  teamKey: TeamKey,
): Player {
  if (farmLevel <= 1) return player;
  const isTarget = player.age <= 24 || player.activeRoster === false;
  if (!isTarget) return player;
  const rng = seededRandom(hashSeed(`farm-bonus:${year}:${teamKey}:${player.id}`));
  const triggerChance = Math.min(0.85, (farmLevel - 1) * 0.2);
  if (rng() >= triggerChance) return player;

  const keys: Array<Exclude<keyof PlayerParams, 'pitches'>> = player.isP
    ? ['vel', 'ctrl', 'stam', 'nobi', 'fld']
    : ['cf', 'cb', 'pw', 'dc', 'sp', 'df', 'arm'];
  const growable = keys.filter((k) => {
    const cur = Number(player.p[k] ?? 0);
    const pot = Number(player.pot[k] ?? cur);
    return pot > cur;
  });
  if (!growable.length) return player;

  const count = farmLevel >= 4 && growable.length >= 2 && rng() < 0.5 ? 2 : 1;
  const nextP = { ...player.p };
  const maxRating = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
  const picked = shuffled(growable, rng).slice(0, count);
  for (const param of picked) {
    const cur = Number(nextP[param] ?? 0);
    const pot = Number(player.pot[param] ?? cur);
    const gain = farmLevel >= 5 && rng() < 0.45 ? 2 : 1;
    nextP[param] = Math.min(maxRating, pot, cur + gain);
  }
  return { ...player, p: nextP };
}

/**
 * Offseason bonus from farm facility levels (Lv2..Lv5) applied to young/二軍 players.
 */
export function applyFarmFacilityOffseasonBonus(
  teams: Teams,
  facilitiesMap: ClubFacilitiesMap,
  year: number,
): Teams {
  const nextTeams = { ...teams };
  for (const key of [...CENTRAL, ...PACIFIC]) {
    const farmLevel = facilitiesMap[key]?.farm ?? 1;
    if (farmLevel <= 1) continue;
    const team = nextTeams[key];
    nextTeams[key] = {
      ...team,
      pitchers: team.pitchers.map((p) => boostYoungPlayerFromFarm(p, farmLevel, year, key)),
      fielders: team.fielders.map((f) => boostYoungPlayerFromFarm(f, farmLevel, year, key)),
    };
  }
  return nextTeams;
}

/**
 * Medical department mitigation: shortens newly incurred injury durations by up to 24% (Lv5).
 */
export function applyMedicalInjuryMitigation(
  events: PostGameEvents,
  teams: Teams,
  facilitiesMap?: ClubFacilitiesMap,
): { events: PostGameEvents; teams: Teams } {
  if (!facilitiesMap || !events.injuries.length) return { events, teams };
  let mutatedTeams = false;
  const nextTeams: Teams = { ...teams };
  const nextInjuries = events.injuries.map((inj) => {
    const medLevel = facilitiesMap[inj.teamKey]?.medical ?? 1;
    if (medLevel <= 1 || inj.days <= 1) return inj;
    const factor = 1 - (medLevel - 1) * 0.06;
    const reducedDays = Math.max(1, Math.round(inj.days * factor));
    if (reducedDays === inj.days) return inj;
    const club = nextTeams[inj.teamKey];
    if (club) {
      mutatedTeams = true;
      const patchRoster = (list: Player[]) =>
        list.map((p) => (p.id === inj.playerId ? { ...p, injuryDays: reducedDays } : p));
      nextTeams[inj.teamKey] = {
        ...club,
        pitchers: patchRoster(club.pitchers),
        fielders: patchRoster(club.fielders),
      };
    }
    return { ...inj, days: reducedDays };
  });
  return {
    events: mutatedTeams ? { ...events, injuries: nextInjuries } : events,
    teams: mutatedTeams ? nextTeams : teams,
  };
}
