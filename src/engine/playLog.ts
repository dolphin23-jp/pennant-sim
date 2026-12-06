import type {
  AtBatResult,
  GameState,
  ManagementDecisionType,
  ManagerMoment,
  TeamKey,
} from './types';

/** One play, compact enough to keep the user's recent games in the save. */
export interface PlayLogPlay {
  batter: string;
  batterId: string;
  pitcher: string;
  /** For replaying the at-bat with the pitcher's own pitches. */
  pitcherId?: string;
  result: AtBatResult;
  desc: string;
  rbi: number;
  outsBefore?: number;
  basesBefore?: [boolean, boolean, boolean];
  /** For replaying the play: what was hit, where, who fielded it, and the bases after. */
  battedBall?: 'ground' | 'line' | 'fly' | 'popup';
  fieldingSlot?: string;
  spray?: 'pull' | 'center' | 'oppo';
  basesAfter?: [boolean, boolean, boolean];
  pc?: number;
  /** 申告敬遠: a walk without a pitch. */
  intentional?: true;
  /** The pitcher charged with each run that scored on the play (a runner left on base is
   * the earlier pitcher's). Missing when none scored, and on logs from before it was kept. */
  charged?: string[];
  /** Score after the play. */
  away: number;
  home: number;
}

/** A manager's move shown in its place: a pitching change, a substitution, or a bunt or
 * steal tried. */
export interface PlayLogDecision {
  teamKey: TeamKey;
  type: ManagementDecisionType;
  playerName: string;
  reason: string;
  success?: boolean;
}

export interface PlayLogHalfInning {
  inning: number;
  isBot: boolean;
  battingTeam: TeamKey;
  /** Plays and decisions in the order they happened. */
  events: Array<{ play: PlayLogPlay } | { decision: PlayLogDecision }>;
  runs: number;
}

/** A side's name, short name and colour where it is not a club (the All-Star teams). */
export interface PlayLogTeamLabel {
  n: string;
  ab: string;
  c: string;
}

export interface GamePlayLog {
  gameId: string;
  date: string;
  awayKey: TeamKey;
  homeKey: TeamKey;
  halves: PlayLogHalfInning[];
  /** 8a: an exhibition (the All-Star game): each side's name and colour, by the club key the
   * side borrowed, in place of the club's. */
  teamLabels?: Partial<Record<TeamKey, PlayLogTeamLabel>>;
  /** A game the user managed (采配モード): its 勝負所, with what could be done and what was. */
  managerMoments?: ManagerMoment[];
}

/**
 * The finished game as a sequence of half-innings, each with its plays and the AI's
 * decisions (pitching changes, and bunts and steals it tried) in the order they happened.
 */
export function buildPlayLog(gameId: string, date: string, game: GameState): GamePlayLog {
  const homeKey = game.teams.home.key;
  const awayKey = game.teams.away.key;
  const halves = new Map<string, PlayLogHalfInning>();
  const half = (inning: number, isBot: boolean): PlayLogHalfInning => {
    const key = `${inning}:${isBot}`;
    let entry = halves.get(key);
    if (!entry) {
      entry = { inning, isBot, battingTeam: isBot ? homeKey : awayKey, events: [], runs: 0 };
      halves.set(key, entry);
    }
    return entry;
  };
  const decisions = (game.managementLog ?? []).filter(
    (decision) => decision.type === 'pitchingChange' || decision.attempted,
  );
  // Pitching changes and defensive substitutions are the fielding side's moves; the rest
  // (bunts, steals, pinch hitters and runners) the batting side's.
  const byFieldingSide = (decision: (typeof decisions)[number]) =>
    decision.type === 'pitchingChange' || decision.type === 'defensiveSub';
  const plays = new Map<string, typeof game.atBatLog>();
  for (const entry of game.atBatLog) {
    const key = `${entry.inning}:${entry.isBot}`;
    plays.set(key, [...(plays.get(key) ?? []), entry]);
  }
  // Every half-inning that saw a play or a decision, in game order.
  for (const entry of game.atBatLog) half(entry.inning, entry.isBot);
  for (const decision of decisions) {
    const batting = byFieldingSide(decision)
      ? decision.teamKey !== homeKey
      : decision.teamKey === homeKey;
    half(decision.inning, batting);
  }
  let previousAway = 0;
  let previousHome = 0;
  const ordered = [...halves.values()].sort(
    (a, b) => a.inning - b.inning || Number(a.isBot) - Number(b.isBot),
  );
  for (const entry of ordered) {
    const halfPlays = plays.get(`${entry.inning}:${entry.isBot}`) ?? [];
    const halfDecisions = decisions.filter((decision) => {
      const isBot = byFieldingSide(decision)
        ? decision.teamKey !== homeKey
        : decision.teamKey === homeKey;
      return decision.inning === entry.inning && isBot === entry.isBot;
    });
    for (let index = 0; index <= halfPlays.length; index += 1) {
      for (const decision of halfDecisions.filter(
        (candidate) => (candidate.playIndex ?? 0) === index,
      ))
        entry.events.push({
          decision: {
            teamKey: decision.teamKey,
            type: decision.type,
            playerName: decision.playerName,
            reason: decision.reason,
            ...(decision.success === undefined ? {} : { success: decision.success }),
          },
        });
      const play = halfPlays[index];
      if (!play) continue;
      entry.events.push({
        play: {
          batter: play.batter,
          batterId: play.batterId,
          pitcher: play.pitcher,
          pitcherId: play.pitcherId,
          result: play.result,
          desc: play.desc,
          rbi: play.rbi,
          ...(play.outsBefore === undefined ? {} : { outsBefore: play.outsBefore }),
          ...(play.basesBefore ? { basesBefore: play.basesBefore } : {}),
          ...(play.battedBall ? { battedBall: play.battedBall } : {}),
          ...(play.fieldingSlot ? { fieldingSlot: play.fieldingSlot } : {}),
          ...(play.spray ? { spray: play.spray } : {}),
          ...(play.basesAfter ? { basesAfter: play.basesAfter } : {}),
          ...(play.pc === undefined ? {} : { pc: play.pc }),
          ...(play.intentional ? { intentional: true as const } : {}),
          ...(play.runsScored?.length
            ? { charged: play.runsScored.map((run) => run.chargedPitcherId) }
            : {}),
          away: play.snap.away,
          home: play.snap.home,
        },
      });
    }
    const last = halfPlays.at(-1);
    const away = last?.snap.away ?? previousAway;
    const home = last?.snap.home ?? previousHome;
    entry.runs = entry.isBot ? home - previousHome : away - previousAway;
    previousAway = away;
    previousHome = home;
  }
  return {
    gameId,
    date,
    awayKey,
    homeKey,
    halves: ordered,
    ...(game.managerMoments?.length ? { managerMoments: game.managerMoments } : {}),
  };
}

/**
 * The runs that scored on each event of each half-inning (0 for a manager's move), read
 * from the score after every play as the live viewer reads it: a run that scores on an
 * error or a double play has no RBI but still changes the score.
 */
/**
 * The score just before each event, aligned with each half's events: what a manager's move
 * was made at (a pitching change into a 1-run lead, or a 9-run deficit).
 */
export function scoreBeforeEvents(log: GamePlayLog): Array<Array<{ away: number; home: number }>> {
  let away = 0;
  let home = 0;
  return log.halves.map((half) =>
    half.events.map((event) => {
      const before = { away, home };
      if ('play' in event) {
        away = event.play.away;
        home = event.play.home;
      }
      return before;
    }),
  );
}

export function runsByEvent(log: GamePlayLog): number[][] {
  let away = 0;
  let home = 0;
  const runs: number[][] = [];
  for (const half of log.halves) {
    const halfRuns: number[] = [];
    for (const event of half.events) {
      if (!('play' in event)) {
        halfRuns.push(0);
        continue;
      }
      halfRuns.push(half.isBot ? event.play.home - home : event.play.away - away);
      away = event.play.away;
      home = event.play.home;
    }
    runs.push(halfRuns);
  }
  return runs;
}
