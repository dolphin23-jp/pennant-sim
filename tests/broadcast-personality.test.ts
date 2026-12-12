import assert from 'node:assert/strict';
import test from 'node:test';

import { BALLPARKS } from '../src/data/ballparks';
import { configureRandom, initTeams, resetRandom, type Player, type TeamKey } from '../src/engine';
import { withRandomSource } from '../src/engine/random';
import { throwsOf } from '../src/components/live/broadcast/broadcastScene';
import {
  ADMIRE,
  batAfterSwing,
  homePlatePose,
  trotGesture,
} from '../src/components/live/broadcast/celebrate';
import { fenceProfile } from '../src/components/live/broadcast/fieldGeometry';
import { buildPlayScript, type Actor } from '../src/components/live/broadcast/playScript';
import { gloveSide } from '../src/components/live/broadcast/playFrame';
import {
  STANCE_POSE,
  SWING_SECONDS,
  pitcherSet,
  runPose,
  swingPose,
  type Pose,
} from '../src/components/live/broadcast/poses';
import {
  HABIT_TIME,
  ROUTINE_LEAD,
  batterRoutine,
  pitcherRoutine,
} from '../src/components/live/broadcast/routine';
import {
  lookOf,
  motionOf,
  styleFor,
  type Routine,
  type Style,
} from '../src/components/live/broadcast/style';
import {
  celebrationText,
  formMoodText,
  formRows,
  routineText,
  withMotion,
  withoutMotion,
} from '../src/components/widgets/playerDetail/playerForm';
import { playedGames } from './helpers/playedGames';

/*
 * The players' own ways beyond the form (style.ts, routine.ts, celebrate.ts): left-handed
 * fielders, the habits before the pitch, the home-run celebrations, the form the user pins
 * (`Player.motion`, shown and set in the player detail), and the age and the 調子 showing.
 */

function league(): Player[] {
  let state = 23;
  configureRandom(
    () => (state = (state * 16807) % 2147483647) / 2147483647,
    () => Date.UTC(2026, 0, 1),
  );
  try {
    return Object.values(initTeams()).flatMap((team) => [...team.pitchers, ...team.fielders]);
  } finally {
    resetRandom();
  }
}

const PLAYERS = league();
const PITCHERS = PLAYERS.filter((player) => player.isP);
const FIELDERS = PLAYERS.filter((player) => !player.isP);
const formOf = (player: Player) => styleFor(player.id, lookOf(player));

/** How far apart two poses are: the largest move of a hand, foot or the hips (metres), or of
 * an angle (radians). */
function apart(a: Pose, b: Pose): number {
  let most = 0;
  for (const key of Object.keys(a) as (keyof Pose)[]) {
    const x = a[key];
    const y = b[key];
    if (typeof x === 'number' && typeof y === 'number') most = Math.max(most, Math.abs(x - y));
    else if (x && y && typeof x === 'object' && typeof y === 'object')
      most = Math.max(most, Math.hypot(x.u - y.u, x.v - y.v, x.w - y.w));
  }
  return most;
}

const ROUTINES: Routine[] = [];
for (const swings of [0, 1, 2])
  for (const tap of [false, true])
    for (const touch of [null, 'helmet', 'gloves'] as const)
      for (const gesture of [null, 'cap', 'brow', 'sleeve'] as const)
        for (const nod of [false, true]) ROUTINES.push({ swings, tap, touch, gesture, nod });

// ---- Left-handed fielders ----------------------------------------------------------------

test('left-handed position players play first and the outfield, never behind the plate', () => {
  const lefties = FIELDERS.filter((player) => formOf(player).throws === 'L');
  assert.ok(lefties.length > 0, 'some position players throw left-handed');
  for (const player of lefties)
    assert.ok(
      ['一塁手', '左翼手', '中堅手', '右翼手'].includes(player.pos ?? ''),
      `${player.id} at ${player.pos}`,
    );
  // A left-handed batter is far likelier to throw left-handed too.
  const share = (bat: string) => {
    const group = FIELDERS.filter(
      (player) => player.hand?.bat === bat && ['一塁手', '右翼手'].includes(player.pos ?? ''),
    );
    return group.filter((player) => formOf(player).throws === 'L').length / (group.length || 1);
  };
  assert.ok(share('左') > share('右'), `${share('左')} vs ${share('右')}`);
  // A pitcher throws with the hand the data gives.
  for (const pitcher of PITCHERS.slice(0, 80))
    assert.equal(formOf(pitcher).throws, pitcher.hand?.th === '左' ? 'L' : 'R');
});

test('a left-handed fielder wears the glove on the right; a catcher always on the left', () => {
  const lefty = { ...styleFor('test:lefty'), throws: 'L' as const };
  const righty = { ...styleFor('test:righty'), throws: 'R' as const };
  const fielder = (slot: Actor['slot'], style: Style) => ({
    role: 'fielder' as const,
    slot,
    style,
  });
  assert.equal(throwsOf(fielder('右翼手', lefty), 'R'), 'L');
  assert.equal(gloveSide(fielder('右翼手', lefty), 'R'), 'R');
  assert.equal(gloveSide(fielder('遊撃手', righty), 'R'), 'L');
  // The catcher's mitt is on the left whatever the style says; the pitcher's hand is the
  // pitcher's own (the data's).
  assert.equal(throwsOf(fielder('捕手', lefty), 'L'), 'R');
  assert.equal(throwsOf(fielder('投手', righty), 'L'), 'L');
  assert.equal(throwsOf(fielder('投手', lefty), 'R'), 'R');
  // A batter or runner has no glove side of their own.
  assert.equal(throwsOf({ role: 'runner', slot: undefined, style: lefty }, 'L'), 'R');
});

// ---- Routines ----------------------------------------------------------------------------

test('the batter steps in with the habits and is back in the stance before the close-up ends', () => {
  const swing = (phase: number) => swingPose(phase);
  // The fastest a real swing moves from one frame to the next (1/120 s): no habit is quicker.
  let quickest = 0;
  for (let t = 0; t < SWING_SECONDS; t += 1 / 120)
    quickest = Math.max(
      quickest,
      apart(swingPose(t / SWING_SECONDS), swingPose((t + 1 / 120) / SWING_SECONDS)),
    );
  const opens = -ROUTINE_LEAD - 0.1 - HABIT_TIME;
  for (const routine of ROUTINES)
    for (const turn of [0, 1, 2, 3, 17]) {
      let last = batterRoutine(routine, -4, STANCE_POSE, swing, turn);
      assert.equal(last.busy, 0);
      assert.deepEqual(last.pose, STANCE_POSE, 'in the stance before the habits');
      let busyAtAll = 0;
      for (let tau = -4; tau < 0; tau += 1 / 120) {
        const now = batterRoutine(routine, tau, STANCE_POSE, swing, turn);
        assert.ok(now.busy >= 0 && now.busy <= 1, `busy ${now.busy}`);
        // Every habit is inside the close-up (which opens about 2 s before the delivery).
        if (tau < opens - 1e-9) assert.equal(now.busy, 0, `busy at ${tau.toFixed(3)}`);
        // Unbroken, and never quicker than a real swing.
        const step = apart(last.pose, now.pose);
        assert.ok(step <= quickest + 1e-9, `a jump of ${step.toFixed(3)} at ${tau.toFixed(3)}`);
        busyAtAll = Math.max(busyAtAll, now.busy);
        last = now;
      }
      const doing = routine.swings > 0 || routine.tap || routine.touch !== null;
      assert.equal(busyAtAll > 0, doing, JSON.stringify(routine));
      // Done a moment before the close-up hands over to the battery shot.
      const done = batterRoutine(routine, -ROUTINE_LEAD - 0.05, STANCE_POSE, swing, turn);
      assert.equal(done.busy, 0);
      assert.ok(apart(done.pose, STANCE_POSE) < 1e-9);
    }
  // More habits than the close-up has time for: a different few at different at-bats.
  const many: Routine = { swings: 2, tap: true, touch: 'helmet', gesture: null, nod: false };
  const shownAt = (turn: number) =>
    [-1.9, -1.7, -1.5, -1.3, -1.1]
      .map((tau) => JSON.stringify(batterRoutine(many, tau, STANCE_POSE, swing, turn).pose))
      .join();
  assert.notEqual(shownAt(0), shownAt(1));
});

test('the pitcher looks in, makes the gesture and nods, and is set by the delivery', () => {
  const set = pitcherSet();
  for (const routine of ROUTINES) {
    let last = pitcherRoutine(routine, -3, set);
    for (let tau = -3; tau <= 0; tau += 1 / 120) {
      const now = pitcherRoutine(routine, tau, set);
      const step = apart(last, now);
      assert.ok(step < 0.065, `a jump of ${step.toFixed(3)} at ${tau.toFixed(3)}`);
      last = now;
    }
    // Set by the delivery, which then goes on from there.
    assert.ok(apart(pitcherRoutine(routine, 0, set), set) < 1e-9);
    assert.ok(apart(pitcherRoutine(routine, -0.05, set), set) < 1e-9);
  }
  // A gesture is seen: the hand goes up to the cap.
  const cap = pitcherRoutine({ ...ROUTINES[0]!, gesture: 'cap' }, -ROUTINE_LEAD + 0.27, set);
  assert.ok(cap.handR.w > set.handR.w + 0.4, `hand at ${cap.handR.w}`);
});

test('the league has every habit, and most batters have one', () => {
  const routines = PLAYERS.map((player) => formOf(player).routine);
  const batters = FIELDERS.map((player) => formOf(player).routine);
  const some = (test: (routine: Routine) => boolean) => routines.some(test);
  assert.ok(some((routine) => routine.swings === 2));
  assert.ok(some((routine) => routine.tap));
  assert.ok(some((routine) => routine.touch === 'helmet'));
  assert.ok(some((routine) => routine.touch === 'gloves'));
  for (const gesture of ['cap', 'brow', 'sleeve'] as const)
    assert.ok(
      some((routine) => routine.gesture === gesture),
      gesture,
    );
  const habitual = batters.filter(
    (routine) => routine.swings > 0 || routine.tap || routine.touch !== null,
  ).length;
  assert.ok(habitual / batters.length > 0.7, `${habitual} of ${batters.length}`);
});

// ---- Home runs ---------------------------------------------------------------------------

test('the bat after a home run: dropped, tossed or flipped, and lying flat once down', () => {
  for (const side of ['R', 'L'] as const) {
    for (const kind of ['drop', 'toss', 'flip'] as const) {
      assert.equal(batAfterSwing(kind, side, 0.2), null, 'still in the hands');
      const down = batAfterSwing(kind, side, 2.5)!;
      assert.ok(down.knob.z < 0.05 && down.tip.z < 0.05, `${kind} lies flat`);
      const length = Math.hypot(
        down.tip.x - down.knob.x,
        down.tip.y - down.knob.y,
        down.tip.z - down.knob.z,
      );
      assert.ok(Math.abs(length - 0.84) < 0.1, `${kind} keeps its length ${length}`);
      // In the air, it moves smoothly (no jumps between frames) and stays above the ground.
      let last: ReturnType<typeof batAfterSwing> = null;
      let highest = 0;
      for (let t = 0.43; t < 2.5; t += 1 / 60) {
        const now = batAfterSwing(kind, side, t)!;
        highest = Math.max(highest, now.knob.z, now.tip.z);
        if (last) {
          const jump = Math.hypot(now.knob.x - last.knob.x, now.knob.y - last.knob.y);
          assert.ok(jump < 0.4, `${kind} jumps ${jump.toFixed(2)} at ${t.toFixed(2)}`);
        }
        last = now;
      }
      if (kind === 'flip') assert.ok(highest > 3, `a flip goes high: ${highest.toFixed(2)}`);
      if (kind === 'toss') assert.ok(highest < 2, `a toss stays low: ${highest.toFixed(2)}`);
    }
    // Tossed and flipped bats land on the batter's own side of the plate, further off.
    const lie = (kind: 'drop' | 'flip') => batAfterSwing(kind, side, 3)!.knob.x;
    assert.equal(Math.sign(lie('flip') - lie('drop')), side === 'R' ? 1 : -1);
  }
});

test('a hitter who admires the drive sets off later, and is at the plate a moment', () => {
  const games = playedGames(8, 7);
  let checked = 0;
  for (const game of games)
    for (const frame of game.frames) {
      if (frame.result !== 'HR' || checked >= 6) continue;
      const fence = fenceProfile(BALLPARKS[game.homeKey as TeamKey]);
      const scriptWith = (bat: 'drop' | 'toss' | 'flip') => {
        const style = styleFor('test:slugger');
        return buildPlayScript(game.gameId, frame, 'R', fence, true, (actor) =>
          actor.role === 'batter' || actor.id === 'batter'
            ? { ...style, celebrate: { ...style.celebrate, bat } }
            : undefined,
        );
      };
      const startOf = (script: ReturnType<typeof scriptWith>) => {
        const batter = script.actors.find((actor) => actor.id === 'batter')!;
        return batter.moves.find((move) => move.action === 'trot')!.t0;
      };
      const plain = scriptWith('drop');
      for (const bat of ['toss', 'flip'] as const) {
        const admired = scriptWith(bat);
        assert.ok(
          Math.abs(startOf(admired) - startOf(plain) - ADMIRE[bat]) < 1e-6,
          `${bat}: ${startOf(admired)} vs ${startOf(plain)}`,
        );
        // The trot itself is no slower: only the start moves.
        assert.ok(Math.abs(admired.duration - plain.duration - ADMIRE[bat]) < 0.05);
      }
      const batter = plain.actors.find((actor) => actor.id === 'batter')!;
      assert.ok(
        batter.moves.some((move) => move.action === 'homePlate'),
        'at the plate',
      );
      checked++;
    }
  assert.ok(checked > 0, 'a home run in the games');
});

test('the gestures start and end in the trot and the stand', () => {
  const trot = runPose(0.3, 0.55);
  for (const kind of ['none', 'pump', 'point'] as const) {
    assert.ok(apart(trotGesture(trot, kind, 0), trot) < 1e-9);
    assert.ok(apart(trotGesture(trot, kind, 1), trot) < 1e-9);
  }
  assert.ok(trotGesture(trot, 'pump', 0.6).handR.w > trot.handR.w + 0.3, 'a fist up');
  for (const kind of ['step', 'jump', 'point', 'clap'] as const) {
    let last = homePlatePose(kind, 0);
    for (let k = 0; k <= 1; k += 1 / 60) {
      const now = homePlatePose(kind, k);
      assert.ok(apart(last, now) < 0.12, `${kind} at ${k.toFixed(2)}`);
      last = now;
    }
  }
  // The arms go up for a jump or a point to the sky (the move to the jog off is carried over
  // by the figure's own settling: broadcastScene.ts).
  for (const kind of ['jump', 'point'] as const)
    assert.ok(homePlatePose(kind, 0.5).handR.w > 1.7, `${kind} arms up`);
});

// ---- The form the user pins (Player.motion) -------------------------------------------------

test('a pinned form shows, and nothing else about the player changes', () => {
  const batter = FIELDERS[3]!;
  const pitcher = PITCHERS[3]!;
  const base = formOf(batter);
  const pinned = (motion: Player['motion'], player = batter) =>
    styleFor(player.id, lookOf({ ...player, motion }));
  for (const legKick of ['high', 'lift', 'toe', 'slide'] as const) {
    const style = pinned({ legKick });
    assert.equal(style.kind.legKick, legKick);
    assert.equal(style.kind.bat, base.kind.bat);
    assert.equal(style.celebrate.bat, base.celebrate.bat);
    assert.deepEqual(style.routine, base.routine);
  }
  for (const bat of ['flat', 'angled', 'tall'] as const) {
    const style = pinned({ bat });
    assert.equal(style.kind.bat, bat);
    if (bat === 'flat') assert.ok(style.stance.flat > 0 && style.stance.tall === 0);
    if (bat === 'tall') assert.ok(style.stance.tall > 0 && style.stance.flat === 0);
    if (bat === 'angled') assert.ok(style.stance.tall === 0 && style.stance.flat === 0);
    assert.equal(style.kind.legKick, base.kind.legKick);
  }
  for (const oneHand of [true, false]) assert.equal(pinned({ oneHand }).swing.oneHand, oneHand);
  for (const homeRunBat of ['drop', 'toss', 'flip'] as const)
    assert.equal(pinned({ homeRunBat }).celebrate.bat, homeRunBat);
  assert.equal(pinned({ throws: '左' }).throws, 'L');
  assert.equal(pinned({ throws: '右' }).throws, 'R');
  for (const arm of ['over', 'three', 'side', 'under'] as const) {
    const style = pinned({ arm }, pitcher);
    assert.equal(style.kind.arm, arm);
    // The pitcher's own hand is the data's, whatever is pinned.
    assert.equal(
      pinned({ arm, throws: pitcher.hand?.th === '左' ? '右' : '左' }, pitcher).throws,
      pitcher.hand?.th === '左' ? 'L' : 'R',
    );
  }
  // The slot runs from over the top (0) to submarine (3).
  assert.ok(
    pinned({ arm: 'over' }, pitcher).delivery.slot < pinned({ arm: 'side' }, pitcher).delivery.slot,
  );
  assert.ok(
    pinned({ arm: 'side' }, pitcher).delivery.slot <
      pinned({ arm: 'under' }, pitcher).delivery.slot,
  );
  // Pinned or not, the same player in the same way, drawn from nothing but the player.
  withRandomSource(
    () => {
      throw new Error('a pinned form drew from the game dice');
    },
    () => styleFor(`again:${batter.id}`, lookOf({ ...batter, motion: { legKick: 'toe' } })),
  );
});

test('only the forms the broadcast knows are kept from a save', () => {
  assert.equal(motionOf(undefined), undefined);
  assert.equal(motionOf('over'), undefined);
  assert.equal(motionOf({}), undefined);
  assert.equal(motionOf({ arm: 'windmill', throws: 'R', oneHand: 'yes' }), undefined);
  assert.deepEqual(motionOf({ arm: 'side', legKick: 'kick', oneHand: false, extra: 1 }), {
    arm: 'side',
    oneHand: false,
  });
  const batter = FIELDERS[5]!;
  const odd = { ...batter, motion: { legKick: 'moonwalk' } } as unknown as Player;
  assert.deepEqual(formOf(odd), formOf(batter));
});

test('the player detail lists the form, pins a kind and lets it go again', () => {
  const batter = FIELDERS[7]!;
  const pitcher = PITCHERS[7]!;
  const rows = formRows(batter);
  assert.deepEqual(
    rows.map((row) => row.key),
    ['legKick', 'bat', 'oneHand', 'homeRunBat', 'throws'],
  );
  assert.deepEqual(
    formRows(pitcher).map((row) => row.key),
    ['arm'],
  );
  for (const row of rows) {
    assert.equal(row.pinned, '');
    assert.equal(row.current, row.auto);
    assert.ok(row.options.length >= 2);
  }
  // Pin a submarine pitcher, then let it go.
  const under = withMotion(pitcher, 'arm', 'under');
  assert.deepEqual(under.motion, { arm: 'under' });
  assert.equal(formRows(under)[0]!.current, 'アンダースロー');
  assert.equal(formRows(under)[0]!.pinned, 'under');
  const back = withMotion(under, 'arm', '');
  assert.equal('motion' in back, false);
  assert.deepEqual(formOf(back), formOf(pitcher));
  // The finish is a yes or no, kept as one.
  const oneHand = withMotion(batter, 'oneHand', 'one');
  assert.deepEqual(oneHand.motion, { oneHand: true });
  assert.equal(formOf(oneHand).swing.oneHand, true);
  const both = withMotion(withMotion(batter, 'throws', '左'), 'homeRunBat', 'flip');
  assert.deepEqual(both.motion, { throws: '左', homeRunBat: 'flip' });
  assert.equal('motion' in withoutMotion(both), false);
  // The habits in words.
  assert.ok(routineText(batter).length > 0);
  assert.ok(routineText(pitcher).length > 0);
  assert.match(celebrationText(withMotion(batter, 'homeRunBat', 'flip')), /高く放り投げて/);
});

// ---- Age and 調子 --------------------------------------------------------------------------

test('age and 調子 change how big the moves are, never the kind of form', () => {
  const kinds = (style: Style) => ({
    kind: style.kind,
    throws: style.throws,
    oneHand: style.swing.oneHand,
    bat: style.celebrate.bat,
    tap: style.routine.tap,
    touch: style.routine.touch,
    gesture: style.routine.gesture,
    nod: style.routine.nod,
  });
  for (const player of [...FIELDERS.slice(0, 40), ...PITCHERS.slice(0, 20)]) {
    const at = (age: number, condition: number) =>
      styleFor(player.id, lookOf({ ...player, age, form: condition }));
    const young = at(21, 0);
    const old = at(38, 0);
    const hot = at(28, 10);
    const cold = at(28, -10);
    for (const other of [old, hot, cold]) assert.deepEqual(kinds(other), kinds(young));
    // An older player lifts the leg less and waggles less; a hot one waggles more.
    assert.ok(old.swing.lift < young.swing.lift, `${player.id} lift`);
    assert.ok(old.delivery.kick < young.delivery.kick, `${player.id} kick`);
    assert.ok(old.stance.waggle <= young.stance.waggle, `${player.id} waggle by age`);
    assert.ok(hot.stance.waggle >= cold.stance.waggle, `${player.id} waggle by 調子`);
    assert.ok(hot.mood > 0 && cold.mood < 0 && at(28, 0).mood === 0);
    // A slump brings an extra practice swing (up to two).
    assert.ok(cold.routine.swings >= at(28, 0).routine.swings);
  }
  const veteran = { ...FIELDERS[1]!, age: 36 };
  assert.match(formMoodText(veteran) ?? '', /年齢とともに/);
  assert.match(formMoodText({ ...FIELDERS[1]!, age: 28, form: 7 }) ?? '', /好調/);
  assert.equal(formMoodText({ ...FIELDERS[1]!, age: 28, form: 0 }), null);
});
