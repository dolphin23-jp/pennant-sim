/*
 * A contact sheet of one play on the broadcast (dev only, not in the build): the play and
 * its replay drawn at even steps, as the viewer would see them, to look over a change to
 * the animation or the cameras at a glance.
 *
 *   npm run dev, then /pennant-sim/lab/broadcast.html?seed=7&games=3&game=0&frame=14
 *   (`scripts/broadcast-contact-sheet.mjs` takes a screenshot of it.)
 *
 * Parameters: seed and games (the games played, as the tests play them), game (which of
 * them), frame (the play; none lists the field plays), n (pictures), cols, width.
 */
import { BALLPARKS } from '../../src/data/ballparks';
import type { TeamKey } from '../../src/engine';
import { cameraBasis } from '../../src/components/live/broadcast/camera';
import { BroadcastDirector } from '../../src/components/live/broadcast/director';
import { drawOverlay } from '../../src/components/live/broadcast/overlay';
import { createParkScene } from '../../src/components/live/broadcast/parkScene';
import { parkSetup } from '../../src/components/live/broadcast/parkSetup';
import { hasFieldPlay } from '../../src/components/live/broadcast/playScript';
import { liveTeam } from '../../src/components/live/liveTimeline';
import { replayAtBat } from '../../src/components/live/pitchReplay';
import { playedGames } from '../../tests/helpers/playedGames';

const params = new URLSearchParams(location.search);
const number = (key: string, fallback: number) => Number(params.get(key) ?? fallback);
const seed = number('seed', 7);
const games = playedGames(number('games', 3), seed);
const game = games[number('game', 0)] ?? games[0]!;
const width = number('width', 480);
const height = Math.round((width * 9) / 16);
const count = number('n', 12);
const columns = number('cols', 4);

const title = document.getElementById('title')!;
const list = document.getElementById('plays')!;
const sheet = document.getElementById('sheet')!;
title.textContent = `${game.gameId} (${game.awayKey} @ ${game.homeKey}), seed ${seed}`;

const link = (frameIndex: number) => {
  const next = new URLSearchParams(params);
  next.set('frame', String(frameIndex));
  return `?${next.toString()}`;
};
for (const frame of game.frames) {
  if (!hasFieldPlay(frame)) continue;
  const item = document.createElement('div');
  const anchor = document.createElement('a');
  anchor.href = link(frame.index);
  anchor.textContent = `#${frame.index} ${frame.result} ${frame.desc}`;
  item.append(anchor);
  list.append(item);
}

const frame = params.has('frame') ? game.frames[number('frame', 0)] : undefined;
if (frame) {
  const park = BALLPARKS[game.homeKey as TeamKey];
  const setup = parkSetup(
    park,
    liveTeam(game, game.homeKey).c,
    liveTeam(game, game.awayKey).c,
    'day',
    game.gameId,
  );
  const director = new BroadcastDirector({
    gameId: game.gameId,
    fence: setup.fence,
    home: setup.home,
    away: setup.away,
    homeKey: game.homeKey,
  });
  const atBat = replayAtBat(game.gameId, frame, null, null);
  const timing = director.playTiming(frame, atBat.batterSide);
  const end = timing
    ? timing.replay
      ? timing.replay.start + timing.replay.length
      : timing.seconds
    : 2;

  const glCanvas = document.createElement('canvas');
  glCanvas.width = width;
  glCanvas.height = height;
  const gl = glCanvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
  const overlay = document.createElement('canvas');
  overlay.width = width;
  overlay.height = height;
  const shadow = document.createElement('canvas');
  shadow.width = width;
  shadow.height = height;
  const ctx = overlay.getContext('2d')!;
  const shadowCtx = shadow.getContext('2d')!;
  const scene = gl ? createParkScene(gl, setup) : null;
  sheet.style.gridTemplateColumns = `repeat(${columns}, 1fr)`;
  title.textContent += ` — #${frame.index} ${frame.result} ${frame.desc}, ${end.toFixed(1)} s`;
  const viewport = { width, height };
  for (let index = 0; index < count; index++) {
    const shown = (end * index) / Math.max(1, count - 1);
    const picture = director.compose({ kind: 'play', shown, time: shown }, frame, atBat, viewport, {
      replays: true,
    });
    const basis = cameraBasis(picture.camera, viewport);
    scene?.draw(basis);
    drawOverlay(ctx, shadowCtx, basis, picture, setup, []);
    const tile = document.createElement('canvas');
    tile.width = width;
    tile.height = height;
    const tileCtx = tile.getContext('2d')!;
    tileCtx.drawImage(glCanvas, 0, 0);
    tileCtx.drawImage(overlay, 0, 0);
    tileCtx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    tileCtx.fillRect(0, 0, width, 20);
    tileCtx.fillStyle = '#fff';
    tileCtx.font = '13px system-ui, sans-serif';
    tileCtx.fillText(`${shown.toFixed(2)}s  ${picture.shot}  ${picture.cut}`, 6, 14);
    sheet.append(tile);
  }
  scene?.dispose();
}
document.body.dataset.ready = '1';
