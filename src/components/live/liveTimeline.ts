import { TINFO } from '../../data';
import type {
  AtBatResult,
  GamePlayLog,
  PlayLogPlay,
  PlayLogTeamLabel,
  TeamKey,
} from '../../engine';

/**
 * A recorded game turned into frames for the live viewer: one frame per play, with the
 * scoreboard, bases and outs after it, where the ball went, and what kind of moment it
 * was. The game has already been played; this only replays it.
 */
export type LiveCue =
  | 'single'
  | 'extraBase'
  | 'homeRun'
  | 'strikeout'
  | 'walk'
  | 'out'
  | 'doublePlay'
  | 'sacrifice'
  | 'error'
  | 'steal'
  | 'caughtStealing';

export type LiveMoment = 'tie' | 'goAhead' | 'leadChange' | 'walkoff' | 'grandSlam' | 'final';

export type Bases = [boolean, boolean, boolean];

export interface LivePoint {
  x: number;
  y: number;
}

export interface LiveBall {
  kind: 'ground' | 'line' | 'fly' | 'popup';
  /** Where the ball ends up on the field (the 0-100 field drawing, home plate at 50,88). */
  to: LivePoint;
  /** A home run lands beyond the fence. */
  gone: boolean;
}

export interface LiveLineScore {
  /** Runs per inning so far; null for an inning not yet batted. */
  away: Array<number | null>;
  home: Array<number | null>;
}

/** A count for each side of the game. */
export interface TeamTally {
  away: number;
  home: number;
}

export interface LiveFrame {
  index: number;
  inning: number;
  isBot: boolean;
  battingTeam: TeamKey;
  batter: string;
  batterId: string;
  pitcher: string;
  pitcherId?: string;
  result: AtBatResult;
  desc: string;
  rbi: number;
  runs: number;
  pitches: number;
  /** 申告敬遠: no pitches to show. */
  intentional?: true;
  outsBefore: number;
  outs: number;
  basesBefore: Bases;
  bases: Bases;
  away: number;
  home: number;
  line: LiveLineScore;
  /** Hits by each side so far, this play included. */
  hits: TeamTally;
  /** Errors by each side's fielders so far, this play included. */
  errors: TeamTally;
  /** Batters of each side who reached on a hit, walk, hit by pitch or error so far. */
  reached: TeamTally;
  /** Pitches the pitcher had thrown before this play, or null when the log lacks them. */
  pitcherPitchesBefore: number | null;
  /** The pitcher charged with each run that scored on the play, when the log kept it. */
  charged?: string[];
  ball: LiveBall | null;
  /** Pulled, up the middle or the other way, when the log kept it. */
  spray?: 'pull' | 'center' | 'oppo';
  /** Who fielded the ball (一塁手, 左翼手), when the log kept it. */
  fieldingSlot?: string;
  cue: LiveCue;
  moments: LiveMoment[];
  /** Manager moves just before this play: pitching changes, bunts and steals tried. */
  notes: string[];
}

export interface LiveGame {
  gameId: string;
  awayKey: TeamKey;
  homeKey: TeamKey;
  /** 8a: the All-Star teams' names and colours (see GamePlayLog.teamLabels). */
  teamLabels?: GamePlayLog['teamLabels'];
  innings: number;
  frames: LiveFrame[];
  final: { away: number; home: number };
}

export const HOME_PLATE: LivePoint = { x: 50, y: 88 };
export const BASE_POINTS: [LivePoint, LivePoint, LivePoint] = [
  { x: 74, y: 65 },
  { x: 50, y: 49 },
  { x: 26, y: 65 },
];

/** Fielders in the same 0-100 drawing as the lineup editor's field. */
export const FIELDER_POINTS: Record<string, LivePoint> = {
  投手: { x: 50, y: 71 },
  捕手: { x: 50, y: 86 },
  一塁手: { x: 72, y: 60 },
  二塁手: { x: 61, y: 50 },
  三塁手: { x: 28, y: 60 },
  遊撃手: { x: 39, y: 50 },
  左翼手: { x: 22, y: 27 },
  中堅手: { x: 50, y: 17 },
  右翼手: { x: 78, y: 27 },
};

const OUTS_ON: Partial<Record<AtBatResult, number>> = {
  K: 1,
  GO: 1,
  FO: 1,
  SH: 1,
  SF: 1,
  CS: 1,
  DP: 2,
};

function cueFor(result: AtBatResult): LiveCue {
  switch (result) {
    case '1B':
      return 'single';
    case '2B':
    case '3B':
      return 'extraBase';
    case 'HR':
      return 'homeRun';
    case 'K':
      return 'strikeout';
    case 'BB':
    case 'HBP':
      return 'walk';
    case 'DP':
      return 'doublePlay';
    case 'SH':
    case 'SF':
      return 'sacrifice';
    case 'E':
      return 'error';
    case 'SB':
      return 'steal';
    case 'CS':
      return 'caughtStealing';
    default:
      return 'out';
  }
}

/** Old saves have no fielder: read it back from the Japanese description (遊ゴ, 左中…). */
const DESC_FIELDER: Array<[RegExp, string]> = [
  [/左中/, '左翼手'],
  [/右中/, '右翼手'],
  [/投/, '投手'],
  [/捕/, '捕手'],
  [/一/, '一塁手'],
  [/二/, '二塁手'],
  [/三/, '三塁手'],
  [/遊/, '遊撃手'],
  [/左/, '左翼手'],
  [/中/, '中堅手'],
  [/右/, '右翼手'],
];

function fielderFor(play: PlayLogPlay): string {
  if (play.fieldingSlot && FIELDER_POINTS[play.fieldingSlot]) return play.fieldingSlot;
  const fragment = play.desc.replace(play.batter, '');
  for (const [pattern, slot] of DESC_FIELDER) if (pattern.test(fragment)) return slot;
  return '中堅手';
}

const OUTFIELD = new Set(['左翼手', '中堅手', '右翼手']);

function ballFor(play: PlayLogPlay): LiveBall | null {
  const { result } = play;
  if (['K', 'BB', 'HBP', 'SB', 'CS'].includes(result)) return null;
  const slot = fielderFor(play);
  const at = FIELDER_POINTS[slot] ?? FIELDER_POINTS.中堅手!;
  const kind =
    play.battedBall ??
    (result === 'GO' || result === 'DP' || result === 'SH'
      ? 'ground'
      : result === 'FO' || result === 'SF'
        ? 'fly'
        : 'line');
  // A gap hit is pulled toward center field.
  const gap = play.spray === 'center' && slot !== '中堅手' ? 0.35 : 0;
  const x = at.x + (50 - at.x) * gap;
  if (result === 'HR') return { kind: 'fly', to: { x, y: -4 }, gone: true };
  if (result === '2B' || result === '3B')
    return { kind, to: { x, y: result === '3B' ? 6 : 11 }, gone: false };
  if (result === '1B') {
    // A single gets through the infield and is picked up in front of an outfielder.
    const outfielder = OUTFIELD.has(slot)
      ? at
      : at.x < 45
        ? FIELDER_POINTS.左翼手!
        : at.x > 55
          ? FIELDER_POINTS.右翼手!
          : FIELDER_POINTS.中堅手!;
    return { kind, to: { x: outfielder.x, y: outfielder.y + 9 }, gone: false };
  }
  return { kind, to: { x: at.x, y: at.y }, gone: false };
}

/** Bases after a play when an old save did not record them. */
function inferBases(before: Bases, result: AtBatResult): Bases {
  const [first, second, third] = before;
  switch (result) {
    case 'HR':
      return [false, false, false];
    case '3B':
      return [false, false, true];
    case '2B':
      return [false, true, first];
    case '1B':
    case 'E':
      return [true, first, second];
    case 'BB':
    case 'HBP':
      return [true, first ? true : second, first && second ? true : third];
    case 'SH':
      return [false, first, second];
    case 'DP':
      return [false, false, third];
    case 'SB':
      return first && !second ? [false, true, third] : [first, false, true];
    case 'CS':
      return first && !second ? [false, second, third] : [first, false, third];
    default:
      return before;
  }
}

const EMPTY: Bases = [false, false, false];

const HITS = new Set<AtBatResult>(['1B', '2B', '3B', 'HR']);
const REACHED = new Set<AtBatResult>(['1B', '2B', '3B', 'HR', 'BB', 'HBP', 'E']);

/** Steals and runners caught stealing happen between pitches. */
export const isRunningPlay = (result: AtBatResult) => result === 'SB' || result === 'CS';

/** An error on the play: a batter safe on a misplay, or a play whose description charges
 * one (a catcher's throwing error on a steal). The box score counts the same plays. */
export const isErrorPlay = (play: Pick<PlayLogPlay, 'result' | 'desc'>) =>
  play.result === 'E' || /失策|悪送球/.test(play.desc);

export function buildLiveGame(log: GamePlayLog): LiveGame {
  const lastInning = log.halves.reduce((most, half) => Math.max(most, half.inning), 0);
  const innings = Math.max(9, lastInning);
  const line: LiveLineScore = {
    away: Array.from({ length: innings }, () => null),
    home: Array.from({ length: innings }, () => null),
  };
  const frames: LiveFrame[] = [];
  let away = 0;
  let home = 0;
  const hits: TeamTally = { away: 0, home: 0 };
  const errors: TeamTally = { away: 0, home: 0 };
  const reached: TeamTally = { away: 0, home: 0 };
  // Each pitcher's pitches so far (null once an old log leaves one of his out), by club and
  // id; logs from before pitcher ids were kept use the name.
  const pitchesBy = new Map<string, number | null>();
  for (const half of log.halves) {
    const side = half.isBot ? 'home' : 'away';
    const fieldingSide = half.isBot ? 'away' : 'home';
    line[side][half.inning - 1] = 0;
    let outs = 0;
    let bases: Bases = [...EMPTY];
    let notes: string[] = [];
    const plays = half.events.flatMap((event) => ('play' in event ? [event.play] : []));
    let playIndex = 0;
    for (const event of half.events) {
      if ('decision' in event) {
        const { decision } = event;
        notes.push(
          decision.type === 'pitchingChange'
            ? `投手交代：${decision.playerName}`
            : decision.type === 'pinchHitter'
              ? `代打：${decision.playerName}`
              : decision.type === 'pinchRunner'
                ? `代走：${decision.playerName}`
                : decision.type === 'defensiveSub'
                  ? `守備交代：${decision.playerName}`
                  : decision.type === 'bunt'
                    ? `${decision.playerName}、送りバント${decision.success === false ? '失敗' : ''}`
                    : `${decision.playerName}、盗塁を試みる`,
        );
        continue;
      }
      const play = event.play;
      const next = plays[playIndex + 1];
      playIndex += 1;
      const outsBefore = play.outsBefore ?? outs;
      const basesBefore: Bases = play.basesBefore ? [...play.basesBefore] : bases;
      const outsAfter = Math.min(3, outsBefore + (OUTS_ON[play.result] ?? 0));
      const basesAfter: Bases =
        outsAfter >= 3
          ? [...EMPTY]
          : play.basesAfter
            ? [...play.basesAfter]
            : next?.basesBefore
              ? [...next.basesBefore]
              : inferBases(basesBefore, play.result);
      const runs = half.isBot ? play.home - home : play.away - away;
      const leadBefore = half.isBot ? home - away : away - home;
      const leadAfter = half.isBot ? play.home - play.away : play.away - play.home;
      away = play.away;
      home = play.home;
      line[side][half.inning - 1] = (line[side][half.inning - 1] ?? 0) + runs;
      const moments: LiveMoment[] = [];
      if (runs > 0 && leadBefore < 0 && leadAfter === 0) moments.push('tie');
      if (runs > 0 && leadBefore === 0 && leadAfter > 0) moments.push('goAhead');
      if (runs > 0 && leadBefore < 0 && leadAfter > 0) moments.push('leadChange');
      if (play.result === 'HR' && basesBefore.every(Boolean)) moments.push('grandSlam');
      if (HITS.has(play.result)) hits[side] += 1;
      if (REACHED.has(play.result)) reached[side] += 1;
      if (isErrorPlay(play)) errors[fieldingSide] += 1;
      const pitcherKey = `${fieldingSide}:${play.pitcherId ?? play.pitcher}`;
      const stored = pitchesBy.get(pitcherKey);
      const pitcherPitchesBefore = stored === undefined ? 0 : stored;
      if (!isRunningPlay(play.result))
        pitchesBy.set(
          pitcherKey,
          pitcherPitchesBefore === null || play.pc === undefined
            ? null
            : pitcherPitchesBefore + play.pc,
        );
      frames.push({
        index: frames.length,
        inning: half.inning,
        isBot: half.isBot,
        battingTeam: half.battingTeam,
        batter: play.batter,
        batterId: play.batterId,
        pitcher: play.pitcher,
        ...(play.pitcherId ? { pitcherId: play.pitcherId } : {}),
        result: play.result,
        desc: play.desc,
        rbi: play.rbi,
        runs,
        pitches: play.pc ?? 0,
        ...(play.intentional ? { intentional: true as const } : {}),
        outsBefore,
        outs: outsAfter,
        basesBefore,
        bases: basesAfter,
        away,
        home,
        line: { away: [...line.away], home: [...line.home] },
        hits: { ...hits },
        errors: { ...errors },
        reached: { ...reached },
        pitcherPitchesBefore,
        ...(play.charged ? { charged: [...play.charged] } : {}),
        ball: ballFor(play),
        ...(play.spray ? { spray: play.spray } : {}),
        ...(play.fieldingSlot ? { fieldingSlot: play.fieldingSlot } : {}),
        cue: cueFor(play.result),
        moments,
        notes,
      });
      notes = [];
      outs = outsAfter;
      bases = basesAfter;
    }
  }
  const last = frames.at(-1);
  if (last) {
    last.moments.push('final');
    if (last.isBot && last.inning >= 9 && last.runs > 0 && last.home > last.away)
      last.moments.push('walkoff');
  }
  return {
    gameId: log.gameId,
    awayKey: log.awayKey,
    homeKey: log.homeKey,
    ...(log.teamLabels ? { teamLabels: log.teamLabels } : {}),
    innings,
    frames,
    final: { away, home },
  };
}

/** A side's name, short name and colour: the club's, or the All-Star team's (8a). */
export const liveTeam = (
  game: Pick<LiveGame, 'teamLabels'> | null | undefined,
  key: TeamKey,
): PlayLogTeamLabel => game?.teamLabels?.[key] ?? TINFO[key];

/** The line score shown before the first pitch and at the end: 'X' for a bottom half
 * that was not needed. */
export function finalLine(game: LiveGame): LiveLineScore & { homeX: boolean } {
  const last = game.frames.at(-1);
  const line = last?.line ?? {
    away: Array.from({ length: game.innings }, () => null),
    home: Array.from({ length: game.innings }, () => null),
  };
  return {
    ...line,
    homeX: Boolean(last && !last.isBot && last.home > last.away && last.inning >= 9),
  };
}
