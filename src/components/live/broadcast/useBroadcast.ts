import { useCallback, useMemo, useState } from 'react';

import type { BallparkSpec } from '../../../data/ballparks';
import type { Player } from '../../../engine';
import { liveTeam, type LiveFrame, type LiveGame } from '../liveTimeline';
import { replayAtBat } from '../pitchReplay';
import type { BroadcastPacing } from '../useLivePlayback';
import { parseColor } from './colors';
import { BROADCAST_TIMING, BroadcastDirector } from './director';
import { fenceProfile } from './fieldGeometry';
import { broadcastSupported } from './support';

/**
 * The animated broadcast for a game, when it can run: on unless effects are reduced, the
 * browser has no WebGL or the park could not be built (then the viewer keeps its drawn
 * field). Gives the director (each play's script), and the replay's pacing to go with it.
 */
export function useBroadcast({
  game,
  players,
  park,
  reduceEffects,
}: {
  game: LiveGame;
  players: ReadonlyMap<string, Player> | undefined;
  park: BallparkSpec;
  reduceEffects: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const on = !reduceEffects && !failed && broadcastSupported();
  const director = useMemo(
    () =>
      new BroadcastDirector({
        gameId: game.gameId,
        fence: fenceProfile(park),
        home: parseColor(liveTeam(game, game.homeKey).c),
        away: parseColor(liveTeam(game, game.awayKey).c),
        homeKey: game.homeKey,
        awayKey: game.awayKey,
        ratings: (id) => players?.get(id)?.p,
      }),
    [game, park, players],
  );
  /** The batter's side of the plate in a play (as the pitch-by-pitch replay has it). */
  const sideOf = useCallback(
    (frame: LiveFrame) => {
      const pitcher = frame.pitcherId ? players?.get(frame.pitcherId) : undefined;
      const batter = players?.get(frame.batterId);
      return replayAtBat(
        game.gameId,
        frame,
        pitcher ? { throws: pitcher.hand?.th } : null,
        batter ? { bats: batter.hand?.bat } : null,
      ).batterSide;
    },
    [game.gameId, players],
  );
  const pacing = useMemo<BroadcastPacing | null>(
    () =>
      on
        ? {
            firstPitchMs: BROADCAST_TIMING.firstPitchMs,
            pitchMs: BROADCAST_TIMING.pitchMs,
            playTailMs: BROADCAST_TIMING.playTailMs,
            plateHoldMs: BROADCAST_TIMING.plateHoldMs,
            play: (frame) => director.playTiming(frame, sideOf(frame)),
          }
        : null,
    [on, director, sideOf],
  );
  const onUnavailable = useCallback(() => setFailed(true), []);
  return { on, director, pacing, sideOf, onUnavailable };
}
