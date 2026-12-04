// スカウトの見立て: a club sees a draft prospect, and a foreign player who has yet to play
// in Japan, only through its scouts. A foreign candidate's adaptation is not in the report
// or the asking price; it shows itself once the season is under way.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  configureRandom,
  displayOVR,
  genForeignMarket,
  initTeams,
  isScoutedForeignPlayer,
  marketPlayerCost,
  resetRandom,
  scoutForeignPlayerForClub,
  seededRandom,
  unadaptedPlayer,
  type AccumulatedStats,
  type BatterStats,
  type PitcherStats,
  type Player,
} from '../src/engine';
import {
  FOREIGN_DEBUT_OUTS,
  FOREIGN_DEBUT_PLATE_APPEARANCES,
  createForeignDebutNotices,
} from '../src/state/notices';

const withAdaptation = (player: Player, adaptationFactor: number, npbSeasons = 0): Player => ({
  ...player,
  foreignProfile: {
    origin: 'アメリカ',
    arrivalYear: 2026,
    contractYearsRemaining: 1,
    ...player.foreignProfile,
    npbSeasons,
    adaptationFactor,
  },
});

function foreignMarket(): Player[] {
  configureRandom(seededRandom(20261204), () => 1_700_000_000_000);
  try {
    return genForeignMarket(2026);
  } finally {
    resetRandom();
  }
}

test('a foreign candidate is scouted as they are before Japan has any say', () => {
  for (const candidate of foreignMarket()) {
    const struggling = withAdaptation(candidate, 0.85);
    const thriving = withAdaptation(candidate, 1.15);
    // The adaptation moves the player's real OVR...
    assert.notEqual(
      displayOVR(struggling, struggling.isP ? undefined : struggling.pos),
      displayOVR(thriving, thriving.isP ? undefined : thriving.pos),
    );
    // ...but not what a club's scouts can see of it.
    assert.deepEqual(
      scoutForeignPlayerForClub(struggling, 'giants', 70, 2026),
      scoutForeignPlayerForClub(thriving, 'giants', 70, 2026),
    );
    assert.equal(displayOVR(unadaptedPlayer(struggling)), displayOVR(unadaptedPlayer(thriving)));
  }
});

test('a foreign candidate is scouted with a range, narrower for better scouting', () => {
  const widths = (power: number) =>
    foreignMarket().map((candidate) => {
      const view = scoutForeignPlayerForClub(candidate, 'tigers', power, 2026);
      assert.ok(view.ovrRange[0] <= view.estimatedOvr && view.estimatedOvr <= view.ovrRange[1]);
      return view.ovrRange[1] - view.ovrRange[0];
    });
  const weak = widths(50);
  const strong = widths(95);
  assert.ok(weak.every((width) => width > 0));
  assert.ok(
    strong.reduce((sum, width) => sum + width, 0) < weak.reduce((sum, width) => sum + width, 0),
  );
});

test('a foreign candidate asks for what clubs can see, not for how they will adapt', () => {
  for (const candidate of foreignMarket()) {
    const multiplier = candidate.isP ? 1.25 : 1.2;
    assert.equal(candidate.ask, marketPlayerCost(unadaptedPlayer(candidate), multiplier));
  }
});

test('only a foreign player yet to play a season in Japan is scouted', () => {
  const [candidate] = foreignMarket();
  assert.equal(isScoutedForeignPlayer(withAdaptation(candidate, 1, 0)), true);
  assert.equal(isScoutedForeignPlayer(withAdaptation(candidate, 1, 1)), false);
  assert.equal(isScoutedForeignPlayer({ ...candidate, foreignProfile: undefined }), false);
});

const batting = (pa: number): BatterStats =>
  ({ type: 'bat', name: '', g: 20, pa, ab: pa - 8, h: 22, hr: 4 }) as BatterStats;
const pitching = (ip3: number): PitcherStats =>
  ({ type: 'pit', name: '', g: 12, ip3, er: 9 }) as PitcherStats;

test('a first-year foreign player is reported once, as their playing time crosses the line', () => {
  configureRandom(seededRandom(7), () => 1_700_000_000_000);
  const teams = (() => {
    try {
      return initTeams();
    } finally {
      resetRandom();
    }
  })();
  const team = teams.giants;
  const [hitter, other] = team.fielders;
  const [pitcher] = team.pitchers;
  const club = {
    ...team,
    fielders: [
      withAdaptation(hitter, 1.1),
      withAdaptation(other, 0.9, 1),
      ...team.fielders.slice(2),
    ],
    pitchers: [withAdaptation(pitcher, 0.9), ...team.pitchers.slice(1)],
  };
  const before: AccumulatedStats = {
    [hitter.id]: batting(FOREIGN_DEBUT_PLATE_APPEARANCES - 5),
    [other.id]: batting(FOREIGN_DEBUT_PLATE_APPEARANCES - 5),
    [pitcher.id]: pitching(FOREIGN_DEBUT_OUTS - 2),
  };
  const after: AccumulatedStats = {
    [hitter.id]: batting(FOREIGN_DEBUT_PLATE_APPEARANCES + 2),
    // A second-year player has been seen already.
    [other.id]: batting(FOREIGN_DEBUT_PLATE_APPEARANCES + 2),
    [pitcher.id]: pitching(FOREIGN_DEBUT_OUTS + 1),
  };
  const notices = createForeignDebutNotices(club, before, after, 2026, '2026-05-10');
  assert.deepEqual(
    notices.map((notice) => [notice.playerId, notice.tone]),
    [
      [hitter.id, 'good'],
      [pitcher.id, 'warn'],
    ],
  );
  assert.ok(notices.every((notice) => notice.id.startsWith('foreignDebut:2026:')));
  assert.ok(notices[0].title.includes('順応'));
  assert.ok(notices[1].title.includes('苦戦'));
  assert.ok(notices[1].body.includes('防御率'));
  // Past the line already: nothing more to say.
  assert.deepEqual(createForeignDebutNotices(club, after, after, 2026, '2026-05-11'), []);
});
