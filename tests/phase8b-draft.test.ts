// 8b ドラフト: the user's scouts can be sent to watch a prospect again (スカウト派遣), which
// narrows the estimates; and a contested first-round pick is decided by the envelope the user
// draws from the lottery box (抽選箱), the other clubs taking the envelopes left. A save keeps
// a lottery still waiting on the user's envelope, and the visits made.
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  calcStandings,
  configureRandom,
  displayOVR,
  generateDraftProspects,
  generateSchedule,
  initTeams,
  resetRandom,
  SCOUT_VISIT_BALANCE,
  scoutProspectForClub,
  type FirstRoundWaveResult,
  type Player,
  type TeamKey,
} from '../src/engine';
import {
  automaticEnvelope,
  drawLotteryEnvelope,
  firstRoundBids,
  lotteryKey,
  scoutVisitBlocker,
  scoutVisitsLeft,
  withLotteryWinner,
  withScoutVisit,
  type LotteryOutcome,
} from '../src/state/draftBoard';
import { openOffseasonProgress } from '../src/state/offseasonProgress';
import { SettingsProvider } from '../src/state/settings';
import { migrateSaveData } from '../src/state/storage';
import { DraftLotteryModal } from '../src/components/screens/draft/DraftLotteryModal';
import { ProspectPanel } from '../src/components/screens/draft/ProspectPanel';

(globalThis as { React?: typeof React }).React = React;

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

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

const prospects: Player[] = withSeed(8501, () => generateDraftProspects());
const width = (range: readonly [number, number]) => range[1] - range[0];

test('a scouting visit narrows the estimates and brings them closer; none changes nothing', () => {
  let baseWidth = 0;
  let twiceWidth = 0;
  let baseError = 0;
  let twiceError = 0;
  for (const player of prospects) {
    const base = scoutProspectForClub(player, 'giants', 60, 2026);
    assert.deepEqual(scoutProspectForClub(player, 'giants', 60, 2026, undefined, 0), base);
    const once = scoutProspectForClub(player, 'giants', 60, 2026, undefined, 1);
    const twice = scoutProspectForClub(player, 'giants', 60, 2026, undefined, 2);
    // No more than two visits count.
    assert.deepEqual(scoutProspectForClub(player, 'giants', 60, 2026, undefined, 5), twice);
    for (const [wider, narrower] of [
      [base, once],
      [once, twice],
    ] as const) {
      assert.ok(width(narrower.ovrRange) <= width(wider.ovrRange), player.name);
      assert.ok(width(narrower.potRange) <= width(wider.potRange), player.name);
      assert.ok(
        ['C', 'B', 'A', 'S'].indexOf(narrower.confidenceTier) >=
          ['C', 'B', 'A', 'S'].indexOf(wider.confidenceTier),
      );
    }
    for (const view of [once, twice]) {
      assert.ok(view.ovrRange[0] <= view.estimatedOvr && view.estimatedOvr <= view.ovrRange[1]);
      assert.ok(
        view.potRange[0] <= view.estimatedPotOvr && view.estimatedPotOvr <= view.potRange[1],
      );
    }
    const truth = displayOVR(player, player.isP ? undefined : player.pos);
    baseWidth += width(base.potRange);
    twiceWidth += width(twice.potRange);
    baseError += Math.abs(base.estimatedOvr - truth);
    twiceError += Math.abs(twice.estimatedOvr - truth);
  }
  assert.ok(twiceWidth < baseWidth * 0.5, `${twiceWidth} vs ${baseWidth}`);
  assert.ok(twiceError < baseError * 0.5, `${twiceError} vs ${baseError}`);
});

test('the scouts go out three times a draft, at most twice to one prospect', () => {
  assert.equal(SCOUT_VISIT_BALANCE.perDraft, 3);
  let visits: Record<string, number> = {};
  assert.equal(scoutVisitsLeft(visits), 3);
  visits = withScoutVisit(withScoutVisit(visits, 'a'), 'a');
  assert.deepEqual(visits, { a: 2 });
  assert.match(scoutVisitBlocker(visits, 'a') ?? '', /同じ選手への派遣は2回まで/);
  assert.deepEqual(withScoutVisit(visits, 'a'), visits);
  visits = withScoutVisit(visits, 'b');
  assert.equal(scoutVisitsLeft(visits), 0);
  assert.match(scoutVisitBlocker(visits, 'c') ?? '', /1回のドラフトで3回まで/);
  assert.deepEqual(withScoutVisit(visits, 'c'), visits);
});

test('the envelope the user draws decides the lot, one chance in the number of clubs', () => {
  const bidders: TeamKey[] = ['tigers', 'giants', 'hawks', 'lions'];
  const wins = [0, 0, 0, 0];
  const trials = 4000;
  for (let index = 0; index < trials; index += 1) {
    const key = lotteryKey(2026, 1, `p${index}`);
    let userWins = 0;
    let others: TeamKey[] | null = null;
    for (let chosen = 0; chosen < bidders.length; chosen += 1) {
      const draw = drawLotteryEnvelope(bidders, 'giants', chosen, key);
      assert.deepEqual(draw, drawLotteryEnvelope(bidders, 'giants', chosen, key), 'sealed');
      assert.deepEqual([...draw.envelopes].sort(), [...bidders].sort(), 'one envelope a club');
      assert.equal(draw.envelopes[chosen], 'giants');
      assert.equal(draw.winner, draw.envelopes[draw.winningEnvelope]);
      // The other clubs draw in the same order, wherever the user's envelope was.
      const rest = draw.envelopes.filter((teamKey) => teamKey !== 'giants');
      if (others) assert.deepEqual(rest, others);
      others = rest;
      if (draw.winner === 'giants') {
        userWins += 1;
        wins[chosen]! += 1;
      }
    }
    // The winning lot is sealed in one envelope: exactly one choice wins it.
    assert.equal(userWins, 1);
    const automatic = automaticEnvelope(bidders, key);
    assert.ok(automatic >= 0 && automatic < bidders.length);
    assert.equal(automatic, automaticEnvelope(bidders, key));
  }
  for (const count of wins) assert.ok(Math.abs(count / trials - 0.25) < 0.03, `${count}`);
});

test('the club the envelope names takes the prospect; the one the engine drew bids again', () => {
  const [first, second] = prospects;
  const result: FirstRoundWaveResult = {
    picks: [
      { ...first!, teamKey: 'tigers', round: 1 },
      { ...second!, teamKey: 'hawks', round: 1 },
    ],
    unresolvedTeams: ['giants', 'lions'],
    bids: { [first!.id]: ['tigers', 'giants', 'lions'], [second!.id]: ['hawks'] },
  };
  const won = withLotteryWinner(result, first!.id, 'giants');
  assert.equal(won.picks[0]!.teamKey, 'giants');
  assert.equal(won.picks[1], result.picks[1]);
  assert.deepEqual([...won.unresolvedTeams].sort(), ['lions', 'tigers']);
  assert.equal(firstRoundBids(won, 1)[0]!.winner, 'giants');
  // The same winner, or a club that did not bid: nothing changes.
  assert.equal(withLotteryWinner(result, first!.id, 'tigers'), result);
  assert.equal(withLotteryWinner(result, first!.id, 'hawks'), result);
});

function draftSave() {
  return withSeed(8502, () => {
    const teams = initTeams();
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
      ...game,
      played: true,
      hs: 3,
      as: 2,
    }));
    const progress = openOffseasonProgress({
      teams,
      year: 2026,
      seasonStats: {},
      outcome: { standings: calcStandings([]), champion: 'hawks', runnerUp: 'tigers' },
      playerTeam: 'giants',
      overseas: [],
    });
    const save = migrateSaveData({
      teams,
      playerTeam: 'giants',
      viewTeam: 'giants',
      season: { year: 2026, schedule },
      standings: calcStandings(schedule),
      lineup: [],
      championHistory: [{ year: 2026, champion: 'hawks', runnerUp: 'tigers' }],
    });
    assert.ok(save);
    return { progress, save };
  });
}

test('a save keeps a lottery waiting on the user’s envelope, and the visits made', () => {
  const { progress, save } = draftSave();
  const [first, second] = prospects;
  const pendingDraw = {
    wave: 1,
    picks: [
      { id: first!.id, teamKey: 'tigers' as TeamKey },
      { id: second!.id, teamKey: 'hawks' as TeamKey },
    ],
    unresolvedTeams: ['giants' as TeamKey],
    bids: { [first!.id]: ['tigers', 'giants'] as TeamKey[], [second!.id]: ['hawks'] as TeamKey[] },
  };
  const draft = {
    round: 1,
    initialProspects: prospects,
    prospects,
    picks: [],
    pendingFirstRoundTeams: ['giants', 'tigers', 'hawks'] as TeamKey[],
    bids: [],
    waves: 0,
    lottery: null,
    finished: null,
    ceremony: {
      outcome: null,
      prospectId: first!.id,
      pickCount: 0,
      bidCount: 0,
      prospectIds: prospects.map((player) => player.id),
      round: 1,
      pendingDraw,
    },
    scoutVisits: { [first!.id]: 2, [second!.id]: 1, broken: 'x', none: 0 },
  };
  const load = (value: unknown) =>
    migrateSaveData({ ...save, offseason: { ...progress, phase: 'draft', draft: value } })
      ?.offseason?.draft;
  const loaded = load(draft);
  assert.deepEqual(loaded?.ceremony?.pendingDraw, pendingDraw);
  assert.equal(loaded?.ceremony?.outcome, null);
  assert.deepEqual(loaded?.scoutVisits, { [first!.id]: 2, [second!.id]: 1 });
  // A wait naming a player outside the class, or one with nothing to wait on, is dropped.
  const stranger = {
    ...draft,
    ceremony: {
      ...draft.ceremony,
      pendingDraw: { ...pendingDraw, picks: [{ id: 'nobody', teamKey: 'tigers' }] },
    },
  };
  assert.equal(load(stranger)?.ceremony, undefined);
  const empty = { ...draft, ceremony: { ...draft.ceremony, pendingDraw: undefined } };
  assert.equal(load(empty)?.ceremony, undefined);
  // An older save, its lottery drawn beforehand, loads as it did.
  const older = {
    ...draft,
    scoutVisits: undefined,
    ceremony: {
      ...draft.ceremony,
      pendingDraw: undefined,
      outcome: { won: true, contested: true, wave: 1, headline: '抽選', detail: '', others: [] },
    },
  };
  assert.equal(load(older)?.ceremony?.outcome?.won, true);
  assert.equal(load(older)?.ceremony?.pendingDraw, undefined);
  assert.equal(load(older)?.scoutVisits, undefined);
});

const renderModal = (outcome: LotteryOutcome | null) =>
  renderToStaticMarkup(
    createElement(
      SettingsProvider,
      null,
      createElement(DraftLotteryModal, {
        outcome,
        bidders: ['tigers', 'giants', 'hawks'],
        wave: 1,
        prospect: prospects[0]!,
        scouting: null,
        playerTeam: 'giants',
        onDraw: () => {},
        onClose: () => {},
      }),
    ),
  );

test('the lottery box waits on the user’s envelope, and the reveal names who drew each', () => {
  const waiting = renderModal(null);
  assert.match(waiting, /くじ 3/);
  assert.match(waiting, /選んだ封筒で結果が決まります/);
  assert.match(waiting, /おまかせで引く/);
  const draw = drawLotteryEnvelope(['tigers', 'giants', 'hawks'], 'giants', 1, 'render');
  const drawn = renderModal({
    won: draw.winner === 'giants',
    contested: true,
    wave: 1,
    headline: '抽選',
    detail: '抽選の結果',
    others: [],
    bidders: ['tigers', 'giants', 'hawks'],
    winner: draw.winner,
    playerTeam: 'giants',
    draw,
  });
  // Resumed after the draw: the result, not the envelopes again.
  assert.doesNotMatch(drawn, /番目の抽選封筒を引く/);
  assert.match(drawn, /draft-ceremony__lots/);
  assert.equal(drawn.split('>当たり<').length - 1, 1);
  assert.equal(drawn.split('>白紙<').length - 1, 2);
  assert.match(drawn, /（自軍）/);
});

test('the scouting sheet sends the scouts, and says when it cannot', () => {
  const [first] = prospects;
  const render = (scoutVisits: Record<string, number>) =>
    renderToStaticMarkup(
      createElement(ProspectPanel, {
        prospects,
        pool: prospects,
        round: 1,
        playerTeam: 'giants',
        scoutingPower: 60,
        selectedId: first!.id,
        onSelect: () => {},
        onPick: () => {},
        onDetail: () => {},
        accent: '#f00',
        scoutVisits,
        onScout: () => {},
      }),
    );
  const fresh = render({});
  assert.match(fresh, /スカウトを派遣（残り3回）/);
  assert.match(fresh, /推定の幅が半分になります/);
  const twice = render({ [first!.id]: 2 });
  assert.match(twice, /スカウトを派遣（残り1回）/);
  assert.match(twice, /同じ選手への派遣は2回までです。/);
  assert.match(twice, />派遣2</);
  assert.match(twice, /<button[^>]*disabled=""[^>]*aria-label="[^"]+にスカウトを派遣する/);
});
