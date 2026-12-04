/** The clubs, the user's club plans and the manager's career, as a save holds them. */
import { CENTRAL, PACIFIC, TINFO } from '../../../data';
import {
  ensureCatcherAttributes,
  ensureSpecialLevels,
  isDifficulty,
  normalizeClubFacilitiesMap,
  syncSpecialsFromLevels,
  withTeamContractDefaults,
} from '../../../engine';
import type {
  ClubCoachingStaff,
  ClubFacilities,
  ClubFacilitiesMap,
  CoachAppointment,
  CoachRole,
  ManagerRecord,
  ManagerSeason,
  ManagerTenure,
  MidTermGoal,
  MidTermGoalKind,
  TeamKey,
  Teams,
} from '../../../engine';
import { migrateClubChoices } from '../../clubChoicesMigration';
import type { TradeInquiryLog } from '../../tradeProposal';
import { createEmptyRotations, teamKeys, type PitcherPlan } from '../types';
import { isRecord, isValidTeamKey } from './shapes';

export function migrateTeamsSpecialSchema(teams: Teams | null | undefined): Teams | null {
  if (!teams) return null;
  const migrated = { ...teams };
  // Saves from before salaries and FA rights get estimated contracts and a budget.
  const needsContracts = teamKeys.some((teamKey) => teams[teamKey] && !teams[teamKey].finance);
  for (const teamKey of teamKeys) {
    const team = migrated[teamKey];
    if (!team) continue;
    migrated[teamKey] = {
      ...team,
      park: team.park ?? TINFO[teamKey].park,
      pitchers: (team.pitchers ?? []).map((player) =>
        migrateClubChoices(
          syncSpecialsFromLevels({ ...player, specialLevels: ensureSpecialLevels(player) }),
        ),
      ),
      fielders: (team.fielders ?? []).map((player) =>
        migrateClubChoices(
          ensureCatcherAttributes(
            syncSpecialsFromLevels({ ...player, specialLevels: ensureSpecialLevels(player) }),
          ),
        ),
      ),
    };
  }
  return needsContracts ? withTeamContractDefaults(migrated) : migrated;
}

export const migratePitcherPlan = (plan: PitcherPlan | undefined): PitcherPlan => ({
  rotationOrder: Array.isArray(plan?.rotationOrder)
    ? plan.rotationOrder.filter((id): id is string => typeof id === 'string')
    : [],
  closerPriority: Array.isArray(plan?.closerPriority)
    ? plan.closerPriority.filter((id): id is string => typeof id === 'string')
    : [],
});

export function migrateRotations(value: unknown): Record<TeamKey, number> {
  const rotations = createEmptyRotations();
  if (!value || typeof value !== 'object') return rotations;
  const raw = value as Record<string, unknown>;
  for (const teamKey of teamKeys) {
    const candidate = raw[teamKey];
    if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 0) {
      rotations[teamKey] = candidate;
    }
  }
  return rotations;
}

const GRADES = ['S', 'A', 'B', 'C', 'D'];

const MID_TERM_KINDS: readonly MidTermGoalKind[] = [
  'climax',
  'pennant',
  'japanSeries',
  'homegrownCore',
  'youthCore',
];

export function migrateManager(value: unknown): ManagerRecord | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<ManagerRecord>;
  if (typeof raw.trust !== 'number' || !Number.isFinite(raw.trust)) return undefined;
  const expectation =
    raw.expectation &&
    typeof raw.expectation.year === 'number' &&
    typeof raw.expectation.targetRank === 'number' &&
    typeof raw.expectation.label === 'string'
      ? raw.expectation
      : null;
  const history = Array.isArray(raw.history)
    ? raw.history.filter(
        (season: ManagerSeason) =>
          season &&
          typeof season.year === 'number' &&
          typeof season.finalRank === 'number' &&
          GRADES.includes(season.grade),
      )
    : [];
  const isClub = (key: unknown): key is TeamKey =>
    typeof key === 'string' && (CENTRAL as readonly string[]).concat(PACIFIC).includes(key);
  const tenures = Array.isArray(raw.tenures)
    ? raw.tenures.filter(
        (tenure: ManagerTenure) =>
          tenure &&
          isClub(tenure.teamKey) &&
          typeof tenure.fromYear === 'number' &&
          (tenure.toYear === undefined || typeof tenure.toYear === 'number'),
      )
    : [];
  const dismissal =
    raw.dismissal &&
    typeof raw.dismissal.year === 'number' &&
    isClub(raw.dismissal.teamKey) &&
    Array.isArray(raw.dismissal.offers)
      ? { ...raw.dismissal, offers: raw.dismissal.offers.filter(isClub) }
      : null;
  const isPlan = (plan: unknown): plan is MidTermGoal => {
    const candidate = plan as Partial<MidTermGoal> | null;
    return Boolean(
      candidate &&
      MID_TERM_KINDS.includes(candidate.kind as MidTermGoalKind) &&
      isClub(candidate.teamKey) &&
      typeof candidate.fromYear === 'number' &&
      typeof candidate.toYear === 'number',
    );
  };
  const midTermHistory = Array.isArray(raw.midTermHistory) ? raw.midTermHistory.filter(isPlan) : [];
  return {
    trust: Math.max(0, Math.min(100, raw.trust)),
    expectation,
    history,
    ...(isDifficulty(raw.difficulty) ? { difficulty: raw.difficulty } : {}),
    ...(tenures.length ? { tenures } : {}),
    ...(dismissal && dismissal.offers.length ? { dismissal } : {}),
    ...(isPlan(raw.midTerm) ? { midTerm: raw.midTerm } : {}),
    ...(midTermHistory.length ? { midTermHistory } : {}),
    ...(typeof raw.difficultyChangedYear === 'number'
      ? { difficultyChangedYear: raw.difficultyChangedYear }
      : {}),
  };
}

const VALID_COACH_ROLES = new Set<CoachRole>(['batting', 'pitching', 'farm']);

export function migrateCoachingStaff(value: unknown): ClubCoachingStaff | undefined {
  if (!isRecord(value)) return undefined;
  const out: ClubCoachingStaff = {};
  for (const role of ['batting', 'pitching', 'farm'] as CoachRole[]) {
    const raw = value[role];
    if (!isRecord(raw)) continue;
    if (
      VALID_COACH_ROLES.has(raw.role as CoachRole) &&
      typeof raw.playerId === 'string' &&
      typeof raw.name === 'string' &&
      typeof raw.appointedYear === 'number' &&
      typeof raw.specialtyLabel === 'string' &&
      Array.isArray(raw.focusParams) &&
      typeof raw.description === 'string'
    ) {
      out[role] = {
        role,
        playerId: raw.playerId,
        name: raw.name,
        appointedYear: raw.appointedYear,
        ...(typeof raw.formerJerseyNumber === 'number'
          ? { formerJerseyNumber: raw.formerJerseyNumber }
          : {}),
        specialtyLabel: raw.specialtyLabel,
        focusParams: raw.focusParams as CoachAppointment['focusParams'],
        boostLevel:
          raw.boostLevel === 3 || raw.boostLevel === 2 || raw.boostLevel === 1 ? raw.boostLevel : 2,
        description: raw.description,
      };
    }
  }
  return Object.keys(out).length ? out : undefined;
}

export function migrateClubFacilities(value: unknown, teams: Teams): ClubFacilitiesMap | undefined {
  if (!isRecord(value)) return undefined;
  const raw = value as Partial<Record<TeamKey, Partial<ClubFacilities>>>;
  return normalizeClubFacilitiesMap(raw, teams);
}

/** The day's trade inquiries; anything unreadable starts the day over. */
export function migrateTradeInquiries(value: unknown): { tradeInquiries?: TradeInquiryLog } {
  if (!isRecord(value) || typeof value.day !== 'string' || !isRecord(value.counts)) return {};
  const counts: TradeInquiryLog['counts'] = {};
  for (const [teamKey, count] of Object.entries(value.counts))
    if (
      isValidTeamKey(teamKey) &&
      typeof count === 'number' &&
      Number.isInteger(count) &&
      count > 0
    )
      counts[teamKey] = count;
  const asked = Array.isArray(value.asked)
    ? value.asked.filter((id: unknown): id is string => typeof id === 'string')
    : [];
  return { tradeInquiries: { day: value.day, counts, asked } };
}
