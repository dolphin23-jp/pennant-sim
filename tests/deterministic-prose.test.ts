import assert from 'node:assert/strict';
import test from 'node:test';

import { ballparkFor } from '../src/data';

import {
  analyzeClubStrength,
  bestLineup,
  calcStandings,
  generateDraftProspects,
  generateSchedule,
  initTeams,
  seededRandom,
  withRandomSource,
  type BatterStats,
  type GameBoxScore,
  type PitcherStats,
  type Player,
} from '../src/engine';
import {
  BALLPARK_FLAVOR_BY_TEAM,
  buildAllStarSelectionBlurb,
  buildAutoAdvanceEraChronicle,
  buildClubStrengthSummaryParagraph,
  buildContractRenewalNote,
  buildDraftClassVerdictParagraph,
  buildDreamNineCaption,
  buildFaPressQuote,
  buildFavoritePlayerTicker,
  buildForeignAdaptationNote,
  buildForeignArrivalQuote,
  buildGmTradeDialogue,
  buildHallOfFamePlaque,
  buildHeroInterview,
  buildIncomingOfferPitch,
  buildInterleagueColumn,
  buildManagerPostGameQuotes,
  buildOwnerVerdictQuote,
  buildPennantClinchDocumentary,
  buildPennantRaceNarration,
  buildPlayerDirectoryBlurb,
  buildPlayerEpithet,
  buildPreseasonMediaForecast,
  buildProspectEpithet,
  buildProspectScoutReport,
  buildRetirementSpeech,
  buildSabermetricsDiagnostic,
  buildSportsPaperDeck,
  buildTitleDeadHeatAlerts,
  buildWeeklyPennantDigest,
  describeAtBatLeadIn,
  describeBallparkFlavor,
  describeBenchDecision,
  describeClubFinanceNarrative,
  describeCoachTrainingComment,
  describeConversionStory,
  describeDraftLotteryDrama,
  describeDraftPoolOverview,
  describeDraftWaiverPivot,
  describeHonorSelectionReason,
  describeInjuryContext,
  describeInjuryReturnWelcome,
  describeLatestGameOneLiner,
  describeLineupIdentity,
  describeLivePlay,
  describeMarketCandidatePitch,
  describeMarketOverview,
  describeMidSeasonShiftReason,
  describeNinthInningDrama,
  describeOpeningDayIntro,
  describePitchingStaffIdentity,
  describePostseasonStageOutlook,
  describeSeriesCelebrationProse,
  describeSpecialAbilitySynergy,
  formatNaturalAmateurLore,
  pickTemplate,
  pickTwoDistinct,
  pickVariant,
} from '../src/presentation/prose';
import { createInjuryReturnNotices } from '../src/state/notices';

function makeSlugger(): Player {
  return {
    id: 'bat-slugger-1',
    name: '轟 大輔',
    age: 27,
    tk: 'giants',
    isP: false,
    pos: '一塁手',
    positions: [
      { pos: '一塁手', apt: 100 },
      { pos: '三塁手', apt: 78 },
      { pos: '左翼手', apt: 75 },
    ],
    mat: '通常',
    hand: { th: '右', bat: '右' },
    p: { cf: 74, cb: 72, pw: 86, dc: 78, sp: 60, df: 66, arm: 70, stam: 78 },
    pot: { cf: 78, cb: 76, pw: 90, dc: 80, sp: 62, df: 68, arm: 72, stam: 80 },
    trainPolicy: 'power',
    temperament: 'bigStage',
    draftRound: 5,
    conversionTarget: { pos: '三塁手', startedAge: 26 },
  };
}

function makeAce(): Player {
  return {
    id: 'pit-ace-1',
    name: '蒼井 剛',
    age: 25,
    tk: 'tigers',
    isP: true,
    role: '先発',
    mat: '通常',
    hand: { th: '右', bat: '右' },
    p: {
      vel: 88,
      ctrl: 82,
      stam: 85,
      nobi: 80,
      fld: 70,
      pitches: [
        { type: '直球', shr: 88, brk: 60, ctl: 82 },
        { type: 'フォーク', shr: 84, brk: 82, ctl: 76 },
      ],
    },
    pot: { vel: 92, ctrl: 85, stam: 88, nobi: 84, fld: 72 },
    trainPolicy: 'velocity',
    temperament: 'steady',
  };
}

function sampleBoxScore(overrides?: Partial<GameBoxScore>): GameBoxScore {
  return {
    gameId: 'g-2026-04-10-tigers-giants',
    date: '2026-04-10',
    seasonYear: 2026,
    homeKey: 'giants',
    awayKey: 'tigers',
    homeScore: 5,
    awayScore: 4,
    homeHits: 10,
    awayHits: 8,
    homeErrors: 0,
    awayErrors: 1,
    innings: [
      { away: 2, home: 0 },
      { away: 2, home: 0 },
      { away: 0, home: 1 },
      { away: 0, home: 0 },
      { away: 0, home: 1 },
      { away: 0, home: 0 },
      { away: 0, home: 1 },
      { away: 0, home: 0 },
      { away: 0, home: 2 },
    ],
    extraInnings: false,
    tie: false,
    walkoff: true,
    shutoutTeam: null,
    decisions: {
      winnerId: 'pit-reliever',
      winnerText: '勝 鈴木1勝',
      loserId: 'pit-closer',
      loserText: '敗 佐藤1敗',
      saveId: null,
      saveText: null,
    },
    headline: '巨人、4点差逆転サヨナラ勝ち',
    hasBoxScore: true,
    batterLines: [
      {
        playerId: 'bat-slugger-1',
        name: '轟 大輔',
        teamKey: 'giants',
        battingOrder: 4,
        position: '一塁手',
        ab: 4,
        r: 2,
        h: 3,
        d: 1,
        t: 0,
        hr: 1,
        rbi: 3,
        bb: 1,
        hbp: 0,
        k: 0,
        sb: 0,
        cs: 0,
        sh: 0,
        sf: 0,
        gdp: 0,
        e: 0,
        seasonAvgAfter: 0.325,
        seasonHrAfter: 6,
        seasonRbiAfter: 18,
      },
    ],
    pitcherLines: [
      {
        playerId: 'pit-ace-1',
        name: '蒼井 剛',
        teamKey: 'tigers',
        appearanceOrder: 1,
        role: 'start',
        decision: null,
        ip3: 21,
        pitches: 104,
        battersFaced: 27,
        h: 6,
        hr: 0,
        bb: 2,
        hbp: 0,
        k: 9,
        r: 3,
        er: 3,
        seasonWAfter: 2,
        seasonLAfter: 0,
        seasonSvAfter: 0,
        seasonHldAfter: 0,
        seasonEraAfter: 2.45,
      },
    ],
    notableEvents: [
      {
        type: 'walkoffHr',
        playerId: 'bat-slugger-1',
        playerName: '轟 大輔',
        teamKey: 'giants',
        description: '轟 大輔がサヨナラ本塁打',
      },
    ],
    ...overrides,
  };
}

test('templateEngine is 100% deterministic, varied across keys, and draws zero random() numbers', () => {
  let draws = 0;
  withRandomSource(
    () => {
      draws += 1;
      return 0.42;
    },
    () => {
      const options = ['A', 'B', 'C', 'D', 'E'] as const;
      const first = pickVariant('game-101', options);
      const second = pickVariant('game-101', options);
      assert.equal(first, second);

      const seen = new Set<string>();
      for (let i = 0; i < 30; i += 1) {
        seen.add(pickVariant(`key-${i}`, options));
      }
      assert.ok(seen.size >= 4, 'pickVariant rotates across options deterministically');

      const [a, b] = pickTwoDistinct('pair-key', options);
      assert.notEqual(a, b);

      const text = pickTemplate('tpl-1', ['{name}が{count}発！'], { name: '轟', count: 3 });
      assert.equal(text, '轟が3発！');
    },
  );
  assert.equal(draws, 0, 'templateEngine must never consume main RNG');
});

test('live commentary covers home runs, strikeouts, fine plays, walk-offs, 9th inning, ballpark & revenge with zero RNG draws', () => {
  const slugger = makeSlugger();
  const ace = makeAce();
  let draws = 0;

  withRandomSource(
    () => {
      draws += 1;
      return 0.5;
    },
    () => {
      const park = describeBallparkFlavor('tigers', 'g-1');
      // The commentary names the same fictional park as the field diagram and schedule.
      assert.ok(park.includes(ballparkFor('tigers').name));

      const intro = describeOpeningDayIntro({
        gameId: 'g-open',
        year: 2026,
        awayKey: 'tigers',
        homeKey: 'giants',
        awayStarter: ace,
        homeStarter: ace,
        awayCleanup: slugger,
        homeCleanup: slugger,
        isOpeningGame: true,
      });
      assert.ok(intro.includes('2026年'));
      assert.ok(intro.includes('轟 大輔'));

      const leadIn = describeAtBatLeadIn({
        gameId: 'g-1',
        inning: 8,
        isBot: true,
        outs: 1,
        bases: [true, true, true],
        awayScore: 3,
        homeScore: 2,
        batter: slugger,
        pitcher: ace,
        formerClubRevenge: true,
      });
      assert.ok(leadIn && leadIn.includes('古巣'));

      const ninth = describeNinthInningDrama({
        gameId: 'g-1',
        inning: 9,
        isBot: false,
        outs: 2,
        awayScore: 1,
        homeScore: 3,
        homeKey: 'giants',
        pitcherName: '守護神',
      });
      assert.ok(
        ninth &&
          (ninth.includes('あと一人') || ninth.includes('残り1つ') || ninth.includes('最後の打者')),
      );

      const hrCall = describeLivePlay(
        {
          batter: slugger.name,
          pitcher: ace.name,
          result: 'HR',
          rbi: 4,
          battedBall: 'fly',
          spray: 'pull',
          away: 3,
          home: 6,
        },
        {
          gameId: 'g-1',
          inning: 7,
          isBot: true,
          playIndex: 4,
          batter: slugger,
          pitcher: ace,
          formerClubRevenge: true,
        },
      );
      assert.ok(hrCall.includes('恩返し弾'));
      assert.ok(hrCall.includes('満塁') || hrCall.includes('グランドスラム'));

      const kCall = describeLivePlay(
        {
          batter: slugger.name,
          pitcher: ace.name,
          result: 'K',
          rbi: 0,
          away: 0,
          home: 0,
        },
        {
          gameId: 'g-2',
          inning: 3,
          isBot: false,
          playIndex: 2,
          batter: slugger,
          pitcher: ace,
        },
      );
      assert.ok(kCall.includes('キロ') || kCall.includes('フォーク'));

      const walkoffCall = describeLivePlay(
        {
          batter: slugger.name,
          pitcher: ace.name,
          result: '1B',
          rbi: 1,
          away: 4,
          home: 5,
        },
        {
          gameId: 'g-3',
          inning: 9,
          isBot: true,
          playIndex: 8,
          batter: slugger,
          pitcher: ace,
          isWalkoff: true,
        },
      );
      assert.ok(walkoffCall.includes('サヨナラ'));

      const bench = describeBenchDecision(
        {
          teamKey: 'giants',
          type: 'pitchingChange',
          playerName: '大勢',
          reason: '9回セーブ局面',
        },
        'g-3',
        9,
        0,
      );
      assert.ok(bench.includes('大勢'));
    },
  );

  assert.equal(draws, 0, 'liveCommentary must never consume main RNG');
});

test('newspaper prose generates decks, hero interviews, manager quotes, columns & clinch documentary deterministically', () => {
  const teams = withRandomSource(seededRandom(12345), () => initTeams());
  const schedule = withRandomSource(seededRandom(67890), () => generateSchedule(2026));
  const standings = calcStandings(schedule);
  const box = sampleBoxScore();
  const lookup = new Map<string, Player>([
    ['bat-slugger-1', makeSlugger()],
    ['pit-ace-1', makeAce()],
  ]);

  let draws = 0;
  withRandomSource(
    () => {
      draws += 1;
      return 0.3;
    },
    () => {
      const deck = buildSportsPaperDeck(box, standings);
      assert.ok(deck.kicker.includes('サヨナラ'));
      assert.ok(deck.showdownLead?.includes('伝統の一戦'));

      const hero = buildHeroInterview(box, lookup);
      assert.ok(hero);
      assert.equal(hero.heroName, '轟 大輔');
      assert.ok(hero.quote.startsWith('「'));

      const mgr = buildManagerPostGameQuotes(box);
      assert.ok(mgr);
      assert.equal(mgr.winnerTeamKey, 'giants');
      assert.equal(mgr.loserTeamKey, 'tigers');

      const forecast = buildPreseasonMediaForecast(teams, 2026);
      assert.equal(forecast.paragraphs.length, 2);

      // Mark 20 games played for weekly digest
      const playedSchedule = schedule.map((g, idx) =>
        idx < 24 ? { ...g, played: true, hs: 4, as: 2 } : g,
      );
      const digest = buildWeeklyPennantDigest({
        teams,
        standings: calcStandings(playedSchedule),
        schedule: playedSchedule,
        stats: {},
        year: 2026,
      });
      assert.ok(digest);
      assert.ok(digest.paragraphs.length >= 2);

      const ilSchedule = schedule.map((g) =>
        g.date < '2026-05-20' ? { ...g, played: true, hs: 3, as: 1 } : g,
      );
      const ilCol = buildInterleagueColumn({ schedule: ilSchedule, year: 2026 });
      assert.ok(ilCol);

      const clinchDoc = buildPennantClinchDocumentary({
        year: 2026,
        teamKey: 'giants',
        wins: 85,
        losses: 54,
        draws: 4,
        isHomeClinch: true,
      });
      assert.ok(clinchDoc.includes('85'));
    },
  );
  assert.equal(draws, 0, 'newspaperProse must never consume main RNG');
});

test('scouting, directory, sabermetrics diagnostic, retirement, HOF plaque & honor reasons work with zero RNG draws', () => {
  const prospects = withRandomSource(seededRandom(99), () => generateDraftProspects());
  const slugger = makeSlugger();
  const ace = makeAce();

  const batStats: BatterStats = {
    type: 'bat',
    name: slugger.name,
    g: 135,
    pa: 560,
    ab: 470,
    h: 116,
    s: 68,
    d: 20,
    t: 1,
    hr: 27,
    bb: 82,
    k: 110,
    rbi: 88,
    sb: 4,
    cs: 2,
    bnt: 0,
    sf: 4,
    r: 78,
    hbp: 4,
    gdp: 9,
    e: 3,
  };

  const pitStats: PitcherStats = {
    type: 'pit',
    name: ace.name,
    g: 26,
    gs: 26,
    w: 14,
    l: 6,
    sv: 0,
    hld: 0,
    bs: 0,
    ip3: 540,
    h: 148,
    bb: 38,
    k: 196,
    er: 62,
    pc: 2650,
    r: 65,
    hbp: 4,
    hr: 10,
    bf: 710,
  };

  let draws = 0;
  withRandomSource(
    () => {
      draws += 1;
      return 0.1;
    },
    () => {
      const p0 = prospects[0]!;
      const ep = buildProspectEpithet(p0);
      assert.ok(ep.length > 3);

      const scout = buildProspectScoutReport(p0);
      assert.ok(scout.strengthLine.length > 10);
      assert.ok(scout.challengeLine.length > 10);
      assert.ok(scout.projectionLine.length > 10);
      assert.ok(formatNaturalAmateurLore(p0).length > 10);

      const lottery = describeDraftLotteryDrama({
        year: 2026,
        prospectName: p0.name,
        bidderKeys: ['giants', 'tigers', 'hawks', 'carp'],
        winnerKey: 'carp',
        wave: 1,
      });
      assert.ok(lottery.includes('4球団'));

      const pivot = describeDraftWaiverPivot({
        year: 2026,
        teamKey: 'giants',
        lostProspectName: p0.name,
        pickedProspect: prospects[1]!,
      });
      assert.ok(pivot.includes('外れ1位'));

      const activeEp = buildPlayerEpithet(slugger, batStats, 2);
      assert.equal(activeEp.isSleeperStar, true);
      assert.ok(activeEp.epithet.includes('ドラフト5位'));

      const blurb = buildPlayerDirectoryBlurb(slugger, batStats, [], 2);
      assert.ok(blurb.includes('27本塁打'));
      assert.ok(blurb.includes('コンバート'));

      const conv = describeConversionStory(slugger);
      assert.ok(conv && conv.includes('三塁手'));

      const batDiag = buildSabermetricsDiagnostic(slugger, batStats);
      assert.ok(batDiag && batDiag.includes('セイバー好みの高効率打者'));

      const pitDiag = buildSabermetricsDiagnostic(ace, pitStats);
      assert.ok(pitDiag && pitDiag.includes('FIP'));

      const speech = buildRetirementSpeech({
        playerId: slugger.id,
        playerName: slugger.name,
        isPitcher: false,
        seasons: 16,
        clubs: ['giants'],
        honorsCount: 4,
      });
      assert.ok(speech.narrative.includes('一筋16年'));
      assert.ok(speech.quote.startsWith('「'));

      const plaque = buildHallOfFamePlaque({
        playerId: slugger.id,
        playerName: slugger.name,
        isPitcher: false,
        teamKey: 'giants',
        retiredYear: 2038,
        careerLine: '2100試合 2250安打 450本塁打 打率.298',
        reasons: ['通算2000安打', '通算400本塁打', 'MVP2回'],
      });
      assert.ok(plaque.length >= 90);
      assert.ok(plaque.includes('野球殿堂レリーフ'));

      const honorReason = describeHonorSelectionReason({
        year: 2026,
        league: 'central',
        honorId: 'goldenGlove',
        position: '遊撃手',
        playerId: 'p-ss',
        playerName: '守備 太郎',
        teamKey: 'dragons',
        summary: '.280 8本 45打点',
      });
      assert.ok(honorReason.includes('遊撃手'));
    },
  );
  assert.equal(draws, 0, 'scoutingAndDirectory must never consume main RNG');
});

test('front office negotiations, season narration, injury return, analyst summary & era chronicle work with zero RNG draws', () => {
  const teams = withRandomSource(seededRandom(777), () => initTeams());
  const schedule = withRandomSource(seededRandom(888), () => generateSchedule(2026));
  const standings = calcStandings(schedule);
  const slugger = makeSlugger();
  const ace = makeAce();

  let draws = 0;
  withRandomSource(
    () => {
      draws += 1;
      return 0.7;
    },
    () => {
      const gmAccept = buildGmTradeDialogue({
        partnerTeam: 'tigers',
        verdict: 'accept',
        partnerPlanMode: 'contend',
        reasons: [],
        userGiveNames: ['山田'],
        partnerGiveNames: ['佐藤'],
      });
      assert.ok(gmAccept.includes('阪神GM「'));

      const pitch = buildIncomingOfferPitch({
        id: 'off-1',
        fromTeam: 'hawks',
        give: [ace],
        receive: [slugger],
        plan: 'contend',
      });
      assert.ok(pitch.includes('ソフトバンクGM「'));

      const faQuote = buildFaPressQuote({
        player: slugger,
        fromTeam: 'carp',
        toTeam: 'giants',
        salary: 35000,
      });
      assert.ok(faQuote.startsWith('「'));

      const renewal = buildContractRenewalNote(slugger, 8500, 14000, 2026);
      assert.ok(renewal && renewal.badge.includes('1億円突破'));

      const foreignPlayer: Player = {
        ...slugger,
        id: 'for-1',
        foreignProfile: {
          origin: 'ドミニカ共和国',
          arrivalYear: 2026,
          contractYearsRemaining: 2,
          npbSeasons: 1,
          adaptationFactor: 1.04,
        },
      };
      const arrQuote = buildForeignArrivalQuote(foreignPlayer, 'baystars');
      assert.ok(arrQuote.includes('横浜DeNAベイスターズ'));

      const adaptNote = buildForeignAdaptationNote({
        teamKey: 'baystars',
        playerId: 'for-1',
        name: 'ロドリゲス',
        type: 'adaptation',
        origin: 'ドミニカ共和国',
        npbSeasons: 1,
        adaptationBefore: 0.92,
        adaptationAfter: 1.05,
        contractYearsRemaining: 1,
        ovr: 76,
      });
      assert.ok(adaptNote.includes('順応'));

      const ownerQuote = buildOwnerVerdictQuote(null, 85, 'giants');
      assert.ok(ownerQuote.includes('オーナー「'));

      const asBlurb = buildAllStarSelectionBlurb(
        {
          playerId: slugger.id,
          name: slugger.name,
          teamKey: 'giants',
          kind: 'fan',
          position: '一塁手',
          isPitcher: false,
          votes: 420000,
        },
        slugger,
      );
      assert.ok(asBlurb.includes('ファン投票'));

      const narration = buildPennantRaceNarration({
        playerTeam: 'giants',
        standings,
        schedule,
        year: 2026,
      });
      assert.ok(narration.headline.includes('読売ジャイアンツ'));

      // Dead-heat check when 500+ games are played
      const lateSched = schedule.map((g, i) =>
        i < 520 ? { ...g, played: true, hs: 3, as: 2 } : g,
      );
      const gBat1 = teams.giants.fielders[0]!;
      const tBat1 = teams.tigers.fielders[0]!;
      const deadHeat = buildTitleDeadHeatAlerts({
        teams,
        schedule: lateSched,
        stats: {
          [gBat1.id]: {
            type: 'bat',
            name: gBat1.name,
            g: 95,
            pa: 380,
            ab: 330,
            h: 105,
            s: 70,
            d: 10,
            t: 0,
            hr: 25,
            bb: 45,
            k: 60,
            rbi: 70,
            sb: 2,
            cs: 1,
            bnt: 0,
            sf: 2,
            r: 55,
            hbp: 3,
            gdp: 5,
            e: 2,
          },
          [tBat1.id]: {
            type: 'bat',
            name: tBat1.name,
            g: 95,
            pa: 380,
            ab: 330,
            h: 104,
            s: 70,
            d: 10,
            t: 0,
            hr: 24,
            bb: 45,
            k: 60,
            rbi: 68,
            sb: 2,
            cs: 1,
            bnt: 0,
            sf: 2,
            r: 52,
            hbp: 3,
            gdp: 5,
            e: 2,
          },
        },
      });
      assert.ok(deadHeat.length >= 2);

      const midReason = describeMidSeasonShiftReason({
        playerId: slugger.id,
        playerName: slugger.name,
        age: 22,
        deltaOvr: 2,
        summary: '実戦成長（パワー+2）',
        checkpoint: 'interleague',
      });
      assert.ok(midReason.includes('交流戦'));

      const coach = describeCoachTrainingComment('power', 4);
      assert.ok(coach.includes('コーチ評'));

      const injCtx = describeInjuryContext({
        teamKey: 'giants',
        playerId: ace.id,
        name: ace.name,
        isP: true,
        severity: 'heavy',
        days: 60,
        permanentChanges: [],
      });
      assert.ok(injCtx.length > 10);

      const retWelcome = describeInjuryReturnWelcome(slugger, '7/15');
      assert.ok(retWelcome.includes('戦線復帰'));

      const strengthReport = analyzeClubStrength(teams, 'giants', {});
      const strengthPara = buildClubStrengthSummaryParagraph(strengthReport, '読売ジャイアンツ');
      assert.ok(strengthPara.includes('編成アナリスト総評'));

      const draftVerdict = buildDraftClassVerdictParagraph({
        year: 2026,
        completedSeasons: 5,
        provisional: false,
        clubName: '巨人',
        rank: 1,
        grade: 'S',
        totalValue: 18.4,
        picks: [
          {
            playerName: '轟 大輔',
            round: 5,
            value: 12.2,
            lateRoundStar: true,
            honors: ['本塁打王1回'],
          },
        ],
      });
      assert.ok(draftVerdict.includes('大成功ドラフト'));
      assert.ok(draftVerdict.includes('下位指名'));

      const dreamCap = buildDreamNineCaption(
        {
          slotLabel: '一塁手',
          playerName: '轟 大輔',
          isPitcher: false,
          seasons: 8,
          firstYear: 2026,
          lastYear: 2033,
          war: 34.5,
          subMetricLabel: 'wRC+',
          subMetricValue: '158',
          isActiveOnClub: true,
        },
        '巨人',
      );
      assert.ok(dreamCap.includes('34.5'));

      const favTicker = buildFavoritePlayerTicker([slugger], {});
      assert.equal(favTicker.length, 1);

      const era = buildAutoAdvanceEraChronicle([
        { year: 2026, team: 'giants', rank: 1, pennant: true, japanSeries: true },
        { year: 2027, team: 'giants', rank: 1, pennant: true, japanSeries: true },
        { year: 2028, team: 'giants', rank: 2, pennant: false, japanSeries: false },
      ]);
      assert.ok(era && era.title.includes('黄金時代'));
    },
  );
  assert.equal(draws, 0, 'frontOfficeAndSeason must never consume main RNG');

  // Verify createInjuryReturnNotices detects star recoveries cleanly
  const injuredTeam = {
    ...teams.giants,
    fielders: [{ ...slugger, injuryDays: 14, injurySeverity: 'mid' as const }],
  };
  const healedTeam = {
    ...teams.giants,
    fielders: [{ ...slugger, injuryDays: 0, injurySeverity: undefined }],
  };
  const returnNotices = createInjuryReturnNotices(injuredTeam, healedTeam, '2026-06-18');
  assert.equal(returnNotices.length, 1);
  assert.ok(returnNotices[0]!.title.includes('戦線復帰'));
});

test('massive prose expansion: rich multi-template variety & all immersiveProse helpers consume 0 RNG', () => {
  const teams = withRandomSource(seededRandom(31415), () => initTeams());
  const prospects = withRandomSource(seededRandom(27182), () => generateDraftProspects());

  // Every ballpark has at least 8 distinct atmospheric flavor lines (96+ total)
  for (const meta of Object.values(BALLPARK_FLAVOR_BY_TEAM)) {
    assert.ok(meta.flavors.length >= 8, `${meta.stadiumName} should have >= 8 flavor lines`);
  }

  let draws = 0;
  withRandomSource(
    () => {
      draws += 1;
      return 0.5;
    },
    () => {
      // Sample walkoff HR & strikeout variety across play indices
      const walkoffSamples = new Set<string>();
      const strikeoutSamples = new Set<string>();
      const ace: Player = {
        ...makeAce(),
        specials: [
          { id: 'drK', n: 'ドクターK', c: '#FFD54F', p: 0.02, tierMax: 1, rarity: 'gold' },
          { id: 'fireball', n: '怪物球威', c: '#FFD54F', p: 0.015, tierMax: 1, rarity: 'gold' },
        ],
      };
      const slugger: Player = {
        ...makeSlugger(),
        specials: [
          { id: 'archist', n: 'アーチスト', c: '#FFD54F', p: 0.06, tierMax: 1, rarity: 'gold' },
          { id: 'clutchGold', n: '勝負師', c: '#FFD54F', p: 0.015, tierMax: 1, rarity: 'gold' },
        ],
      };
      for (let i = 0; i < 30; i += 1) {
        walkoffSamples.add(
          describeLivePlay(
            {
              batter: slugger.name,
              pitcher: ace.name,
              result: 'HR',
              rbi: 2,
              battedBall: 'fly',
              spray: 'pull',
              outsBefore: 1,
              basesBefore: [true, false, false],
              away: 3,
              home: 4,
            },
            {
              gameId: `var-g-${i}`,
              inning: 9,
              isBot: true,
              playIndex: i,
              batter: slugger,
              pitcher: ace,
              isWalkoff: true,
            },
          ),
        );
        strikeoutSamples.add(
          describeLivePlay(
            {
              batter: slugger.name,
              pitcher: ace.name,
              result: 'K',
              rbi: 0,
              outsBefore: 2,
              basesBefore: [false, true, false],
              away: 2,
              home: 1,
            },
            {
              gameId: `var-k-${i}`,
              inning: 8,
              isBot: false,
              playIndex: i,
              batter: slugger,
              pitcher: ace,
            },
          ),
        );
      }
      assert.ok(walkoffSamples.size >= 5, 'Walk-off HR should produce rich distinct commentary');
      assert.ok(strikeoutSamples.size >= 5, 'Strikeouts should produce rich distinct commentary');

      // #46 Lineup Identity
      const lineup = bestLineup(teams.giants);
      const lineupId = describeLineupIdentity(lineup, 'giants', {}, 2026);
      assert.ok(lineupId.badge.length > 0);
      assert.ok(
        lineupId.commentary.includes('ヘッドコーチ診断') && !lineupId.commentary.includes('{'),
      );

      // #47 Pitching Staff Identity
      const rotation = teams.giants.pitchers.slice(0, 6);
      const closers = teams.giants.pitchers.slice(6, 8);
      const relievers = teams.giants.pitchers.slice(8, 12);
      const staffId = describePitchingStaffIdentity(
        rotation,
        closers,
        relievers,
        'giants',
        {},
        2026,
      );
      assert.ok(staffId.badge.length > 0);
      assert.ok(staffId.commentary.includes('投手コーチ診断') && !staffId.commentary.includes('{'));

      // #48 Postseason Stage Outlook & Series Celebration
      const psState = {
        year: 2026,
        central: ['giants', 'tigers', 'baystars'] as ['giants', 'tigers', 'baystars'],
        pacific: ['hawks', 'lions', 'buffaloes'] as ['hawks', 'lions', 'buffaloes'],
        series: {
          japanSeries: {
            id: 'japanSeries' as const,
            bestOf: 7,
            advantage: 0,
            startDate: '2026-10-24',
            finished: false,
            winner: null,
            narrativeEvents: [],
            first: 'giants' as const,
            second: 'hawks' as const,
            firstWins: 2,
            secondWins: 2,
            games: [],
          },
        },
      };
      const psOutlook = describePostseasonStageOutlook(psState, 'giants');
      assert.ok(psOutlook.tag.includes('日本シリーズ'));
      assert.ok(psOutlook.body.length > 20 && !psOutlook.body.includes('{'));

      const celProse = describeSeriesCelebrationProse(
        { ...psState.series.japanSeries, finished: true, winner: 'giants' },
        'giants',
        2026,
      );
      assert.ok(celProse.includes('読売ジャイアンツ') && !celProse.includes('{'));

      // #49 Market Overview & Candidate Pitch
      const faPool = [
        { ...slugger, faFrom: 'tigers' as const, faRank: 'A' as const },
        { ...ace, faFrom: 'giants' as const, faRank: 'B' as const },
      ];
      const faOverview = describeMarketOverview('fa', faPool, 2026);
      assert.ok(faOverview.badge.length > 0 && !faOverview.summary.includes('{'));
      const forOverview = describeMarketOverview(
        'foreign',
        [
          {
            ...slugger,
            foreignProfile: {
              origin: 'アメリカ',
              arrivalYear: 2026,
              contractYearsRemaining: 1,
              npbSeasons: 0,
              adaptationFactor: 1,
            },
          },
        ],
        2026,
      );
      assert.ok(forOverview.badge.length > 0 && !forOverview.summary.includes('{'));

      const faPitch = describeMarketCandidatePitch('fa', faPool[0]!, 'giants');
      assert.ok(faPitch.includes('人的補償') && !faPitch.includes('{'));
      const ownFaPitch = describeMarketCandidatePitch('fa', faPool[1]!, 'giants');
      assert.ok(ownFaPitch.includes('引き留め'));

      // #50 Draft Pool Overview
      const poolSummary = describeDraftPoolOverview(prospects, 2026);
      assert.ok(poolSummary.badge.length > 0);
      assert.ok(poolSummary.summary.includes('2026年') && !poolSummary.summary.includes('{'));

      // #51 Club Finance Narrative
      const finNarRich = describeClubFinanceNarrative({
        team: teams.giants,
        payroll: 28000,
        effectiveBudgetAmount: 42000,
        reserve: 4500,
        merchandiseRevenue: 3200,
        popularity: 78,
        attendance: 41200,
        year: 2026,
      });
      assert.ok(finNarRich.length > 20 && !finNarRich.includes('{'));

      const finNarOver = describeClubFinanceNarrative({
        team: teams.giants,
        payroll: 44000,
        effectiveBudgetAmount: 39000,
        reserve: 0,
        merchandiseRevenue: 1500,
        popularity: 50,
        attendance: null,
        year: 2026,
      });
      assert.ok(finNarOver.includes('超過') && !finNarOver.includes('{'));

      // #52 Special Ability Synergy
      const synBat = describeSpecialAbilitySynergy(slugger);
      assert.ok(synBat && synBat.includes('最強の4番型') && !synBat.includes('{'));
      const synPit = describeSpecialAbilitySynergy(ace);
      assert.ok(synPit && synPit.includes('支配型ピッチャー') && !synPit.includes('{'));

      // #53 Latest Game One-Liner
      const box = sampleBoxScore();
      const oneLiner = describeLatestGameOneLiner(box, 'giants');
      assert.ok(oneLiner.includes('サヨナラ') && !oneLiner.includes('{'));
      const lossLiner = describeLatestGameOneLiner(box, 'tigers');
      assert.ok(lossLiner.includes('サヨナラ') && !lossLiner.includes('{'));
    },
  );
  assert.equal(draws, 0, 'Expanded prose and immersiveProse must consume 0 main RNG draws');
});
