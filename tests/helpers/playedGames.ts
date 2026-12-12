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
  TeamKey,
} from '../../src/engine';
import { buildLiveGame, type LiveGame } from '../../src/components/live/liveTimeline';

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
}

export function playedGames(count: number, seed: number): LiveGame[] {
  return playedRecords(count, seed).map((played) => played.game);
}

/** The same games with their play logs and box scores (who played where). */
export function playedRecords(count: number, seed: number): PlayedGame[] {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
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
      return { log, box, game: buildLiveGame(log), state: result };
    });
  } finally {
    resetRandom();
  }
}
