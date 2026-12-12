import {
  accumulateStatsAll,
  buildGameBoxScore,
  buildPlayLog,
  configureRandom,
  generateSchedule,
  initTeams,
  resetRandom,
  simulateGame,
} from '../../src/engine';
import type {
  AccumulatedStats,
  GameBoxScore,
  GamePlayLog,
  GameState,
  Player,
  TeamKey,
} from '../../src/engine';
import {
  buildLiveGame,
  type LiveFrame,
  type LiveGame,
} from '../../src/components/live/liveTimeline';
import { peopleOnField, type PlayPeople } from '../../src/components/live/broadcast/onField';
import { lookOf, type StyleCast } from '../../src/components/live/broadcast/style';

/** Games played from a fixed seed, as the live viewer gets them (for the broadcast's tests). */

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export interface PlayedGame {
  log: GamePlayLog;
  box: GameBoxScore;
  game: LiveGame;
  /** The engine's own record of the game (who really scored, who made each error). */
  state: GameState;
  /** Everyone in the league, by id. */
  players: ReadonlyMap<string, Player>;
  /** Each play's fielders and runners (onField.ts). */
  people: PlayPeople[];
}

/** Who is who in a play, as the live viewer gives it to the broadcast (the players' own
 * styles: style.ts). */
export function castOf(played: PlayedGame, frame: LiveFrame): Omit<StyleCast, 'gameId' | 'index'> {
  const battingHome = frame.battingTeam === played.game.homeKey;
  return {
    batterId: frame.batterId,
    ...(frame.pitcherId ? { pitcherId: frame.pitcherId } : {}),
    batting: frame.battingTeam,
    fielding: battingHome ? played.game.awayKey : played.game.homeKey,
    ...(played.people[frame.index] ? { people: played.people[frame.index] } : {}),
    look: (id) => lookOf(played.players.get(id)),
  };
}

export function playedGames(count: number, seed: number): LiveGame[] {
  return playedRecords(count, seed).map((played) => played.game);
}

/** The same games with their play logs and box scores (who played where). */
export function playedRecords(count: number, seed: number): PlayedGame[] {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const players = new Map(
      Object.values(teams).flatMap((team) =>
        [...team.pitchers, ...team.fielders].map((player) => [player.id, player] as const),
      ),
    );
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    const rotations = Object.fromEntries(Object.keys(teams).map((key) => [key, 0])) as Record<
      TeamKey,
      number
    >;
    let accumulated: AccumulatedStats = {};
    return schedule.slice(0, count).map((game) => {
      const result = simulateGame(
        game.homeKey,
        game.awayKey,
        teams,
        null,
        null,
        rotations[game.homeKey],
        rotations[game.awayKey],
        accumulated,
        null,
        null,
        game.date,
      );
      const box = buildGameBoxScore(result, game.id, game.date, 2026, accumulated);
      accumulated = accumulateStatsAll(result, accumulated);
      rotations[game.homeKey] += 1;
      rotations[game.awayKey] += 1;
      const log = buildPlayLog(game.id, game.date, result);
      const live = buildLiveGame(log);
      return {
        log,
        box,
        game: live,
        state: result,
        players,
        people: peopleOnField(log, live, box),
      };
    });
  } finally {
    resetRandom();
  }
}
