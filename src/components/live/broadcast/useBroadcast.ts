import { useCallback, useMemo, useState } from 'react';

import type { BallparkSpec } from '../../../data/ballparks';
import type { GameBoxScore, GamePlayLog, Player } from '../../../engine';
import { liveTeam, type LiveFrame, type LiveGame } from '../liveTimeline';
import { replayAtBat } from '../pitchReplay';
import type { BroadcastPacing } from '../useLivePlayback';
import { parseColor } from './colors';
import { BROADCAST_TIMING, BroadcastDirector } from './director';
import { fenceProfile } from './fieldGeometry';
import { peopleOnField } from './onField';
import { lookOf } from './style';
import { broadcastSupported } from './support';

/**
 * The animated broadcast for a game, when it can run: on unless effects are reduced, the
 * browser has no WebGL or the park could not be built (then the viewer keeps its drawn
 * field). Gives the director (each play's script), and the replay's pacing to go with it.
 */
export function useBroadcast({
  game,
  log,
  box,
  players,
  park,
  reduceEffects,
}: {
  game: LiveGame;
  /** The game's record and box score: who fielded and who ran in each play (onField.ts). */
  log?: GamePlayLog;
  box?: GameBoxScore | null;
  players: ReadonlyMap<string, Player> | undefined;
  park: BallparkSpec;
  reduceEffects: boolean;
}) {
  const [failed, setFailed] = useState(false);
  // The players as the game is opened: how each moves (style.ts) is read from their ratings,
  // and the director (with every play's script) is kept for the whole game, not rebuilt when
  // the season's rosters change underneath.
  const [roster] = useState(players);
  const [record] = useState(() => ({ log, box }));
  // Who fielded and who ran in each play, from the record as the game is opened.
  const people = useMemo(
    () => (record.log ? peopleOnField(record.log, game, record.box ?? null) : undefined),
    [record, game],
  );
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
        look: (id) => lookOf(roster?.get(id)),
        people,
      }),
    [game, park, roster, people],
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
