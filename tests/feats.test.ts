import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ACHIEVEMENT_KIND_LABEL,
  achievementValueText,
  dedupeAchievements,
  detectFeatAchievements,
  detectGameFeats,
  isNotableGame,
  mergeAchievements,
  refreshCareerRecordValues,
  refreshSeasonRecordValues,
  type AchievementEvent,
  type BatterStats,
  type TeamKey,
} from '../src/engine/index.ts';
import { articleFromAchievement } from '../src/narrative/generate.ts';
import { newspaperFront } from '../src/components/newspaper/newspaperLayout.ts';
import { createAchievementNotices } from '../src/state/notices.ts';
import { batter, box, pitcher } from './featFixtures.ts';

test('a perfect game: nine innings by one pitcher, nobody on base', () => {
  const feats = detectGameFeats(box());
  assert.deepEqual(
    feats.map((feat) => [feat.type, feat.playerId, feat.teamKey, feat.opponentKey]),
    [['perfectGame', 'pit-1', 'giants', 'tigers']],
  );
});

test('a walk (or an error behind him) makes it a no-hitter, not a perfect game', () => {
  assert.equal(
    detectGameFeats(
      box({
        pitcherLines: [
          pitcher({ bb: 1 }),
          pitcher({ teamKey: 'tigers', playerId: 'x', ip3: 24, h: 8 }),
        ],
      }),
    )[0]?.type,
    'noHitter',
  );
  assert.equal(detectGameFeats(box({ homeErrors: 1 }))[0]?.type, 'noHitter');
  assert.equal(
    detectGameFeats(
      box({
        pitcherLines: [
          pitcher({ hbp: 1 }),
          pitcher({ teamKey: 'tigers', playerId: 'x', ip3: 24, h: 8 }),
        ],
      }),
    )[0]?.type,
    'noHitter',
  );
});

test('a run without a hit is not a ノーヒットノーラン', () => {
  assert.deepEqual(detectGameFeats(box({ awayScore: 1, homeScore: 3 })), []);
});

test('several pitchers sharing a hitless shutout make a combined no-hitter', () => {
  const feats = detectGameFeats(
    box({
      pitcherLines: [
        pitcher({ ip3: 21, decision: 'W', bb: 2 }),
        pitcher({
          playerId: 'pit-2',
          name: '田中 悠',
          role: 'relief',
          appearanceOrder: 2,
          ip3: 3,
          decision: 'H',
        }),
        pitcher({
          playerId: 'pit-3',
          name: '大勢 翔',
          role: 'relief',
          appearanceOrder: 3,
          ip3: 3,
          decision: 'S',
        }),
        pitcher({ playerId: 'pit-9', teamKey: 'tigers', ip3: 24, h: 8 }),
      ],
    }),
  );
  assert.equal(feats.length, 1);
  assert.equal(feats[0]?.type, 'combinedNoHitter');
  assert.equal(feats[0]?.playerId, 'pit-1', 'filed under the starter');
  assert.deepEqual(feats[0]?.pitcherNames, ['佐藤 隆', '田中 悠', '大勢 翔']);
  assert.equal(feats[0]?.perfect, false);
});

test('an eight-inning road complete game without a hit is not an official no-hitter', () => {
  // The home club led after eight and a half innings, so the road starter got 24 outs.
  const roadLoss = box({
    homeKey: 'giants',
    awayKey: 'tigers',
    homeScore: 1,
    awayScore: 0,
    homeHits: 0,
    awayHits: 5,
    pitcherLines: [
      pitcher({ playerId: 'home-sp', teamKey: 'giants', ip3: 27, h: 5 }),
      pitcher({ playerId: 'road-sp', teamKey: 'tigers', ip3: 24, h: 0, bb: 3, decision: 'L' }),
    ],
  });
  assert.deepEqual(detectGameFeats(roadLoss), []);
});

test('a cycle needs a single: four extra-base hits are not one', () => {
  const noSingle = batter({ h: 4, d: 1, t: 1, hr: 2 });
  const cycle = batter({ playerId: 'bat-2', h: 4, d: 1, t: 1, hr: 1 });
  const feats = detectGameFeats(
    box({ batterLines: [noSingle, cycle], pitcherLines: [pitcher({ h: 3 })], awayHits: 3 }),
  );
  assert.deepEqual(
    feats.map((feat) => [feat.type, feat.playerId]),
    [['cycle', 'bat-2']],
  );
});

test('a box with a feat is kept for every club (notable)', () => {
  const plain = box({ shutoutTeam: null, homeScore: 3, awayScore: 2 });
  assert.equal(isNotableGame(plain), false);
  assert.equal(
    isNotableGame({ ...plain, notableEvents: [{ type: 'cycle', description: 'サイクル安打' }] }),
    true,
  );
});

test('feats are numbered in history (史上○人目), the postseason counted apart', () => {
  const first = detectFeatAchievements([box()], []);
  assert.equal(first.length, 1);
  assert.equal(first[0]?.kind, 'feat');
  assert.equal(first[0]?.id, 'feat:g-2026-05-01-1:pit-1:perfectGame');
  assert.equal(first[0]?.metricLabel, '完全試合');
  assert.equal(achievementValueText(first[0]!), '史上初');

  // The same game seen again (a re-run batch) adds nothing.
  assert.deepEqual(detectFeatAchievements([box()], first), []);

  const again = detectFeatAchievements(
    [
      box({ gameId: 'g-2027-06-01-1', date: '2027-06-01', seasonYear: 2027 }),
      box({
        gameId: 'g-2027-07-01-1',
        date: '2027-07-01',
        seasonYear: 2027,
        pitcherLines: [
          pitcher({ playerId: 'pit-5', name: '山本 由' }),
          pitcher({ teamKey: 'tigers', playerId: 'x', ip3: 24, h: 8 }),
        ],
      }),
    ],
    first,
  );
  assert.deepEqual(
    again.map((event) => achievementValueText(event)),
    ['史上1人目（2度目）', '史上2人目（3度目）'],
  );

  const postseason = detectFeatAchievements(
    [box({ gameId: 'postseason:2027-10-20:giants:hawks:3', homeKey: 'giants', awayKey: 'hawks' })],
    [...first, ...again],
  );
  assert.equal(achievementValueText(postseason[0]!), 'ポストシーズン史上初');
  assert.equal(postseason[0]?.feat?.postseason, true);
});

test('feat notices, articles and the paper speak of 快挙 and the place in history', () => {
  const [event] = detectFeatAchievements([box({ homeErrors: 1 })], []);
  assert.ok(event);
  const [notice] = createAchievementNotices([event]);
  assert.equal(notice?.title, '【快挙】巨人 佐藤 隆 ノーヒットノーラン達成');
  assert.equal(notice?.body, '阪神打線を無安打無得点に抑えました。史上初。');
  const article = articleFromAchievement(event);
  assert.equal(article.headline, '【快挙】佐藤 隆、ノーヒットノーラン');
  const front = newspaperFront(article);
  assert.equal(front.edition, '特報');
  assert.equal(front.banner, 'ノーヒットノーラン');

  const [combined] = detectFeatAchievements(
    [
      box({
        pitcherLines: [
          pitcher({ ip3: 18, bb: 1 }),
          pitcher({
            playerId: 'pit-2',
            name: '田中 悠',
            role: 'relief',
            appearanceOrder: 2,
            ip3: 9,
          }),
          pitcher({ teamKey: 'tigers', playerId: 'x', ip3: 24, h: 8 }),
        ],
      }),
    ],
    [],
  );
  assert.ok(combined);
  assert.equal(
    createAchievementNotices([combined])[0]?.title,
    '【快挙】巨人 継投ノーヒットノーラン達成',
  );
  assert.equal(newspaperFront(articleFromAchievement(combined)).banner, 'ノーヒットノーラン');
});

const careerRecord = (value: number, date: string): AchievementEvent => ({
  id: 'careerRecord:pit-7:k:2351',
  kind: 'careerRecord',
  playerId: 'pit-7',
  playerName: '島田 拓也',
  teamKey: 'giants',
  metricLabel: '奪三振',
  value,
  previousValue: 2351,
  previousHolderName: '金子 誠',
  year: 2026,
  date,
});

test('a record extended over several skips stays one entry with the latest value and the original rival', () => {
  const firstSkip = mergeAchievements([], [careerRecord(2376, '2026-07-01')]);
  assert.equal(firstSkip.added.length, 1);
  const secondSkip = mergeAchievements(firstSkip.history, [careerRecord(2408, '2026-08-01')]);
  assert.equal(secondSkip.added.length, 0, 'only the first break is news');
  assert.equal(secondSkip.history.length, 1);
  assert.equal(secondSkip.history[0]?.value, 2408);
  assert.equal(secondSkip.history[0]?.date, '2026-08-01');
  assert.equal(secondSkip.history[0]?.previousValue, 2351, '従来 2351');
  assert.equal(secondSkip.history[0]?.previousHolderName, '金子 誠');
});

test('old saves with one entry per skip load as one entry per record (no duplicate keys)', () => {
  const milestone: AchievementEvent = {
    ...careerRecord(2000, '2026-05-01'),
    id: 'milestone:pit-7:h:2000',
    kind: 'milestone',
    metricLabel: '通算安打',
  };
  const deduped = dedupeAchievements([
    careerRecord(2376, '2026-07-01'),
    milestone,
    careerRecord(2402, '2026-07-15'),
    careerRecord(2408, '2026-08-01'),
  ]);
  assert.deepEqual(
    deduped.map((event) => [event.id, event.value]),
    [
      ['careerRecord:pit-7:k:2351', 2408],
      ['milestone:pit-7:h:2000', 2000],
    ],
  );
  assert.equal(new Set(deduped.map((event) => event.id)).size, deduped.length);
});

test('a single-season record follows the running total for the rest of that season', () => {
  const record: AchievementEvent = {
    id: 'seasonRecord:2026:bat-1:hr',
    kind: 'seasonRecord',
    playerId: 'bat-1',
    playerName: '村上 宗',
    teamKey: 'giants',
    metricLabel: '本塁打',
    value: 56,
    previousValue: 55,
    previousHolderName: '王 貞',
    year: 2026,
    date: '2026-09-01',
  };
  const stats = { 'bat-1': { type: 'bat', hr: 61 } as BatterStats };
  const refreshed = refreshSeasonRecordValues([record], 2026, stats, '2026-10-01');
  assert.equal(refreshed[0]?.value, 61);
  assert.equal(refreshed[0]?.previousValue, 55);
  // Another year's entry, or no change, keeps the very same array.
  const untouched = [record];
  assert.equal(refreshSeasonRecordValues(untouched, 2027, stats, '2027-10-01'), untouched);
});

test('a record entry follows its holder only while he still leads', () => {
  const entry = (playerId: string, value: number, kind: AchievementEvent['kind']) => ({
    id: `${kind}:2029:${playerId}:h`,
    kind,
    playerId,
    playerName: playerId,
    teamKey: 'giants' as TeamKey,
    metricLabel: '安打',
    value,
    previousValue: 174,
    previousHolderName: '伊藤 卓也',
    year: 2029,
    date: '2029-08-01',
  });
  const hits = (first: number, second: number) => ({
    first: { type: 'bat', name: 'first', h: first } as BatterStats,
    second: { type: 'bat', name: 'second', h: second } as BatterStats,
  });
  const leading = refreshSeasonRecordValues(
    [entry('first', 180, 'seasonRecord')],
    2029,
    hits(182, 170),
    '2029-08-08',
  );
  assert.equal(leading[0]?.value, 182);
  // The second has passed the first: the first's entry keeps the mark he held.
  const both = [entry('first', 182, 'seasonRecord'), entry('second', 186, 'seasonRecord')];
  assert.deepEqual(
    refreshSeasonRecordValues(both, 2029, hits(185, 190), '2029-08-15').map((e) => e.value),
    [182, 190],
  );
  // Career records the same way, against everyone's career totals.
  const career = [entry('first', 2040, 'careerRecord')];
  assert.equal(refreshCareerRecordValues(career, 2029, hits(2060, 2050), 'x')[0]?.value, 2060);
  assert.equal(refreshCareerRecordValues(career, 2029, hits(2060, 2070), 'x'), career);
});

test('a 継投完全試合 is numbered apart from combined no-hitters and nobody reached base', () => {
  const staff = (walks: number) => [
    pitcher({ ip3: 21, bb: walks }),
    pitcher({
      playerId: 'pit-2',
      name: '田中 悠',
      role: 'relief',
      appearanceOrder: 2,
      ip3: 6,
      decision: null,
    }),
    pitcher({ playerId: 'pit-9', teamKey: 'tigers', ip3: 24, h: 8 }),
  ];
  const game = (day: string, walks: number) =>
    box({ gameId: `g-2026-${day}-1`, date: `2026-${day}`, pitcherLines: staff(walks) });
  const [hitless] = detectFeatAchievements([game('05-01', 2)], []);
  const [perfect] = detectFeatAchievements([game('06-01', 0)], [hitless!]);
  assert.equal(hitless?.metricLabel, '継投ノーヒットノーラン');
  assert.equal(perfect?.metricLabel, '継投完全試合');
  assert.equal(achievementValueText(perfect!), '史上初', 'not the second combined no-hitter');
  const [hitlessNotice, perfectNotice] = createAchievementNotices([hitless!, perfect!]);
  assert.equal(
    hitlessNotice?.body,
    '佐藤 隆→田中 悠の継投で阪神打線を無安打無得点に抑えました。史上初。',
  );
  assert.equal(
    perfectNotice?.body,
    '佐藤 隆→田中 悠の継投で阪神打線を一人の走者も出さずに抑えました。史上初。',
  );
  assert.match(articleFromAchievement(perfect!).segments[0]!.text, /一人の走者も出さずに抑え/);

  // Each kind keeps counting on its own, saved perfect games included (they carry the label).
  const later = detectFeatAchievements([game('07-01', 1), game('08-01', 0)], [hitless!, perfect!]);
  assert.deepEqual(
    later.map((event) => [event.metricLabel, achievementValueText(event)]),
    [
      ['継投ノーヒットノーラン', '史上2度目'],
      ['継投完全試合', '史上2度目'],
    ],
  );
});

test('record labels say what is compared: the best season, and the league career record', () => {
  assert.equal(ACHIEVEMENT_KIND_LABEL.seasonRecord, 'シーズン最多記録');
  assert.equal(ACHIEVEMENT_KIND_LABEL.careerRecord, 'リーグ通算最多記録');
  const [career] = createAchievementNotices([careerRecord(2408, '2026-08-01')]);
  assert.equal(
    career?.title,
    '【リーグ通算最多記録】巨人 島田 拓也が通算奪三振2408で歴代最多を更新',
  );
  const article = articleFromAchievement(careerRecord(2408, '2026-08-01'));
  assert.equal(article.headline, '【リーグ通算最多記録】島田 拓也、奪三振2408');
  assert.equal(article.id, 'achievement:careerRecord:pit-7:k:2351', 'article ids are unchanged');
  const teamKey: TeamKey = 'giants';
  const [season] = createAchievementNotices([
    {
      ...careerRecord(56, '2026-09-01'),
      id: 'seasonRecord:2026:bat-1:hr',
      kind: 'seasonRecord',
      playerName: '村上 宗',
      metricLabel: '本塁打',
      teamKey,
    },
  ]);
  assert.equal(season?.title, '【シーズン最多記録】巨人 村上 宗が本塁打56でシーズン最多を更新');
});
