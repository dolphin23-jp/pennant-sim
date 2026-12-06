import assert from 'node:assert/strict';
import test from 'node:test';

import { MATURITY_TYPES, SPECIAL_INDEX } from '../src/data/index.ts';
import {
  APTITUDE_STEPS,
  aptitudeForStep,
  aptitudeStepOf,
  breakRatingForLevel,
  currentToPotential,
  describeEdits,
  levelTargets,
  overallOf,
  potentialToCurrent,
  presetKindOf,
  pushEdit,
  redoEdit,
  shiftAbilities,
  shiftToward,
  startHistory,
  undoEdit,
  withParam,
  withPotential,
} from '../src/components/widgets/debugEdit/editModel.ts';
import { breakLevel } from '../src/components/widgets/pitchArsenal.ts';
import { isCloseSwipe, swipeStart } from '../src/components/widgets/playerDetail/swipe.ts';
import {
  DEBUG_POTENTIAL_MAX,
  DEBUG_RATING_MAX,
  DEBUG_RATING_MIN,
  withSpecialLevel,
} from '../src/components/widgets/playerEdit.ts';
import {
  calcOVR,
  configureRandom,
  generateBatter,
  generateDraftProspects,
  generatePitcher,
  initTeams,
  mainRandomState,
  priorTopTeamPlay,
  rebuildAsRookie,
  registerExistingNames,
  resetRandom,
  rookieEligible,
  seededRandom,
  seedMainRandom,
  type Player,
  type RookieRebuildSpec,
  type Teams,
  type YearlyPlayerRecords,
} from '../src/engine/index.ts';

function seededTeams(seed: number): Teams {
  configureRandom(seededRandom(seed));
  try {
    return initTeams();
  } finally {
    resetRandom();
  }
}

const teams = seededTeams(6101);
const veteranBatter = teams.giants.fielders.find((player) => player.age >= 30)!;
const veteranPitcher = teams.giants.pitchers.find((player) => player.age >= 30)!;

const rebuild = (player: Player, spec: RookieRebuildSpec, seed = 1) =>
  rebuildAsRookie(player, spec, { seed, debutYear: 2027 });

test('6a: the fixed growth type, potential class and talent are always the ones asked for', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const maturity = MATURITY_TYPES[seed % MATURITY_TYPES.length]!;
    const plain = rebuild(
      veteranBatter,
      { maturity, potentialClass: 'standard', generationalTalent: false },
      seed,
    );
    assert.equal(plain.mat, maturity);
    assert.equal(plain.potentialClass, 'standard');
    assert.equal(plain.generationalTalent, false);

    const elite = rebuild(veteranPitcher, { potentialClass: 'elite', tier: 'raw' }, seed);
    assert.equal(elite.potentialClass, 'elite');

    // A 規格外素材 is asked for even of a modest prospect, and it is always elite.
    const talent = rebuild(veteranBatter, { generationalTalent: true, tier: 'raw' }, seed);
    assert.equal(talent.generationalTalent, true);
    assert.equal(talent.potentialClass, 'elite');

    // An explicit standard class with the talent left to chance never makes one, even of a
    // 怪物候補 (whose quality would make one in the draft).
    const monster = rebuild(veteranBatter, { tier: 'monster', potentialClass: 'standard' }, seed);
    assert.equal(monster.generationalTalent, false);
    assert.equal(monster.potentialClass, 'standard');
  }
});

test('6a: origin, age, side, position and hands follow the choices', () => {
  const highSchool = rebuild(veteranBatter, { origin: '高卒' });
  assert.equal(highSchool.draftOrigin, '高卒');
  assert.ok(highSchool.age >= 18 && highSchool.age <= 19);
  assert.equal(highSchool.preProHistory?.origin, '高卒');

  const older = rebuild(veteranBatter, { origin: '社会人', age: 27, position: '捕手' });
  assert.equal(older.age, 27);
  assert.equal(older.pos, '捕手');
  assert.ok(older.positions?.length);

  const kept = rebuild(veteranBatter, { position: 'keep' });
  assert.equal(kept.pos, veteranBatter.pos);

  // A position player made again as a pitcher: a role and pitches, no fielding position.
  const pitcher = rebuild(veteranBatter, { isPitcher: true, position: 'クローザー', hand: '左' });
  assert.equal(pitcher.isP, true);
  assert.equal(pitcher.role, 'クローザー');
  assert.equal(pitcher.pos, undefined);
  assert.equal(pitcher.positions, undefined);
  assert.ok((pitcher.p.pitches ?? []).length >= 2);
  assert.equal(pitcher.hand.th, '左');

  const batter = rebuild(veteranPitcher, { isPitcher: false, hand: '両' });
  assert.equal(batter.isP, false);
  assert.equal(batter.role, undefined);
  assert.ok(batter.pos);
  assert.equal(batter.hand.bat, '両');
  // 今と同じ keeps the throwing hand of the pitcher they were.
  assert.equal(
    rebuild(veteranPitcher, { isPitcher: false, hand: 'keep' }).hand.th,
    veteranPitcher.hand.th,
  );
});

test('6a: the player keeps their identity in the game and starts the career over', () => {
  const worn: Player = {
    ...veteranBatter,
    jerseyNumber: 7,
    salary: 32000,
    contractYears: 3,
    serviceYears: 11,
    faExercisedAt: 9,
    injuryDays: 40,
    injurySeverity: 'heavy',
    fatigue: 70,
    form: -6,
    awakeCount: 3,
    growthLog: [{ year: 2025 } as never],
    foreignProfile: { npbSeasons: 3 } as never,
    signedVia: '外国人',
    mlbSeasons: 2,
    popularity: 77,
    temperament: 'bigStage',
  };
  const rookie = rebuild(worn, { origin: '大卒' });
  assert.equal(rookie.id, worn.id);
  assert.equal(rookie.name, worn.name);
  assert.equal(rookie.tk, worn.tk);
  assert.equal(rookie.jerseyNumber, 7);
  assert.equal(rookie.popularity, 77);
  assert.equal(rookie.temperament, 'bigStage');
  assert.equal(rookie.salary, 32000);
  assert.equal(rookie.contractYears, 3);
  assert.equal(rookie.serviceYears, 0);
  assert.equal(rookie.faExercisedAt, undefined);
  assert.equal(rookie.injuryDays, undefined);
  assert.equal(rookie.injurySeverity, undefined);
  assert.equal(rookie.fatigue, 0);
  assert.equal(rookie.form, undefined);
  assert.equal(rookie.awakeCount, 0);
  assert.deepEqual(rookie.growthLog, []);
  assert.equal(rookie.foreignProfile, undefined);
  assert.equal(rookie.signedVia, undefined);
  assert.equal(rookie.mlbSeasons, undefined);
  assert.equal(rookie.rookieSeason, true);
  assert.equal(rookie.registeredYear, 2027);
  assert.equal(rookie.preProHistory?.entryYear, 2027);
  assert.match(rookie.note ?? '', /^大卒・/);

  const paid = rebuild(worn, { origin: '高卒', rookieSalary: true });
  assert.ok(paid.salary! < 5000, `a rookie's salary, not ${paid.salary}`);
  assert.equal(paid.contractYears, 0);
});

test('6a: earlier 一軍 play no longer counts against the 新人王', () => {
  const rookie = rebuild(veteranBatter, { origin: '大卒' });
  const history: YearlyPlayerRecords = {
    2025: [
      {
        playerId: rookie.id,
        stats: { type: 'bat', pa: 520 },
      } as never,
    ],
  };
  const registered = new Map([[rookie.id, rookie.registeredYear!]]);
  assert.equal(rookieEligible(rookie, 2027, priorTopTeamPlay(history, 2027, registered)), true);
  // Without a registration year the old seasons still count (players from older saves).
  assert.equal(rookieEligible(rookie, 2027, priorTopTeamPlay(history, 2027)), false);
});

test('6a: rerolls draw from their own stream: the game, its ids and its names stay put', () => {
  const playersAfter = (rebuilds: number) => {
    seedMainRandom(4242);
    registerExistingNames({});
    const before = mainRandomState();
    for (let seed = 1; seed <= rebuilds; seed += 1)
      rebuild(seed % 2 ? veteranBatter : veteranPitcher, { tier: 'monster' }, seed);
    assert.deepEqual(mainRandomState(), before);
    const made = [
      generateBatter('giants', 24, '遊撃手', 70),
      generatePitcher('giants', 24, 70, '先発'),
    ].map((player) => [player.id, player.name, player.p]);
    resetRandom();
    return made;
  };
  assert.deepEqual(playersAfter(25), playersAfter(0));

  // The same draw makes the same rookie; another draw another one.
  assert.deepEqual(rebuild(veteranBatter, {}, 9), rebuild(veteranBatter, {}, 9));
  assert.notDeepEqual(rebuild(veteranBatter, {}, 9).p, rebuild(veteranBatter, {}, 10).p);
});

test('6a: a 素材の格 makes rookies like the draft prospects with that label', () => {
  const tierLabel = { raw: '大卒・有望株', ready: '大卒・即戦力候補', monster: '大卒・怪物候補' };
  const draftOVRs: Record<string, number[]> = { raw: [], ready: [], monster: [] };
  configureRandom(seededRandom(77));
  for (let classIndex = 0; classIndex < 400; classIndex += 1)
    for (const prospect of generateDraftProspects())
      for (const [tier, label] of Object.entries(tierLabel))
        if (prospect.isP && prospect.note === label) draftOVRs[tier]!.push(calcOVR(prospect));
  resetRandom();

  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  for (const tier of ['raw', 'ready', 'monster'] as const) {
    const rebuiltOVRs = Array.from({ length: 400 }, (_, index) =>
      calcOVR(rebuild(veteranPitcher, { origin: '大卒', tier }, 1000 + index)),
    );
    const draftSample = draftOVRs[tier]!;
    assert.ok(draftSample.length >= 60, `${tier}: ${draftSample.length} draft prospects`);
    const gap = Math.abs(mean(rebuiltOVRs) - mean(draftSample));
    assert.ok(
      gap < 3,
      `${tier}: rebuilt ${mean(rebuiltOVRs).toFixed(1)} vs draft ${mean(draftSample).toFixed(1)}`,
    );
  }
});

test('6a: the editor draft: edits in a row on one control are one undo step', () => {
  const start = startHistory(veteranBatter);
  const pw = Number(veteranBatter.p.pw);
  // One drag: three moves under the same key.
  let history = pushEdit(start, withParam(start.present, 'pw', pw + 3), 'p:pw:drag:1');
  history = pushEdit(history, withParam(history.present, 'pw', pw + 6), 'p:pw:drag:1');
  history = pushEdit(history, withParam(history.present, 'pw', pw + 9), 'p:pw:drag:1');
  // Then a separate tap elsewhere.
  history = pushEdit(history, withParam(history.present, 'sp', 99), 'p:sp:step');
  assert.equal(history.past.length, 2);
  history = undoEdit(history);
  assert.equal(history.present.p.sp, veteranBatter.p.sp);
  assert.equal(history.present.p.pw, pw + 9);
  history = undoEdit(history);
  assert.equal(history.present, veteranBatter);
  assert.equal(undoEdit(history), history);
  history = redoEdit(redoEdit(history));
  assert.equal(history.present.p.sp, 99);
  // A new edit after undoing drops what could be redone.
  history = pushEdit(undoEdit(history), withParam(history.present, 'dc', 10));
  assert.equal(history.future.length, 0);
});

test('6a: values stay in range and potentials never fall below the current value', () => {
  const raised = withParam(veteranBatter, 'pw', 500);
  assert.equal(raised.p.pw, DEBUG_RATING_MAX);
  assert.ok(Number(raised.pot.pw) >= DEBUG_RATING_MAX);
  assert.equal(withParam(veteranBatter, 'pw', -20).p.pw, DEBUG_RATING_MIN);
  assert.equal(withPotential(veteranBatter, 'pw', 0).pot.pw, veteranBatter.p.pw);
  assert.equal(withPotential(veteranBatter, 'pw', 999).pot.pw, DEBUG_POTENTIAL_MAX);

  const shifted = shiftAbilities(veteranPitcher, 5);
  for (const key of ['vel', 'ctrl', 'stam', 'nobi', 'fld'] as const) {
    assert.equal(shifted.p[key], Math.min(DEBUG_RATING_MAX, Number(veteranPitcher.p[key]) + 5));
    assert.ok(Number(shifted.pot[key]) >= Number(shifted.p[key]));
  }
  (shifted.p.pitches ?? []).forEach((pitch, index) => {
    const before = veteranPitcher.p.pitches![index]!;
    assert.equal(pitch.shr, Math.min(DEBUG_RATING_MAX, before.shr + 5));
    assert.equal(pitch.brk, before.brk);
  });

  const level = potentialToCurrent(veteranBatter);
  assert.equal(level.pot.cf, veteranBatter.p.cf);
  const grown = currentToPotential(veteranBatter);
  assert.equal(grown.p.cf, Math.min(DEBUG_RATING_MAX, Number(veteranBatter.pot.cf)));
});

test('6a: the level presets bring the 総合力 to the league’s marks', () => {
  for (const player of [veteranBatter, veteranPitcher]) {
    const targets = levelTargets(teams, presetKindOf(player));
    assert.ok(targets.bench < targets.regular && targets.regular < targets.title);
    assert.ok(targets.title <= targets.elite);
    for (const preset of ['bench', 'regular', 'title', 'elite'] as const) {
      const moved = shiftToward(player, targets[preset]);
      assert.ok(
        Math.abs(overallOf(moved) - targets[preset]) <= 2,
        `${player.isP ? 'pitcher' : 'batter'} ${preset}: ${overallOf(moved)} vs ${targets[preset]}`,
      );
    }
  }
});

test('6a: 変化量 levels and aptitude ranks set the ratings they read as', () => {
  for (let level = 1; level <= 7; level += 1) {
    assert.equal(breakLevel(breakRatingForLevel(level, 0)), level);
    // A rating that already reads the level is kept.
    const inside = breakRatingForLevel(level, 0);
    assert.equal(breakRatingForLevel(level, inside), inside);
  }
  for (const step of APTITUDE_STEPS) {
    const value = aptitudeForStep(step, 0);
    assert.equal(aptitudeStepOf(value), step);
  }
  assert.equal(aptitudeForStep('B', 78), 78);
});

test('6a: the change list holds what was edited, and not values that only follow ability', () => {
  const unset: Player = { ...veteranBatter };
  delete unset.popularity;
  delete unset.salary;
  let edited = withParam(unset, 'pw', Number(unset.p.pw) + 30);
  edited = withSpecialLevel(edited, 'pull', 2);
  const labels = describeEdits(unset, edited).map((change) => change.label);
  assert.ok(labels.includes('長打力'));
  assert.ok(labels.includes(SPECIAL_INDEX.pull!.n));
  // 人気 and 年俸 fall back to values read from ability: they did not change by hand.
  assert.ok(!labels.includes('人気') && !labels.includes('年俸'), labels.join(','));
  assert.ok(describeEdits(unset, { ...edited, popularity: 90 }).some((c) => c.label === '人気'));
  assert.deepEqual(describeEdits(veteranBatter, veteranBatter), []);

  const pitches = veteranPitcher.p.pitches ?? [];
  const withoutLast = {
    ...veteranPitcher,
    p: { ...veteranPitcher.p, pitches: pitches.slice(0, -1) },
  };
  const removed = describeEdits(veteranPitcher, withoutLast);
  assert.ok(removed.some((change) => change.to === '削除'));
});

test('6a: a downward swipe closes 選手詳細 only from the header or the top, never on the editor', () => {
  const at = (where: Partial<Parameters<typeof swipeStart>[2]>) =>
    swipeStart(200, 300, {
      onEditTab: false,
      fromHeader: false,
      atTop: false,
      onControl: false,
      ...where,
    });
  // Pulling a page back up from the middle of it.
  assert.equal(isCloseSwipe(at({}), 200, 650), false);
  assert.equal(isCloseSwipe(at({ fromHeader: true }), 200, 650), true);
  assert.equal(isCloseSwipe(at({ atTop: true }), 200, 650), true);
  // The edit tab, and a drag on a slider, never close.
  assert.equal(isCloseSwipe(at({ onEditTab: true, fromHeader: true }), 200, 650), false);
  assert.equal(isCloseSwipe(at({ onControl: true, atTop: true }), 200, 650), false);
  // Too short, or more sideways than down.
  assert.equal(isCloseSwipe(at({ fromHeader: true }), 200, 360), false);
  assert.equal(isCloseSwipe(at({ fromHeader: true }), 420, 420), false);
});
