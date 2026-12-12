/*
 * The broadcast's framing over many plays: `npx tsx scripts/broadcast-framing.ts [games] [seed]`
 * (`--plain`: every figure the standard one, as without a box score).
 * Walks every play (and its replay) at 15 pictures a second and counts, by shot: the
 * pictures where the ball in play is off the screen, where the one with the ball is off it,
 * and where someone nearer the camera covers most of who the shot is about.
 */
import { BALLPARKS } from '../src/data/ballparks';
import type { TeamKey } from '../src/engine';
import { framingOf, type Framing } from '../src/components/live/broadcast/framing';
import { BroadcastDirector } from '../src/components/live/broadcast/director';
import { fenceProfile } from '../src/components/live/broadcast/fieldGeometry';
import { hasFieldPlay } from '../src/components/live/broadcast/playScript';
import { replayAtBat } from '../src/components/live/pitchReplay';
import { lookOf } from '../src/components/live/broadcast/style';
import { playedRecords } from '../tests/helpers/playedGames';

const games = Number(process.argv[2] ?? 6);
const seed = Number(process.argv[3] ?? 7);
const detail = process.argv.includes('--detail');
const plain = process.argv.includes('--plain');
const viewport = { width: 960, height: 540 };

interface Tally {
  pictures: number;
  ballOff: number;
  holderOff: number;
  covered: number;
}
const tallies = new Map<string, Tally>();
const worst: Array<{ tag: string; shot: string; problem: string; shown: number }> = [];

for (const played of playedRecords(games, seed)) {
  const game = played.game;
  const director = new BroadcastDirector({
    gameId: game.gameId,
    fence: fenceProfile(BALLPARKS[game.homeKey as TeamKey]),
    home: [240, 240, 240],
    away: [200, 30, 40],
    homeKey: game.homeKey,
    awayKey: game.awayKey,
    ...(plain
      ? {}
      : { look: (id: string) => lookOf(played.players.get(id)), people: played.people }),
  });
  for (const frame of game.frames) {
    if (!hasFieldPlay(frame)) continue;
    const atBat = replayAtBat(game.gameId, frame, null, null);
    const timing = director.playTiming(frame, atBat.batterSide);
    if (!timing) continue;
    const end = timing.replay ? timing.replay.start + timing.replay.length : timing.seconds;
    const plan = director.replay(frame, atBat.batterSide);
    const tag = `${game.gameId}#${frame.index} ${frame.result} ${frame.desc}`;
    for (let shown = 0; shown <= end; shown += 1 / 15) {
      const picture = director.compose(
        { kind: 'play', shown, time: shown },
        frame,
        atBat,
        viewport,
        {
          replays: true,
        },
      );
      if (picture.shot === 'battery') continue;
      const framing: Framing = framingOf(picture, viewport);
      const name =
        picture.shot === 'replay' ? `replay:${plan?.kind ?? '?'}` : picture.cut.split(':')[0]!;
      const key = name === 'hr' ? `hr:${picture.cut.split(':')[2]}` : name;
      const tally = tallies.get(key) ?? { pictures: 0, ballOff: 0, holderOff: 0, covered: 0 };
      tally.pictures += 1;
      if (framing.ballOff) tally.ballOff += 1;
      if (framing.holderOff) tally.holderOff += 1;
      if (framing.covered) tally.covered += 1;
      tallies.set(key, tally);
      const problem = framing.ballOff
        ? 'ball off'
        : framing.holderOff
          ? 'holder off'
          : framing.covered
            ? `covered by ${framing.covered}`
            : null;
      if (problem) worst.push({ tag, shot: key, problem, shown });
    }
  }
}

const pct = (part: number, whole: number) => `${((100 * part) / Math.max(1, whole)).toFixed(1)}%`;
console.log('shot'.padEnd(18), 'pictures', 'ball off', 'holder off', 'covered');
for (const [key, tally] of [...tallies.entries()].sort()) {
  console.log(
    key.padEnd(18),
    String(tally.pictures).padStart(8),
    pct(tally.ballOff, tally.pictures).padStart(8),
    pct(tally.holderOff, tally.pictures).padStart(10),
    pct(tally.covered, tally.pictures).padStart(7),
  );
}
if (detail) {
  const seen = new Set<string>();
  for (const entry of worst) {
    const key = `${entry.tag} ${entry.shot} ${entry.problem}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.log(
      `${entry.shot.padEnd(16)} ${entry.problem.padEnd(18)} ${entry.shown.toFixed(2)}s ${entry.tag}`,
    );
    if (seen.size > 400) break;
  }
}
