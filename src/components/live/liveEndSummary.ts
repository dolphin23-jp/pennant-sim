import { TINFO } from '../../data';
import { calcStandings } from '../../engine/season';
import type {
  BatterLine,
  GameBoxScore,
  GameSummary,
  PitcherLine,
  ScheduleGame,
  TeamKey,
} from '../../engine';
import { isRunningPlay, liveTeam, type LiveGame } from './liveTimeline';

/**
 * What the live viewer's end panel says once the replay reaches the last out: the result,
 * the winning, losing and save pitchers, who stood out, and where the user's club stands
 * after the game. Everything is read from the recorded game; nothing is played again.
 */
export type GameOutcome = 'win' | 'loss' | 'tie';

export interface EndDecision {
  label: '勝' | '敗' | 'S';
  name: string;
  /** His season after the game, as the box score words it: 「3勝1敗、防御率2.10」. */
  detail: string | null;
}

export interface EndPerformer {
  playerId: string;
  name: string;
  team: TeamKey;
  /** 「4打数3安打 5号本塁打 3打点」 or 「8回 1失点 9奪三振」. */
  line: string;
}

export interface EndRecord {
  team: TeamKey;
  w: number;
  l: number;
  d: number;
  rank: number | null;
  /** The rank before this game, for 「3位→2位」. */
  rankBefore: number | null;
  /** Games behind the leader ('-' for the leader). */
  gb: string | null;
}

export interface EndSummary {
  final: { away: number; home: number };
  /** How it went for the user's club, when it played. */
  outcome: GameOutcome | null;
  /** 「サヨナラ」「延長10回」「中日完封」. */
  notes: string[];
  /** No-hitters, perfect games and cycles, as the box score words them. */
  feats: string[];
  decisions: EndDecision[];
  performers: EndPerformer[];
  record: EndRecord | null;
}

/** 「5/14 @ 巨人」 as the game bar words the next game. */
export function matchupText(next: ScheduleGame, team: TeamKey): string {
  const date = next.date.slice(5).replace('-', '/');
  return next.homeKey === team
    ? `${date} vs ${TINFO[next.awayKey].ab}`
    : `${date} @ ${TINFO[next.homeKey].ab}`;
}

export function outcomeFor(
  final: { away: number; home: number },
  game: Pick<LiveGame, 'awayKey' | 'homeKey'>,
  team: TeamKey | null,
): GameOutcome | null {
  if (!team || (team !== game.awayKey && team !== game.homeKey)) return null;
  const own = team === game.homeKey ? final.home : final.away;
  const other = team === game.homeKey ? final.away : final.home;
  return own > other ? 'win' : own < other ? 'loss' : 'tie';
}

function notesFor(game: LiveGame): string[] {
  const last = game.frames.at(-1);
  if (!last) return [];
  const notes: string[] = [];
  if (last.moments.includes('walkoff')) notes.push('サヨナラ');
  if (last.inning > 9) notes.push(`延長${last.inning}回`);
  const { away, home } = game.final;
  if (away === home) notes.push('引き分け');
  else if (Math.min(away, home) === 0)
    notes.push(`${liveTeam(game, away > home ? game.awayKey : game.homeKey).ab}完封`);
  return notes;
}

/** 「勝：井上 和也（3勝1敗、防御率2.10）」 into its name and season line. */
export function decisionFromText(label: EndDecision['label'], text: string | null) {
  if (!text) return null;
  const body = text.replace(/^[^：]*：/, '').trim();
  const match = body.match(/^(.*?)（(.*)）$/);
  return match
    ? { label, name: match[1]!.trim(), detail: match[2]!.trim() }
    : { label, name: body, detail: null };
}

function decisionsFor(summary: GameSummary | null): EndDecision[] {
  if (!summary) return [];
  return [
    decisionFromText('勝', summary.decisions.winnerText),
    decisionFromText('敗', summary.decisions.loserText),
    decisionFromText('S', summary.decisions.saveText),
  ].filter((decision): decision is EndDecision => Boolean(decision));
}

const FEAT_EVENTS = new Set(['perfectGame', 'noHitter', 'combinedNoHitter', 'cycle']);

export const inningsPitched = (outs: number) =>
  `${Math.floor(outs / 3)}回${outs % 3 ? `${outs % 3}/3` : ''}`;

// Box scores from older saves lack some of the newer columns.
const count = (value: number | undefined) => (Number.isFinite(value) ? value! : 0);

function batterText(line: BatterLine): string {
  const parts = [`${line.ab}打数${line.h}安打`];
  if (line.hr === 1)
    parts.push(Number.isFinite(line.seasonHrAfter) ? `${line.seasonHrAfter}号本塁打` : '本塁打');
  else if (line.hr > 1) parts.push(`${line.hr}本塁打`);
  if (line.rbi) parts.push(`${line.rbi}打点`);
  if (count(line.sb)) parts.push(`${line.sb}盗塁`);
  return parts.join(' ');
}

function pitcherText(line: PitcherLine): string {
  const runs = Number.isFinite(line.r) ? line.r : line.er;
  const parts = [inningsPitched(line.ip3), runs ? `${runs}失点` : '無失点'];
  if (count(line.k)) parts.push(`${line.k}奪三振`);
  return parts.join(' ');
}

const batterScore = (line: BatterLine) =>
  line.h +
  0.5 * count(line.d) +
  count(line.t) +
  2 * line.hr +
  0.8 * line.rbi +
  0.3 * count(line.r) +
  0.25 * (count(line.bb) + count(line.hbp)) +
  0.3 * count(line.sb);

const pitcherScore = (line: PitcherLine) =>
  0.6 * (line.ip3 / 3) + 0.3 * count(line.k) - 1.2 * line.er + (line.decision === 'W' ? 1 : 0);

/** Up to three who stood out: batters with two hits, a home run or two RBIs, a starter with
 * a quality start or eight strikeouts, and whoever ended it with a walk-off; the winners
 * first. With nobody like that, the winners' best batter. */
export function topPerformers(box: GameBoxScore, winner: TeamKey | null): EndPerformer[] {
  const walkoff = (box.notableEvents ?? []).find(
    (event) => event.type === 'walkoff' || event.type === 'walkoffHr',
  )?.playerId;
  const bonus = (team: TeamKey, playerId: string) =>
    (team === winner ? 1.5 : 0) + (playerId === walkoff ? 4 : 0);
  const batters = box.batterLines
    .filter((line) => line.h >= 2 || line.hr > 0 || line.rbi >= 2 || line.playerId === walkoff)
    .map((line) => ({
      score: batterScore(line) + bonus(line.teamKey, line.playerId),
      performer: {
        playerId: line.playerId,
        name: line.name,
        team: line.teamKey,
        line: batterText(line),
      },
    }));
  const pitchers = box.pitcherLines
    .filter(
      (line) =>
        (line.ip3 >= 18 && line.er <= 2) ||
        count(line.k) >= 8 ||
        (line.decision === 'W' && line.ip3 >= 15),
    )
    .map((line) => ({
      score: pitcherScore(line) + bonus(line.teamKey, line.playerId),
      performer: {
        playerId: line.playerId,
        name: line.name,
        team: line.teamKey,
        line: pitcherText(line),
      },
    }));
  const sortedBatters = batters.sort((a, b) => b.score - a.score);
  // Whoever ended it with a walk-off always stands out, even behind two bigger days.
  const hero = sortedBatters.find((entry) => entry.performer.playerId === walkoff);
  const topBatters = sortedBatters.slice(0, 2);
  if (hero && !topBatters.includes(hero)) topBatters.splice(1, 1, hero);
  const ranked = [...topBatters, ...pitchers.sort((a, b) => b.score - a.score).slice(0, 1)].sort(
    (a, b) => b.score - a.score,
  );
  if (ranked.length) return ranked.slice(0, 3).map((entry) => entry.performer);
  const best = box.batterLines
    .filter((line) => line.teamKey === winner && (line.h > 0 || line.rbi > 0))
    .sort((a, b) => batterScore(b) - batterScore(a))[0];
  return best
    ? [{ playerId: best.playerId, name: best.name, team: best.teamKey, line: batterText(best) }]
    : [];
}

const NOT_AT_BATS = new Set(['BB', 'HBP', 'SH', 'SF']);

/** Without a box score (an old save): hits, home runs and RBIs read from the plays. */
export function performersFromLog(game: LiveGame, winner: TeamKey | null): EndPerformer[] {
  const batters = new Map<
    string,
    { name: string; team: TeamKey; ab: number; h: number; hr: number; rbi: number }
  >();
  for (const frame of game.frames) {
    if (isRunningPlay(frame.result)) continue;
    const entry = batters.get(frame.batterId) ?? {
      name: frame.batter,
      team: frame.battingTeam,
      ab: 0,
      h: 0,
      hr: 0,
      rbi: 0,
    };
    if (!NOT_AT_BATS.has(frame.result)) entry.ab += 1;
    if (['1B', '2B', '3B', 'HR'].includes(frame.result)) entry.h += 1;
    if (frame.result === 'HR') entry.hr += 1;
    entry.rbi += frame.rbi;
    batters.set(frame.batterId, entry);
  }
  return [...batters.entries()]
    .filter(([, line]) => line.h >= 2 || line.hr > 0 || line.rbi >= 2)
    .map(([playerId, line]) => ({
      playerId,
      line,
      score: line.h + 2 * line.hr + 0.8 * line.rbi + (line.team === winner ? 1.5 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ playerId, line }) => ({
      playerId,
      name: line.name,
      team: line.team,
      line: [
        `${line.ab}打数${line.h}安打`,
        line.hr ? `${line.hr}本塁打` : '',
        line.rbi ? `${line.rbi}打点` : '',
      ]
        .filter(Boolean)
        .join(' '),
    }));
}

/**
 * The club's record and rank once this game and the rest of its day are in, and its rank
 * with only this game left out (what the screens behind the viewer show until it closes).
 * Null when the game is not one of the club's regular-season games.
 */
export function recordAfterGame(
  schedule: readonly ScheduleGame[],
  gameId: string,
  team: TeamKey,
): EndRecord | null {
  const index = schedule.findIndex((scheduled) => scheduled.id === gameId);
  const game = schedule[index];
  if (!game?.played || (game.homeKey !== team && game.awayKey !== team)) return null;
  const involves = (scheduled: ScheduleGame) =>
    scheduled.homeKey === team || scheduled.awayKey === team;
  // A doubleheader's second game is the same day but comes after this one.
  const through = schedule.filter(
    (scheduled, at) =>
      scheduled.played &&
      (scheduled.date < game.date ||
        (scheduled.date === game.date && !(at > index && involves(scheduled)))),
  );
  const after = calcStandings([...through])[team];
  const before = calcStandings(through.filter((scheduled) => scheduled.id !== gameId))[team];
  return {
    team,
    w: after.w,
    l: after.l,
    d: after.d,
    rank: after.rank ?? null,
    rankBefore: before.rank ?? null,
    gb: after.gb ?? null,
  };
}

export function endSummary({
  game,
  box,
  summary,
  schedule,
  ownTeam,
}: {
  game: LiveGame;
  box: GameBoxScore | null;
  summary: GameSummary | null;
  schedule: readonly ScheduleGame[];
  ownTeam: TeamKey | null;
}): EndSummary {
  const { final } = game;
  const winner =
    final.away === final.home ? null : final.away > final.home ? game.awayKey : game.homeKey;
  const outcome = outcomeFor(final, game, ownTeam);
  return {
    final,
    outcome,
    // The title already says 引き分け for the user's own tie.
    notes: notesFor(game).filter((note) => !(outcome === 'tie' && note === '引き分け')),
    feats: (box?.notableEvents ?? [])
      .filter((event) => FEAT_EVENTS.has(event.type))
      .map((event) => event.description),
    decisions: decisionsFor(summary),
    performers: box ? topPerformers(box, winner) : performersFromLog(game, winner),
    record: outcome && ownTeam ? recordAfterGame(schedule, game.gameId, ownTeam) : null,
  };
}
