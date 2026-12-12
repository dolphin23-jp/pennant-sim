/*
 * A contact sheet of one play on the broadcast (dev only, not in the build): the play and
 * its replay drawn at even steps, as the viewer would see them, to look over a change to
 * the animation or the cameras at a glance.
 *
 *   npm run dev, then /pennant-sim/lab/broadcast.html?seed=7&games=3&game=0&frame=14
 *   (`scripts/broadcast-contact-sheet.mjs` takes a screenshot of it.)
 *
 * Parameters: seed and games (the games played, as the tests play them), game (which of
 * them), frame (the play; none lists the field plays), n (pictures), cols, width, and
 * from / to (seconds: a part of the play), or pitch (that pitch of the at-bat, -1 the last:
 * its delivery, from / to seconds from the start of the delivery), batterMotion (a form set by
 * hand for the play's batter, as JSON: {"homeRunBat":"flip"}).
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
import { lookOf, styleFor } from '../../src/components/live/broadcast/style';
import { playedRecords } from '../../tests/helpers/playedGames';

const params = new URLSearchParams(location.search);
const number = (key: string, fallback: number) => Number(params.get(key) ?? fallback);
const seed = number('seed', 7);
const records = playedRecords(number('games', 3), seed);
const record = records[number('game', 0)] ?? records[0]!;
const game = record.game;
const motion = params.get('batterMotion');
const frameAsked = params.has('frame') ? game.frames[number('frame', 0)] : undefined;
const look = (id: string) => {
  const own = lookOf(record.players.get(id));
  return motion && own && id === frameAsked?.batterId
    ? { ...own, motion: { ...own.motion, ...JSON.parse(motion) } }
    : own;
};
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
  // Whose form is in the play: the pitcher's arm slot and the batter's leg kick.
  const forms = [frame.pitcherId, frame.batterId].map((id) =>
    id ? styleFor(id, look(id)).kind : null,
  );
  anchor.textContent = `#${frame.index} ${frame.result} ${frame.desc} [${forms[0]?.arm ?? '?'} / ${forms[1]?.legKick ?? '?'}]`;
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
    awayKey: game.awayKey,
    look,
    people: record.people,
  });
  const atBat = replayAtBat(game.gameId, frame, null, null);
  const timing = director.playTiming(frame, atBat.batterSide);
  const whole = timing
    ? timing.replay
      ? timing.replay.start + timing.replay.length
      : timing.seconds
    : 2;
  // pitch=-1: the at-bat's last pitch (the one put in play).
  const asked = params.has('pitch') ? number('pitch', 0) : null;
  const pitchIndex = asked !== null && asked < 0 ? atBat.pitches.length + asked : asked;
  const start = number('from', pitchIndex === null ? 0 : -0.2);
  const end = pitchIndex === null ? Math.min(whole, number('to', whole)) : number('to', 1.5);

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
  title.textContent += ` — #${frame.index} ${frame.result} ${frame.desc}, ${whole.toFixed(1)} s`;
  const viewport = { width, height };
  for (let index = 0; index < count; index++) {
    const shown = start + ((end - start) * index) / Math.max(1, count - 1);
    const moment =
      pitchIndex === null
        ? { kind: 'play' as const, shown, time: shown }
        : { kind: 'pitch' as const, index: pitchIndex, tau: shown, time: shown };
    const picture = director.compose(moment, frame, atBat, viewport, { replays: true });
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
