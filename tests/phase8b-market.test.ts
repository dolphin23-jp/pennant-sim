// 8b 冬の市場: the winter's market steps can be visited again from the trades, and the
// choices that used to be final at one press are confirmed first and can be taken back
// within the winter: a trade made (the players and the cash return), a foreign player let
// go (called back on the contract he had). A save keeps what an undo needs.
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  calcStandings,
  configureRandom,
  financeOf,
  generateSchedule,
  genForeignMarket,
  initTeams,
  isForeignPlayer,
  resetRandom,
  type Player,
  type Team,
  type TeamKey,
  type Teams,
} from '../src/engine';
import { FOREIGN_PLAYER_BALANCE } from '../src/data';
import {
  applyTrade,
  foreignRecallBlocker,
  recallForeignPlayer,
  releaseForeignPlayer,
  tradeUndoBlocker,
  undoTrade,
  type TradeOffer,
} from '../src/state/offseason';
import { openOffseasonProgress } from '../src/state/offseasonProgress';
import { migrateSaveData } from '../src/state/storage';
import { TradeScreen } from '../src/components/screens/TradeScreen';
import { ForeignRosterPanel } from '../src/components/screens/offseason/ForeignRosterPanel';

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

const playerTeam: TeamKey = 'giants';
const fromTeam: TeamKey = 'tigers';
const idsOf = (team: Team) =>
  [...team.pitchers, ...team.fielders].map((player) => `${player.id}:${player.tk}`).sort();
const withReserve = (team: Team, reserve: number): Team => ({
  ...team,
  finance: { ...financeOf(team), reserve },
});

/** A 2-for-1 with cash from the club: the trade the screen makes, `paid` recorded. */
function madeTrade(): { before: Teams; after: Teams; offer: TradeOffer } {
  return withSeed(8301, () => {
    const opened = initTeams();
    const before: Teams = {
      ...opened,
      [playerTeam]: withReserve(opened[playerTeam], 1_000),
      [fromTeam]: withReserve(opened[fromTeam], 50_000),
    };
    const offer: TradeOffer = {
      id: `${fromTeam}:test`,
      fromTeam,
      give: [before[fromTeam].fielders[0]!, before[fromTeam].pitchers[0]!],
      receive: [before[playerTeam].fielders[0]!],
      cash: 300,
      summary: 'test trade',
    };
    const after = applyTrade(before, playerTeam, offer);
    assert.notEqual(after, before, 'the trade is made');
    const paid =
      (financeOf(after[playerTeam]).reserve ?? 0) - (financeOf(before[playerTeam]).reserve ?? 0);
    assert.equal(paid, 300);
    return { before, after, offer: { ...offer, paid } };
  });
}

test('a trade made this winter can be taken back: the players and the cash return', () => {
  const { before, after, offer } = madeTrade();
  assert.equal(tradeUndoBlocker(after, playerTeam, offer), null);
  const undone = undoTrade(after, playerTeam, offer);
  for (const key of [playerTeam, fromTeam]) {
    assert.deepEqual(idsOf(undone[key]), idsOf(before[key]), `${key}'s roster is as it was`);
    assert.equal(financeOf(undone[key]).reserve, financeOf(before[key]).reserve);
  }
  // Taking it back twice changes nothing.
  assert.ok(tradeUndoBlocker(undone, playerTeam, offer));
  assert.equal(undoTrade(undone, playerTeam, offer), undone);
});

test('a trade cannot be taken back once its players or its cash have moved on', () => {
  const { after, offer } = madeTrade();
  // One of the players acquired is no longer with the club.
  const gone: Teams = {
    ...after,
    [playerTeam]: {
      ...after[playerTeam],
      fielders: after[playerTeam].fielders.filter((player) => player.id !== offer.give[0]!.id),
    },
  };
  assert.match(tradeUndoBlocker(gone, playerTeam, offer) ?? '', /そろっていません/);
  assert.equal(undoTrade(gone, playerTeam, offer), gone);
  // The cash received has been spent.
  const spent: Teams = { ...after, [playerTeam]: withReserve(after[playerTeam], 100) };
  assert.match(tradeUndoBlocker(spent, playerTeam, offer) ?? '', /金銭/);
  // A trade where the user paid: the club must still hold the cash to return it.
  const paidOut: TradeOffer = { ...offer, paid: -500 };
  const broke: Teams = { ...after, [fromTeam]: withReserve(after[fromTeam], 0) };
  assert.match(tradeUndoBlocker(broke, playerTeam, paidOut) ?? '', /相手球団/);
});

/** The giants with one foreign player from the market, let go (自由契約). */
function releasedForeign(): { kept: Teams; teams: Teams; player: Player } {
  return withSeed(8302, () => {
    const opened = initTeams();
    const player: Player = { ...genForeignMarket(2026, opened)[0]!, tk: playerTeam };
    assert.ok(isForeignPlayer(player));
    const team = opened[playerTeam];
    const kept: Teams = {
      ...opened,
      [playerTeam]: player.isP
        ? { ...team, pitchers: [...team.pitchers, player] }
        : { ...team, fielders: [...team.fielders, player] },
    };
    const result = releaseForeignPlayer(kept, playerTeam, player.id);
    assert.equal(result.released?.id, player.id);
    return { kept, teams: result.teams, player };
  });
}

test('a foreign player let go this winter can be called back on the contract he had', () => {
  const { kept, teams, player } = releasedForeign();
  assert.equal(foreignRecallBlocker(teams, playerTeam, player), null);
  const recalled = recallForeignPlayer(teams, playerTeam, player);
  assert.deepEqual(recalled.recalled, player, 'nothing about him changes');
  assert.deepEqual(idsOf(recalled.teams[playerTeam]), idsOf(kept[playerTeam]));
  // Once back, he cannot be called back again.
  assert.match(foreignRecallBlocker(recalled.teams, playerTeam, player) ?? '', /契約/);
  assert.equal(recallForeignPlayer(recalled.teams, playerTeam, player).recalled, null);

  // Not past the foreign registrations.
  const filler = (index: number): Player => ({ ...player, id: `filler-${index}` });
  const team = teams[playerTeam];
  const count = [...team.pitchers, ...team.fielders].filter(isForeignPlayer).length;
  const full: Teams = {
    ...teams,
    [playerTeam]: {
      ...team,
      pitchers: [
        ...team.pitchers,
        ...Array.from({ length: FOREIGN_PLAYER_BALANCE.registeredLimit - count }, (_, index) =>
          filler(index),
        ),
      ],
    },
  };
  assert.match(foreignRecallBlocker(full, playerTeam, player) ?? '', /外国人登録/);
  assert.equal(recallForeignPlayer(full, playerTeam, player).recalled, null);
});

test('the trade step offers the way back to the markets, and 取り消す on each trade made', () => {
  const { after, offer } = madeTrade();
  const finances = { payroll: 0, budget: 0, reserve: 0, compensation: 0 };
  const render = (blocker: string | null) =>
    renderToStaticMarkup(
      createElement(TradeScreen, {
        offers: [],
        accepted: [offer],
        withdrawn: [],
        team: after[playerTeam],
        playerTeam,
        finances,
        undoBlockers: { [offer.id]: blocker },
        onAccept: () => {},
        onUndo: () => {},
        onSkip: () => {},
        onRevisit: () => {},
        onSelectPlayer: () => {},
      }),
    );
  const html = render(null);
  assert.match(html, /戻る：FA/);
  assert.match(html, /戻る：外国人/);
  assert.match(html, /次へ：ドラフト/);
  assert.match(html, /トレードの段階を終えるまでは取り消せます/);
  assert.match(html, /aria-label="[^"]+とのトレードを取り消す"/);
  const blocked = render('受け取った金銭が、もう手元に残っていません。');
  assert.match(blocked, /受け取った金銭が、もう手元に残っていません。/);
  const disabledCount = (markup: string) => markup.split('disabled=""').length - 1;
  assert.equal(disabledCount(blocked), disabledCount(html) + 1, '取り消す is disabled');

  const { player } = releasedForeign();
  const panel = renderToStaticMarkup(
    createElement(ForeignRosterPanel, {
      players: [],
      limit: FOREIGN_PLAYER_BALANCE.registeredLimit,
      onRelease: () => {},
      recalls: [{ player, blocker: null }],
      onRecall: () => {},
      onSelectPlayer: () => {},
    }),
  );
  assert.match(panel, /この冬に自由契約にした外国人/);
  assert.match(panel, /呼び戻す/);
  assert.doesNotMatch(panel, /呼び戻すことはできません/);
});

test('a save keeps the market revisit and the cash a trade moved', () => {
  const { progress, save } = withSeed(8303, () => {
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
      playerTeam,
      overseas: [],
    });
    const save = migrateSaveData({
      teams,
      playerTeam,
      viewTeam: playerTeam,
      season: { year: 2026, schedule },
      standings: calcStandings(schedule),
      lineup: [],
      championHistory: [{ year: 2026, champion: 'hawks', runnerUp: 'tigers' }],
    });
    return { progress, save };
  });
  assert.ok(save);
  const { offer } = madeTrade();
  const loaded = migrateSaveData({
    ...save,
    offseason: {
      ...progress,
      phase: 'fa',
      marketRevisit: true,
      trades: { open: [], accepted: [offer, { ...offer, id: 'bad', paid: 'x' }], withdrawn: [] },
    },
  })?.offseason;
  assert.equal(loaded?.marketRevisit, true);
  assert.equal(loaded?.trades.accepted[0]?.paid, 300);
  assert.equal(loaded?.trades.accepted[1]?.paid, undefined, 'a broken amount is dropped');
  // An older save opens on the step without the revisit.
  const older = migrateSaveData({ ...save, offseason: { ...progress, phase: 'fa' } })?.offseason;
  assert.equal(older?.marketRevisit, undefined);
});
