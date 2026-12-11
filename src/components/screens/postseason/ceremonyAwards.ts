import { CENTRAL } from '../../../data';
import {
  SEASON_HONOR_LABEL,
  SEASON_TITLE_DEFINITIONS,
  type AwardLeague,
  type SeasonHonorId,
  type SeasonHonorRecord,
  type SeasonTitleId,
  type SeasonTitleRecord,
  type TeamKey,
} from '../../../engine';

/**
 * The six trophies of trophy-atlas.webp, by their cell from the left: a gold cup, a gold ball
 * on a column, a silver star on crystal, a gold glove, a crystal obelisk under a gold ball and
 * a gold hand gripping a ball.
 */
export const TROPHY = {
  cup: 0,
  column: 1,
  star: 2,
  glove: 3,
  obelisk: 4,
  hand: 5,
} as const;

export type TrophyCell = (typeof TROPHY)[keyof typeof TROPHY];

/** The cup for the MVPs, the star for the new and the best, the glove for fielding, the
 * column for the batting crown and the hand for the pitchers' highest honours. */
const HONOR_TROPHY: Record<SeasonHonorId, TrophyCell> = {
  mvp: TROPHY.cup,
  japanSeriesMvp: TROPHY.cup,
  climaxMvp: TROPHY.cup,
  rookieOfYear: TROPHY.star,
  bestNine: TROPHY.star,
  goldenGlove: TROPHY.glove,
  tripleCrown: TROPHY.column,
  pitchingTripleCrown: TROPHY.hand,
  sawamura: TROPHY.hand,
};

export function honorTrophy(honorId: SeasonHonorId): TrophyCell {
  return HONOR_TROPHY[honorId];
}

/** A batting title gets the gold ball on its column, a pitching title the crystal obelisk. */
export function titleTrophy(titleId: SeasonTitleId): TrophyCell {
  const definition = SEASON_TITLE_DEFINITIONS.find((candidate) => candidate.id === titleId);
  return definition?.kind === 'pit' ? TROPHY.obelisk : TROPHY.column;
}

/** The figure a title was won with, in words: 「35本塁打」 rather than a bare 35. */
const TITLE_FIGURE: Record<SeasonTitleId, (value: string) => string> = {
  battingAverage: (value) => `打率${value}`,
  hits: (value) => `${value}安打`,
  homeRuns: (value) => `${value}本塁打`,
  runsBattedIn: (value) => `${value}打点`,
  stolenBases: (value) => `${value}盗塁`,
  earnedRunAverage: (value) => `防御率${value}`,
  wins: (value) => `${value}勝`,
  strikeouts: (value) => `${value}奪三振`,
  saves: (value) => `${value}セーブ`,
  holds: (value) => `${value}HP`,
};

export function titleFigure(record: Pick<SeasonTitleRecord, 'titleId' | 'displayValue'>): string {
  return TITLE_FIGURE[record.titleId](record.displayValue);
}

/** A league's own awards, or the two chosen from both leagues (沢村賞, 日本シリーズMVP). */
export type CeremonySection = AwardLeague | 'npb';

export const CEREMONY_SECTION_LABEL: Record<CeremonySection, string> = {
  central: 'セ・リーグ',
  pacific: 'パ・リーグ',
  npb: 'NPB',
};

/** Within a league: the MVP first, then the rookie, the crowns and the CS MVP, then the
 * Best Nine and the Golden Gloves; the statistical titles follow. */
const LEAGUE_HONOR_ORDER: readonly SeasonHonorId[] = [
  'mvp',
  'rookieOfYear',
  'tripleCrown',
  'pitchingTripleCrown',
  'climaxMvp',
  'bestNine',
  'goldenGlove',
];

/** Chosen from both leagues, so they close the ceremony on their own. */
const NPB_HONOR_ORDER: readonly SeasonHonorId[] = ['sawamura', 'japanSeriesMvp'];

/** The honours that get the fanfare; every other award gets the chime. */
const MAJOR_HONORS: ReadonlySet<SeasonHonorId> = new Set<SeasonHonorId>([
  'mvp',
  'tripleCrown',
  'pitchingTripleCrown',
  'sawamura',
  'japanSeriesMvp',
]);

/** The honours given to a whole team of players, one per position. */
const ROSTER_HONORS: ReadonlySet<SeasonHonorId> = new Set<SeasonHonorId>([
  'bestNine',
  'goldenGlove',
]);

const POSITION_ORDER = [
  '投手',
  '捕手',
  '一塁手',
  '二塁手',
  '三塁手',
  '遊撃手',
  '外野手',
  '指名打者',
];

/** Best Nine and Golden Glove winners in scorecard order, pitcher first. */
export function sortByPosition<T extends { position?: string }>(records: readonly T[]): T[] {
  const rank = (position: string | undefined) => {
    const index = POSITION_ORDER.indexOf(position ?? '');
    return index === -1 ? 99 : index;
  };
  return [...records].sort((first, second) => rank(first.position) - rank(second.position));
}

export interface CeremonyWinner {
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  /** The line under the name: the honour's summary or the title's figure. */
  detail: string;
  /** Best Nine and Golden Glove only. */
  position?: string;
}

export interface CeremonyAward {
  key: string;
  section: CeremonySection;
  /** Over the award's name: the league, or what an award from both leagues is for. */
  eyebrow: string;
  label: string;
  trophy: TrophyCell;
  /** The MVP-class honours, announced with the fanfare. */
  major: boolean;
  /** 'roster' for the Best Nine and the Golden Gloves, read as a list of positions. */
  layout: 'single' | 'roster';
  winners: CeremonyWinner[];
}

export function leagueOfTeam(teamKey: TeamKey): AwardLeague {
  return CENTRAL.includes(teamKey) ? 'central' : 'pacific';
}

/** The order the sections are called in: the user's league, the other one, then NPB. */
export function ceremonySectionOrder(ownTeam: TeamKey | null | undefined): CeremonySection[] {
  const first = ownTeam ? leagueOfTeam(ownTeam) : 'central';
  return [first, first === 'central' ? 'pacific' : 'central', 'npb'];
}

/** One winner per player (and position), in case a record arrives twice. */
function distinctWinners(winners: CeremonyWinner[]): CeremonyWinner[] {
  const seen = new Set<string>();
  return winners.filter((winner) => {
    const key = `${winner.position ?? ''}:${winner.playerId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function honorAward(
  section: CeremonySection,
  honorId: SeasonHonorId,
  records: readonly SeasonHonorRecord[],
): CeremonyAward | null {
  if (!records.length) return null;
  const roster = ROSTER_HONORS.has(honorId);
  const ordered = roster ? sortByPosition(records) : records;
  return {
    key: `${section}:honor:${honorId}`,
    section,
    eyebrow:
      honorId === 'japanSeriesMvp'
        ? '日本シリーズ'
        : honorId === 'sawamura'
          ? '両リーグから選考'
          : CEREMONY_SECTION_LABEL[section],
    label: SEASON_HONOR_LABEL[honorId],
    trophy: honorTrophy(honorId),
    major: MAJOR_HONORS.has(honorId),
    layout: roster ? 'roster' : 'single',
    winners: distinctWinners(
      ordered.map((record) => ({
        playerId: record.playerId,
        playerName: record.playerName,
        teamKey: record.teamKey,
        detail: record.summary,
        ...(record.position ? { position: record.position } : {}),
      })),
    ),
  };
}

function titleAward(
  league: AwardLeague,
  titleId: SeasonTitleId,
  records: readonly SeasonTitleRecord[],
): CeremonyAward | null {
  const first = records[0];
  if (!first) return null;
  return {
    key: `${league}:title:${titleId}`,
    section: league,
    eyebrow: CEREMONY_SECTION_LABEL[league],
    label: first.titleLabel,
    trophy: titleTrophy(titleId),
    major: false,
    layout: 'single',
    winners: distinctWinners(
      records.map((record) => ({
        playerId: record.playerId,
        playerName: record.playerName,
        teamKey: record.teamKey,
        detail: titleFigure(record),
      })),
    ),
  };
}

/**
 * The season's awards in the order the ceremony hands them out, one award per step (players
 * tied for a title share theirs): the user's league first, its honours from the MVP down and
 * then its titles, the other league the same way, and last the two awards chosen from both
 * leagues. Only what the season recorded: an honour nobody won is not called.
 */
export function buildCeremonyAwards({
  titles,
  honors,
  ownTeam,
}: {
  titles: readonly SeasonTitleRecord[];
  honors: readonly SeasonHonorRecord[];
  ownTeam?: TeamKey | null;
}): CeremonyAward[] {
  const awards: CeremonyAward[] = [];
  for (const section of ceremonySectionOrder(ownTeam)) {
    if (section === 'npb') {
      for (const honorId of NPB_HONOR_ORDER) {
        const award = honorAward(
          section,
          honorId,
          honors.filter((record) => record.honorId === honorId),
        );
        if (award) awards.push(award);
      }
      continue;
    }
    for (const honorId of LEAGUE_HONOR_ORDER) {
      const award = honorAward(
        section,
        honorId,
        honors.filter((record) => record.honorId === honorId && record.league === section),
      );
      if (award) awards.push(award);
    }
    for (const definition of SEASON_TITLE_DEFINITIONS) {
      const award = titleAward(
        section,
        definition.id,
        titles.filter((record) => record.titleId === definition.id && record.league === section),
      );
      if (award) awards.push(award);
    }
  }
  return awards;
}

/** The fanfare for the MVP-class honours, the chime for the rest. */
export function ceremonyCue(award: Pick<CeremonyAward, 'major'>): 'fanfare' | 'chime' {
  return award.major ? 'fanfare' : 'chime';
}

/** How long one award stays before the next is called. */
export const CEREMONY_STEP_MS = 2400;
/** The longest any award stays: a full Best Nine. */
export const CEREMONY_STEP_MAX_MS = 4200;

/** Long enough to read: a little longer for every further name. */
export function ceremonyStepMs(award: Pick<CeremonyAward, 'winners'>): number {
  const extra = Math.max(0, award.winners.length - 1) * 200;
  return Math.min(CEREMONY_STEP_MAX_MS, CEREMONY_STEP_MS + extra);
}

/** The names under a trophy in the closing line-up: up to three, then a count. */
export function ceremonyWinnersLine(award: Pick<CeremonyAward, 'winners'>): string {
  if (award.winners.length > 3) return `${award.winners.length}名`;
  return award.winners.map((winner) => winner.playerName).join('・');
}

/** The closing line-up: the awards on one shelf per section, in the order they were called. */
export function ceremonyShelves(
  awards: readonly CeremonyAward[],
): Array<{ section: CeremonySection; label: string; awards: CeremonyAward[] }> {
  const shelves: Array<{ section: CeremonySection; label: string; awards: CeremonyAward[] }> = [];
  for (const award of awards) {
    const shelf = shelves.find((candidate) => candidate.section === award.section);
    if (shelf) shelf.awards.push(award);
    else
      shelves.push({
        section: award.section,
        label: CEREMONY_SECTION_LABEL[award.section],
        awards: [award],
      });
  }
  return shelves;
}
