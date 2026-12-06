import type { Maturity } from '../engine/types';

export const PITCH_TYPES = [
  '直球',
  'スライダー',
  'カーブ',
  'フォーク',
  'チェンジアップ',
  'シュート',
  'カットボール',
  'シンカー',
] as const;
export const MATURITY_TYPES: Maturity[] = ['超早熟', '早熟', '通常', '晩成', '超晩成'];
export const MATURITY_PEAK_AGE: Record<Maturity, number> = {
  超早熟: 22,
  早熟: 24,
  通常: 27,
  晩成: 30,
  超晩成: 33,
};
export const MATURITY_WEIGHTS = [0.08, 0.18, 0.44, 0.18, 0.12];

export const PLAYER_DEVELOPMENT_BALANCE = {
  careerCurve: {
    yearsToPeak: {
      farDevelopment: 8,
      development: 5,
      rapidDevelopment: 2,
      peakApproach: 0,
    },
    growthCoefficient: {
      farDevelopment: 0.06,
      development: 0.11,
      rapidDevelopment: 0.18,
      peakApproach: 0.1,
      peakWindow: 0.015,
    },
    yearsPastPeak: {
      plateau: 2,
      earlyDecline: 4,
      decline: 6,
      lateDecline: 8,
    },
    declineCoefficient: {
      earlyDecline: -0.07,
      decline: -0.13,
      lateDecline: -0.2,
      finalDecline: -0.28,
    },
    chronologicalDecline: {
      startAge: 34,
      linearPerYear: 0.11,
      quadraticPerYear: 0.02,
      maximumMultiplier: 2.4,
    },
    latentDevelopmentShare: 0.52,
    eliteGrowthMultiplier: 1.8,
    generationalGrowthMultiplier: 2.1,
    currentRatingDeclineScale: 0.12,
  },
  annualRandomVariation: {
    maxAbsoluteChange: 0.25,
    fallbackStep: 1,
    minimumRating: 1,
    maximumRating: 130,
  },
  // Ceilings generatePotential() clamps a rolled potential to. Raised alongside
  // maximumRating above so a player can still be developed all the way up to their
  // potential once the in-career growth ceiling moves; the per-stat generation
  // formulas themselves are untouched.
  potentialCeiling: {
    standard: 135,
    elite: 150,
  },
  awakening: {
    inSeasonBaseRate: 0.0001,
    offseasonBaseRate: 0.012,
  },
  /**
   * 7d: a regular learns the batting special their play shows (growth.ts
   * acquireSpecialFromPlay), at most one a winter and only after a season of
   * `minimumPlateAppearances`: each rule's chance rises by `chancePerPoint` for every point of
   * its rating above `from` (contact: the mean of 対速球 and 対変化球 ミート), up to
   * `maximumChance`; a special with levels gains one. Before it the batting specials were
   * rolled once, when a player was generated (most as teenagers), so アーチスト sat on one
   * regular in nine at every level of power.
   */
  specialAcquisition: {
    minimumPlateAppearances: 300,
    batting: [
      {
        id: 'slugger_gold',
        rating: 'power',
        from: 105,
        chancePerPoint: 0.006,
        maximumChance: 0.18,
      },
      { id: 'avg_gold', rating: 'contact', from: 110, chancePerPoint: 0.005, maximumChance: 0.12 },
      { id: 'avg', rating: 'contact', from: 95, chancePerPoint: 0.006, maximumChance: 0.2 },
    ],
  },
  /**
   * The 一軍 playing-time development bonus (playingTimeGrowthMultiplier): up to `maximum`
   * faster growth, in full from these workloads. 7a raised them from 450 PA, 390 outs (130
   * IP) and 50 games: some 90 hitters and 65 starters a year reached the full bonus, which
   * fed the league's rating inflation.
   */
  playingTimeBonus: { maximum: 0.35, fullPlateAppearances: 600, fullOuts: 520, fullGames: 60 },
  /**
   * Injuries in a game, per player who took part (a starting pitcher his own chance). 7a
   * made them about three and a half times as common (some 100 a season across the league,
   * from 28) and let the heavy ones last from 30 up to 150 team games, most near the short
   * end (a draw squared, `heavyLengthSkew`): before it, 180 seasons saw no absence past 70
   * games. About two in five are a few days' knock (dayToDay in activeRoster.ts) that
   * keeps its place on the first team.
   */
  injury: {
    participantGameRate: 0.004,
    /** A starting pitcher's own chance per start: higher than a fielder's per game, and
     * more past 100 pitches and when he takes the mound tired (an overworked, tired starter
     * about four times a fielder's). */
    starterGameRate: 0.005,
    starterOverworkPitchThreshold: 100,
    starterOverworkPerPitch: 0.00025,
    starterFatigueScale: 0.004,
    severityWeights: { light: 0.79, mid: 0.165, heavy: 0.045 },
    recoveryDays: {
      light: { minimum: 1, maximum: 6 },
      mid: { minimum: 8, maximum: 24 },
      heavy: { minimum: 30, maximum: 150 },
    },
    /** The heavy length is minimum + (maximum - minimum) x draw^skew: half reach 60
     * games, a quarter reach 100. */
    heavyLengthSkew: 2,
    /**
     * The winter's worth of recovery, in team games (injuryDays counts team games): from
     * the end of the season to opening day is some five and a half months, more than the
     * longest injury the game hands out, so every current injury heals over the winter.
     */
    winterRecoveryGames: 155,
    heavyPermanentLoss: {
      parameterMinimum: 1,
      parameterMaximum: 2,
      amountMinimum: 1,
      amountMaximum: 2,
    },
  },
} as const;

// Position-conversion practice: a batter can be pointed at an unfamiliar position and
// picks up aptitude there gradually, offseason by offseason, instead of it being fixed
// forever at generation. Kept short of a lifelong specialist's ceiling on purpose - it
// makes the player usable there, not their new best position.
/**
 * Veterans choose to retire before the hard age-42 limit, the way NPB careers end in the
 * mid-to-late thirties. A retirement takes one of the club's release slots for the winter,
 * so roster size is unchanged; it only decides that the veteran, not a young player, leaves.
 */
export const RETIREMENT_BALANCE = {
  startAge: 33,
  /** Chance per offseason at each age (the age reached this winter). */
  chanceByAge: {
    33: 0.04,
    34: 0.07,
    35: 0.11,
    36: 0.17,
    37: 0.25,
    38: 0.35,
    39: 0.47,
    40: 0.6,
    41: 0.75,
  },
  /** Stars play on longer; fringe veterans are the first to call it a career. */
  starOvr: 80,
  starMultiplier: 0.3,
  /** Legends keep playing until decline, not a birthday, ends their careers. */
  legendOvr: 100,
  legendMultiplier: 0.08,
  fringeOvr: 50,
  fringeMultiplier: 1.6,
} as const;

/**
 * Salaries, contracts and service time. Money is in 万円, as NPB reports it. The salary
 * curve maps OVR to what the market pays a proven player: about 1,000万 for a fringe
 * roster player, 1億 around OVR 80 and 3-4億 for the league's best.
 */
export const CONTRACT_BALANCE = {
  minimumSalary: 500,
  maximumSalary: 65000,
  /** Market salary = curveBase * exp((OVR - curvePivot) / curveScale). */
  curveBase: 1400,
  curvePivot: 45,
  curveScale: 15,
  compressionStart: 30000,
  /** Veterans past this age are paid for the decline the market expects. */
  declineAge: 32,
  declinePerYear: 0.1,
  minimumAgeFactor: 0.45,
  /** Before free agency a player earns a share of his market salary that grows with
   * service: the club holds his rights, so a young star is underpaid. */
  preFreeAgencyShareBase: 0.45,
  preFreeAgencySharePerYear: 0.07,
  /** A good or bad season moves the renewal by up to this share. */
  performanceShare: 0.2,
  /** NPB's reduction limits (減額制限): 40% above 1億, 25% otherwise. */
  reductionLimitHigh: 0.4,
  reductionLimitLow: 0.25,
  reductionLimitThreshold: 10000,
  maximumRaiseMultiplier: 2.5,
  /** Service years for domestic FA rights: 8 for high-school draftees, 7 otherwise;
   * overseas FA at 9; rights return 4 years after they were exercised. */
  domesticFreeAgencyYearsHighSchool: 8,
  domesticFreeAgencyYears: 7,
  overseasFreeAgencyYears: 9,
  reacquireYears: 4,
  /** A season counts toward service when the player was part of the top team. */
  serviceMinimumBatterGames: 40,
  serviceMinimumBatterPlateAppearances: 120,
  serviceMinimumPitcherGames: 20,
  serviceMinimumPitcherOuts: 150,
  /** Without season statistics (the silent burn-in), the best players by OVR count. */
  serviceFallbackPitchers: 14,
  serviceFallbackFielders: 17,
} as const;

/**
 * Club finances, deliberately light: each club has a payroll budget set by its market
 * (TINFO bd) and moved by results. Revenue follows winning and the postseason, and the
 * budget follows revenue slowly, so a winning club gains some spending room while its
 * players' raises eat into it.
 */
export const FINANCE_BALANCE = {
  /** Budget at market size bd = budgetAtBd60 + (bd - 60) * budgetPerBd. */
  budgetAtBd60: 242000,
  budgetPerBd: 3000,
  winPctRevenueEffect: 0.8,
  postseasonRevenue: { climax: 0.02, japanSeries: 0.04, champion: 0.06 },
  /** Share of the gap to this season's revenue closed each winter. */
  budgetAdjustment: 0.38,
  minimumBudgetShare: 0.88,
  /** 7b: the budget's ceiling, the same for every club (contracts.ts budgetCeiling): this
   * share of the league's average base budget, 約34.3億. Before, 1.4 times each club's own
   * base (41億 for the biggest market, 34.3億 for the smallest), where a run of titles bought
   * the next run (§3.4 of the proposals). A lower ceiling on each club's own base (1.25, as
   * the proposals suggested) was tried and made the market's size the order of the budgets:
   * the biggest market reached in an ordinary season what was every other club's ceiling,
   * and won the league in most seasons of the long runs. */
  maximumBudgetShare: 1.3,
  /** Surplus carryover (内部留保): share of unused budget retained into next year, and cap as a share of baseBudget. */
  surplusCarryoverRate: 0.5,
  reserveDecayRate: 0.75,
  maximumReserveShare: 0.35,
  /** Merchandise & sponsorship appeal (merchandiseAppeal) from club fan popularity (>55) and
   * star players (popularity >= 75), in 万円, scaled by how the season went. */
  merchandisePerClubPopularityPoint: 900,
  merchandiseClubPopularityPivot: 55,
  merchandiseStarPopularityThreshold: 75,
  merchandisePerStarPlayer: 12000,
  /** 7b: the income itself is shared (merchandiseRevenues): each club keeps this share of
   * what its appeal earns, and the rest goes into a pool the league splits evenly, within 0
   * and the maximum. A popular, winning club still earns the most, but half as far above the
   * league's average as before, and a losing club no longer earns nothing (before, 0 for a
   * losing club and up to 11億 for a winning one with stars). */
  merchandiseShareKept: 0.5,
  maximumMerchandiseRevenue: 80000,
  /** 7c: the league's average merchandise & sponsorship income per club in the season before a
   * new world opens (contracts.ts openingFinances). Its players have played no season, so their
   * popularity still stands on their ability alone and would earn about a third of what a
   * played league's does. Measured over seasons 6-31 of six worlds of 30 seasons: merchandise
   * averages 5.39億 a club, and the budgets settle 1.65億 below the season's revenue (the
   * ceiling, the 課徴金, and a budget that closes only part of the gap each winter). At 4.5億
   * the new world's budgets open where the played league's settle (30.8億 a club). */
  openingMerchandiseRevenue: 45000,
  /** 7b, 課徴金: a club whose payroll ran past its budget (reserve included) loses this share
   * of the excess from the next season's budget. */
  overspendLevyRate: 0.25,
  /** Clubs may overspend the budget by this share to complete a signing. */
  overspendAllowance: 0.03,
  /** 8b 前借り: the user's club may borrow up to this share of its budget from the budget
   * set next winter, in steps of budgetAdvanceStep (万円), and repays it with this interest. */
  maximumBudgetAdvanceShare: 0.1,
  budgetAdvanceStep: 5000,
  budgetAdvanceInterest: 0.1,
  /** A club over budget scales renewals by budget / payroll, down to this factor. */
  minimumRenewalFactor: 0.85,
} as const;

/** Free agency among the league's own players, and the stars leaving for MLB. */
export const FREE_AGENCY_BALANCE = {
  /** Players below this OVR rarely have a market worth declaring for. */
  minimumDeclareOvr: 55,
  baseDeclareChance: 0.1,
  underpaidDeclareWeight: 0.2,
  maximumUnderpaidBonus: 0.25,
  starOvr: 80,
  starDeclareBonus: 0.1,
  losingClubDeclareBonus: 0.08,
  tightBudgetDeclareBonus: 0.08,
  veteranAge: 34,
  veteranDeclarePenalty: 0.08,
  maximumDeclareChance: 0.55,
  /** Bidding: the former club's pull, a contender's pull and budget room. */
  homeBonus: 7,
  contenderBonus: 12,
  minimumBidScore: 2,
  /** Each additional bidder raises the price by this share (up to maximumPremium). */
  competitionPremium: 0.06,
  maximumPremium: 0.25,
  /** 人的補償: A = the former club's top 3 salaries, B = 4th-10th; C has no compensation. */
  rankASalaryPlaces: 3,
  rankBSalaryPlaces: 10,
  protectedPlayers: 28,
  minimumCompensationOvr: 48,
  /** 金銭補償 instead of a player: this share of the free agent's last salary, by rank. */
  cashCompensationShare: { A: 0.8, B: 0.6 },
  /** Stars leaving for MLB, by overseas FA rights or the posting system. */
  mlbMinimumOvr: 95,
  mlbMinimumAge: 23,
  mlbMaximumAge: 33,
  overseasFreeAgencyChance: 0.25,
  postingMinimumServiceYears: 6,
  postingChance: 0.06,
  /** The transfer fee for a posted player, in years of the player's salary (or market
   * value, if higher). */
  postingFeeSalaryYears: 1.5,
  /** 調子 of a player whose posting request the club turned down. */
  postingRefusalForm: -4,
  mlbChancePerOvr: 0.01,
  mlbMaximumChance: 0.5,
  lateCareerAge: 31,
  lateCareerMultiplier: 0.5,
  /** Returning from MLB: not before two seasons abroad, more often with age. */
  minimumYearsAbroad: 2,
  returnChance: 0.12,
  returnAge: 31,
  returnChancePerYearOfAge: 0.08,
  maximumReturnChance: 0.6,
  retireAbroadAge: 38,
} as const;

/**
 * 7d: the seasons the league's stars play in MLB (leagueHistory.ts generateMlbSeason) and
 * what those seasons leave them with when they come home (freeAgency.ts
 * applyMlbExperience). MLB is the stronger league: a season there is drawn from the books'
 * own generators with the player's ratings at `ratingShare` of themselves. His place comes
 * from the player's OVR, with `standingSpread` of a draw on it: from `regularOvr` a regular, from
 * `benchOvr` a part-time player, below it a season in the minors.
 */
export const MLB_BALANCE = {
  ratingShare: 0.86,
  regularOvr: 95,
  benchOvr: 86,
  standingSpread: 6,
  /** MLB clubs run about as NPB's do and bunt far less. */
  clubTendencies: { steal: 1, bunt: 0.3 },
  /** On coming home: a point of 選球眼 (batters) or コントロール (pitchers) for each season as
   * a regular in the majors, up to `maximumApproachGain`; a regular with three such seasons
   * learns 対エース○ (batters, one level) or ピンチ◎ (pitchers); each season wholly in the
   * minors costs a point or two of the player's best rating, up to `maximumRust`. */
  returnEffects: {
    approachGainPerRegularSeason: 1,
    maximumApproachGain: 4,
    seasonsForSpecial: 3,
    rustPerMinorSeason: [1, 2],
    maximumRust: 5,
  },
} as const;

/**
 * The user's signing of a market player is a negotiation: CPU clubs the player would make
 * clearly better bid against the user, and the player weighs every offer. The weights are
 * on a utility scale where a 10% raise is worth about 0.57; the player picks an offer with
 * probability exp(utility / temperature), normalised (the chance the user is shown).
 */
export const NEGOTIATION_BALANCE = {
  /** The user's offer: a share of the asking salary, in steps, and years around the ask. */
  minimumOfferShare: 0.85,
  maximumOfferShare: 1.25,
  offerStep: 0.05,
  maximumExtraYears: 2,
  maximumYears: 6,
  /** A club bids seriously only for a player who betters its regular there by this much
   * OVR, and only the keenest few do. */
  minimumUpgrade: 3,
  maximumRivals: 3,
  /** How many clubs pursue a player: (OVR - suitorBaseOvr) / suitorOvrPerClub, give or take
   * suitorSpread, from none for a role player to maximumRivals for a star. */
  suitorBaseOvr: 55,
  suitorOvrPerClub: 12,
  suitorSpread: 0.7,
  /** A rival's raise on the ask is the competition premium times its eagerness. */
  rivalEagerness: { minimum: 0.4, maximum: 1.2 },
  bidNoise: 0.9,
  utility: {
    /** Per unit of log(salary / ask). */
    money: 6,
    /** Per year short of the ask, and per year beyond it (veterans prize security more). */
    shortYear: 0.6,
    extraYear: 0.15,
    veteranExtraYear: 0.45,
    veteranAge: 32,
    /** Times the club's last win percentage above .500. */
    contender: 4,
    /** The former club (宣言残留). */
    home: 0.8,
    /** A place in the lineup or the rotation, or a seat on the bench. */
    regular: 0.4,
    bench: -0.4,
    /** Times the club's budget against the league mean, less one: a big market's pull. */
    market: 1.2,
    /** Standard deviation of the player's own leaning toward each club. */
    taste: 0.35,
    temperature: 0.7,
    /** With no rival bidding, the player can still turn the offer down and wait. */
    outsideOption: -1.8,
  },
} as const;

/** Each CPU club's winter plan (see clubPlan.ts). */
export const CLUB_PLAN_BALANCE = {
  coreSize: 15,
  rebuildWinPct: 0.42,
  agingRebuildWinPct: 0.47,
  agingCore: 29.5,
  contendWinPct: 0.55,
  contendBudgetRoomShare: 0.05,
  youngAge: 27,
  contendBidBonus: 3,
  rebuildYoungBidBonus: 2,
  rebuildVeteranBidPenalty: 6,
  rebuildAgeTradeWeight: 0.25,
  contendOvrTradeWeight: 0.1,
  rebuildRetentionPerYear: 0.8,
  /** 7b: the draft of a club on the 若手・育成重視 policy (the user's, when おまかせ drafts):
   * added to a prospect's score for the route in and the ceiling. The scores run on the
   * prospect's OVR scale, and the scouts' own opinions differ by up to about 4. */
  youthPolicyDraft: { highSchool: 4, industrial: -2, elite: 4 },
} as const;

/** The top-team (一軍) registration: NPB allows 31, split here between pitchers and
 * fielders. CPU clubs review theirs weekly and whenever an active player is hurt. */
export const ACTIVE_ROSTER_BALANCE = {
  limit: 31,
  pitchers: 15,
  starters: 6,
  closers: 2,
  catchers: 2,
  reviewDays: 7,
  /** This many exhausted active relievers call for a bullpen move before the next game. */
  tiredRelieversForMove: 3,
  /** 出場選手登録の抹消: a player taken off the 一軍 can be registered again only this many
   * days later (the day of the move counts as the first). */
  reregistrationDays: 10,
  /** 7a: a light injury of at most this many games keeps an active player registered
   * (day-to-day, as clubs do with a knock); a longer one sends him down. */
  dayToDayGames: 3,
} as const;

/** 二軍戦 (engine/farmLeague.ts). */
export const FARM_BALANCE = {
  /** The share of its first team's game days a farm team also plays (about 120 of 143). */
  playShare: 0.85,
  /** A farm team short of this many healthy players sits the day out. */
  minimumFielders: 7,
  minimumPitchers: 3,
  /** Innings before a tied farm game is called. */
  maxInnings: 10,
  /** A farm start: up to base + stamina * perStamina pitches; a rehab start is cut short. */
  starterPitches: { base: 55, perStamina: 0.55, maximum: 105, rehab: 45 },
  /** Days a farm starter rests between starts, and any arm between outings for a start. */
  starterRestDays: 6,
  outingRestDays: 4,
  /** A reliever's outing: about an inning. */
  relieverPitches: 28,
  /** The playing time goes to the young: added to the rank for a place in the farm nine. */
  youthBonus: { age22: 8, age25: 4 },
  /** Random spread in that rank, so the farm's bench gets its at-bats too. */
  playingTimeSpread: 10,
  /** Rehab games (リハビリ登板) after an injury of this severity heals in the farm. */
  rehabGames: { light: 0, mid: 2, heavy: 4 },
  /** Steal attempts: only from this speed up; chance and success grow with speed. */
  steal: { minimumSpeed: 60, attemptScale: 160, baseSuccess: 0.55 },
  /** The CPU's call-ups: a farm line moves a player's rank for a 一軍 place by at most this
   * much, once its sample is big enough (昇格スコア). */
  form: { minimumPa: 40, minimumOuts: 45, opsScale: 15, eraScale: 1.2, minimum: -3, maximum: 4 },
  /**
   * Growth (playingTimeGrowthMultiplier): a player out of the 一軍 develops faster the more they
   * play in the farm, by `slope` per full farm season, about a typical farm workload
   * (`pivot`): a farm regular a little faster, one who plays nowhere a little slower, and the
   * farm on the whole adds no talent to the league (25-season drift).
   */
  growth: { regularPa: 450, regularOuts: 390, regularGames: 50, slope: 0.1, pivot: 0.55 },
} as const;

export const POSITION_CONVERSION_BALANCE = {
  startingAptitude: { minimum: 15, maximum: 28 },
  ceiling: 80,
  annualGain: { minimum: 3, maximum: 9 },
  ageFactor: { young: 1.3, prime: 1, veteran: 0.7, late: 0.45 },
  ageThresholds: { young: 24, prime: 28, veteran: 32 },
} as const;

export const FOREIGN_PLAYER_BALANCE = {
  registeredLimit: 5,
  simultaneousHitterLimit: 3,
  // NPB's 一軍 registration: at most four foreign players, and not four pitchers or four
  // fielders (three of one side at most).
  activeLimit: 4,
  activeSideLimit: 3,
  marketPlayers: 20,
  marketPitchers: 8,
  /**
   * 7d: most foreign batters clubs can bring over are sluggers, built for power at the cost
   * of contact and speed (the means of generateBatter's draws move by `shift`), as NPB's
   * 助っ人 are. Before, they were built like the league's own hitters: foreign regulars hit
   * 8.7 home runs a 600 PA against the Japanese regulars' 12.9 and had 3.5% of the 30-homer
   * seasons, where in NPB they have about two in five.
   */
  sluggerProfile: { share: 0.7, shift: { contact: -8, power: 24, speed: -10 } },
  /** 7b: the market's quality moves with the league's regulars (market.ts
   * foreignMarketShift): by their level's distance from a new world's, within these bounds.
   * Before, it stayed where a new world's was while the league's best kept improving. It
   * does not fall below a new world's market: the generated rosters a world is settled from
   * start below this level, and the opening world was tuned with the market as it was. */
  marketLevel: {
    // leagueRegularLevel of new worlds (8 seeds: 78.0 to 79.9 and 63.3 to 67.9).
    reference: { fielders: 79, pitchers: 65 },
    minimumShift: 0,
    maximumShift: 12,
  },
  originWeights: {
    アメリカ: 0.42,
    ドミニカ共和国: 0.22,
    ベネズエラ: 0.12,
    キューバ: 0.08,
    メキシコ: 0.05,
    韓国: 0.04,
    台湾: 0.04,
    その他: 0.03,
  },
  contractYearWeights: {
    oneYear: 0.62,
    twoYears: 0.28,
    threeYears: 0.1,
  },
  adaptation: {
    standardMean: 0.99,
    standardDeviation: 0.055,
    disappointmentRate: 0.12,
    disappointmentMinimum: 0.82,
    disappointmentMaximum: 0.93,
    immediateBreakthroughRate: 0.03,
    breakthroughMinimum: 1.1,
    breakthroughMaximum: 1.2,
    annualRegressionToAverage: 0.28,
    annualPerformanceShare: 0.025,
    annualVariation: 0.018,
    annualBreakthroughRate: 0.025,
    annualSetbackRate: 0.075,
    minimumFactor: 0.8,
    maximumFactor: 1.25,
  },
  contractReview: {
    renewalScoreThreshold: 58,
    mlbMinimumOvr: 90,
    mlbMaximumAge: 32,
    mlbMinimumPerformanceSignal: 0.2,
    mlbBaseRate: 0.04,
    mlbOvrRate: 0.015,
    mlbMaximumRate: 0.25,
  },
} as const;

export const PITCHER_USAGE_BALANCE = {
  fatigue: {
    recoveryPerCalendarDay: 16,
    /** 鉄人: each level speeds up how fast a pitcher sheds fatigue. */
    ironRecoveryPerLevel: 0.09,
    maximumSelectable: 65,
    emergencyMaximum: 96,
    /** Relievers rest after this many days in a row. */
    maximumConsecutiveDays: 2,
    selectionPenaltyPerPoint: 1.25,
    consecutiveAppearancePenalty: 12,
    starterBaseLoad: 10,
    starterPitchLoad: 0.85,
    relieverBaseLoad: 21,
    relieverPitchLoad: 2,
    closerBaseLoad: 22,
    closerPitchLoad: 2,
    staminaLoadAdjustment: 0.0035,
    minimumStaminaMultiplier: 0.78,
    maximumStaminaMultiplier: 1.18,
  },
  pitchCount: {
    starterBase: 76,
    starterStaminaShare: 0.34,
    starterVariation: 10,
    relieverBase: 10,
    relieverStaminaShare: 0.08,
    relieverVariation: 6,
    closerBase: 9,
    closerStaminaShare: 0.08,
    closerVariation: 4,
    /** A starter knocked around early comes out sooner: from his `minimumRuns`th run
     * charged before the sixth inning, each run takes `pitchesPerRun` off his leash. */
    earlyHook: { beforeInning: 6, minimumRuns: 4, pitchesPerRun: 6 },
    /** Extra pitches the current pitcher throws when no rested reliever is left. */
    exhaustedBullpenStretch: 30,
    exhaustedBullpenReliefStretch: 18,
    /** A game this many runs apart either way is lopsided: a reliever works
     * `blowoutReliefStretch` more pitches (a long man's few innings), so the bullpen is not
     * emptied one inning at a time. */
    blowoutMargin: 5,
    blowoutReliefStretch: 22,
    /** From `fromInning` on, a starter who has not allowed a hit works `extraPitches` past
     * his usual limit: a no-hitter is decided on the field, and he leaves only when he is
     * clearly spent. */
    noHitBid: { fromInning: 7, extraPitches: 25 },
    /** From the ninth, with a lead of three or fewer or a tie, the closer takes over from the
     * starter unless he is throwing a shutout or dominating (at most `dominantMaximumRuns`
     * runs and `dominantMaximumBaserunners` hits, walks and hit batsmen) with a reasonable
     * pitch count: `pitchesForInning` left before his limit when he goes out for the inning.
     * Then he keeps the ball while he has pitches left. */
    lateStarter: { dominantMaximumRuns: 1, dominantMaximumBaserunners: 4, pitchesForInning: 20 },
  },
  strikeoutTail: {
    ratingDeltaSoftness: 45,
    ratingEffectSoftness: 0.24,
    maximumRatingEffect: 0.102,
  },
} as const;

// Defence: who fields a batted ball, how well, and how often they misplay it.
// Error rates are set so a club commits about 69 errors over a 143-game season, pitchers'
// own misplays and catchers' throwing errors on steals included: NPB 2025 averaged 69.3
// per club (57-78 by club).
/**
 * The bench in a game: pinch hitters, pinch runners and defensive replacements, for every
 * club (the user's 控えの起用 setting picks `active` or `standard`, or keeps the starters in).
 * Innings count from 0, as in simHalf: 6 is the seventh.
 */
export const SUBSTITUTION_BALANCE = {
  pinchHitter: {
    fromInning: 6,
    /** The batting side's lead (negative: behind) in which the manager goes to the bench. */
    minimumLead: -3,
    maximumLead: 1,
    /** How much better the pinch hitter must look than the batter due up, on the
     * designated-hitter scale plus the platoon edge and form. A runner in scoring position
     * lowers the bar. */
    margin: { active: 4, standard: 7 },
    scoringPositionRelief: 2,
    platoonValue: 4,
    formValue: 0.5,
    fatiguePerPoint: 0.1,
    maximumPerGame: { active: 4, standard: 3 },
  },
  pinchRunner: {
    fromInning: 6,
    minimumLead: -2,
    maximumLead: 1,
    /** A runner this slow or slower can be run for, by one at least this fast and this much
     * faster. */
    maximumRunnerSpeed: 52,
    minimumSpeed: 62,
    speedMargin: { active: 14, standard: 18 },
    maximumPerGame: { active: 3, standard: 2 },
  },
  defensive: {
    fromInning: 7,
    minimumLead: 1,
    maximumLead: 3,
    /** How much better (fielding score at the position) the replacement must be. */
    margin: { active: 7, standard: 11 },
    /** Aptitude a replacement needs at the position. */
    minimumAptitude: 70,
    maximumPerGame: { active: 2, standard: 1 },
  },
  /** A pinch hitter or runner with this aptitude at the vacated position takes the field
   * there; with less, a bench player who has it does. */
  stayInFieldAptitude: 60,
  /** Aptitude at 捕手 that lets a player go behind the plate. */
  catcherAptitude: 50,
} as const;

/**
 * 調子: a number from -10 to 10 on every player, moved after each game played by where it
 * was (it drifts back toward 0), a random step, and how the game went against what the
 * player usually does, so a hot hitter is one whose results have run ahead of the usual lately. It
 * moves a plate appearance by `effectPerPoint` a point, the same both ways, so the league
 * average stays where it is.
 */
/**
 * 采配モード: the 勝負所 at which a game the user watches stops for the user's call, a few
 * a game at most. From the seventh inning, at bat when the user's club is tied or behind by
 * up to two with a runner in scoring position (or on first with nobody out); in the field
 * when it is tied or ahead by up to three and the AI would change pitchers, or a runner is
 * in scoring position with fewer than two out. No more than `perHalfInning` stops a half.
 */
export const MANAGER_MODE_BALANCE = {
  fromInning: 7,
  batting: { minimumLead: -2, maximumLead: 0 },
  fielding: { minimumLead: 0, maximumLead: 3 },
  perHalfInning: 2,
} as const;

/** How often 采配モード stops a game, as the user sets it: ふつう is the rule above; 多め
 * starts from the 5th and takes wider margins; 少なめ keeps to the 8th on and the closest
 * games, once a half. */
export const MANAGER_MODE_FREQUENCY = {
  many: {
    fromInning: 5,
    batting: { minimumLead: -3, maximumLead: 1 },
    fielding: { minimumLead: -1, maximumLead: 4 },
    perHalfInning: 2,
  },
  normal: MANAGER_MODE_BALANCE,
  few: {
    fromInning: 8,
    batting: { minimumLead: -1, maximumLead: 0 },
    fielding: { minimumLead: 0, maximumLead: 2 },
    perHalfInning: 1,
  },
} as const;

export const FORM_BALANCE = {
  limit: 10,
  persistence: 0.8,
  /** Half-width of the uniform random step (standard deviation 1.6). */
  noise: 2.77,
  /** Weight of the game's result against expectation, per (plate appearances / 4)^0.5. */
  resultWeight: 1.2,
  /** Each team game sat out, form drifts this share of the way back toward 0. */
  restDecayPerGame: 0.03,
  effectPerPoint: 0.004,
  /** The value of a plate appearance's outcome (a simple linear-weights scale). A game is
   * judged against the player's own season so far, never against the league: a great
   * hitter is not "beating expectations" by being great, so form stays neutral to talent.
   * Until the season has `minimumSample` plate appearances (batters faced, for a pitcher)
   * to judge by, only the random step moves it. */
  outcomeValue: { walk: 0.7, single: 0.9, double: 1.25, triple: 1.6, homeRun: 2, otherHit: 1 },
  minimumSample: 60,
  /** Labels: at or above (below, for the negatives) these. Form spreads with a standard
   * deviation near 3.3 for everyday players (2.6 for pitchers), so about 14% of regulars
   * read 好調 and 14% 不調, and 2 to 3% each 絶好調 / 絶不調. */
  labels: { hot: 6.5, good: 3.5, bad: -3.5, cold: -6.5 },
} as const;

/**
 * Fatigue of position players, 0-100: each game played adds the load of the position (a
 * substitute half of it), and each calendar day takes off `recoveryBase` and
 * `recoveryShare` of what is left. The load grows for a player with little スタミナ and for
 * a veteran. Playing every game, an average fielder settles after a game near 75 as a
 * catcher, 51 at shortstop, 33 at first base and 17 as the DH (a shortstop starts the next
 * game near 45, past most clubs' rest point). Above `effectFrom` it costs a little at the plate
 * and raises the chance of getting hurt; from `restFrom` the regular season gives him a day
 * off when someone else can play his position (7a: before it, nothing but a catcher's run of
 * starts ever sat a regular, and some 70 fielders a year played every game).
 */
export const FIELDER_FATIGUE_BALANCE = {
  load: {
    捕手: 9.5,
    遊撃手: 6.8,
    二塁手: 6.8,
    中堅手: 6.8,
    三塁手: 6,
    左翼手: 5.4,
    右翼手: 5.4,
    一塁手: 4.8,
    DH: 3,
  },
  substituteShare: 0.5,
  recoveryBase: 1,
  recoveryShare: 0.1,
  /** スタミナ: each point below `pivot` (about the settled league's everyday fielder) adds
   * this share of the load, each point above takes it off, within the bounds. */
  staminaLoad: { pivot: 60, perPoint: 0.008, minimum: 0.75, maximum: 1.3 },
  /** Age: from `from`, each year adds this share of the load, up to `maximum`. */
  ageLoad: { from: 31, perYear: 0.035, maximum: 0.35 },
  effectFrom: 30,
  /** The batting penalty at fatigue 100 (linear from `effectFrom`). */
  maximumBattingPenalty: 0.05,
  /** The injury chance multiplier at fatigue 100 (linear from 1 at `effectFrom`). */
  maximumInjuryMultiplier: 2,
  /** The lineup: each point above `effectFrom` takes this off a starter's score (times the
   * club's fatigue reaction), so a tired regular gives way to a backup nearly as good. */
  lineupPenaltyPerPoint: 0.3,
  /** 休養日: from this fatigue a regular-season lineup sits him when someone else can play
   * his position (a club's own order too, as the catcher's rest). Each club has its own
   * point by its fatigue reaction (aiStrategy): the most careful rest a regular from
   * `minimum`, the hardest-driving ride him to `maximum`. */
  restFrom: { minimum: 38, maximum: 46 },
  /** Times the club's fatigue reaction: a star far better than his backup plays through. */
  restPenalty: 30,
  /** Shown as 疲労 from here, 疲労大 (a day off likely) from `heavy`. */
  tired: 34,
  heavy: 42,
} as const;

export const FIELDING_BALANCE = {
  defaultDefenseScore: 50,
  /** Share of up-the-middle ground balls the pitcher fields himself. */
  pitcherGroundBallShare: 0.22,
  /** Playing out of position costs range; scales the aptitude shortfall into rating points. */
  outOfPositionPenaltyScale: 34,
  strongArmPerLevel: 4,
  // Reach-on-error rates by batted-ball type. Trimmed by a tenth when pitchers' own errors
  // and catchers' throwing errors began to be charged, so the club total stayed near NPB's.
  errorBaseRate: {
    ground: 0.0318,
    line: 0.0146,
    fly: 0.0046,
    popup: 0.0073,
  },
  pitcherErrorFactor: 0.7,
  errorDefenseScale: 130,
  minErrorRate: 0.001,
  maxErrorRate: 0.12,
} as const;

// simAB probability model. Context multipliers intentionally stay small so player ratings remain primary.
/**
 * A pitcher's repertoire as the at-bat model reads it (engine/arsenal.ts): every pitch's
 * キレ, 変化量 and 制球 count, not only the best breaking ball's キレ.
 */
export const ARSENAL_BALANCE = {
  /** A breaking ball's stuff is its キレ and 変化量 together. */
  sharpnessWeight: 0.55,
  breakWeight: 0.45,
  /** How strongly a pitcher leans on his best breaking ball: a pitch this many points of
   * stuff behind it is thrown e (2.7) times less often. */
  usageSoftness: 10,
  /** A second and third breaking ball keep the hitter guessing: rating points per pitch of
   * effective depth past the first (counted from the usage, so a show-me pitch adds little). */
  depthBonusPerPitch: 2.5,
  maximumDepthBonus: 5,
  /** How often the fastball is thrown: less with more breaking balls, more when it is the
   * better pitch. */
  fastballShare: {
    base: 0.55,
    perExtraBreakingBall: 0.04,
    perStuffPoint: 1 / 300,
    minimum: 0.35,
    maximum: 0.7,
  },
  /** Walks: the part of the effective control that comes from each pitch's own 制球, by
   * how often it is thrown. */
  commandShare: 0.35,
  /** Calibrated on settled leagues (pitch 制球 develops with 制球 since 7a): what keeps the
   * mix's stuff and command on the scales the old best-breaking-ball キレ and the overall
   * 制球 were on, so the league's strikeout and walk rates stay where they were. */
  stuffOffset: 1.5,
  commandOffset: 5.5,
} as const;

export const AT_BAT_BALANCE = {
  strikeout: {
    /** 7d: 0.22 before; raised as contact came to cut strikeouts further
     * (batterContactScale), which keeps the league's at about 20% of plate appearances. */
    baseRate: 0.245,
    velocityScale: 210,
    movementScale: 270,
    breakingBallScale: 320,
    /** 7d: 190 and a softness of 45 before, under which the regulars' strikeouts barely
     * fell with contact (0.04 points a point): a 120-contact hitter struck out as often as a
     * 60-contact one with the same power. */
    batterContactScale: 120,
    /** How far contact keeps cutting strikeouts at the top (softRatingDelta's softness). */
    batterContactSoftness: 90,
    /**
     * A slugger swings to drive the ball and misses more: strikeouts per point of power
     * above the league regulars' level (`powerSwingReference`), fewer below it. 7a: before
     * it a slugger struck out as seldom as a singles hitter of the same contact, so the
     * home-run leaders also led in batting average.
     */
    powerSwingPerPoint: 0.0015,
    powerSwingReference: 75,
    fatiguePenalty: 0.26,
    minRate: 0.07,
    maxRate: 0.34,
  },
  walk: {
    // The base rate moves with controlScale: league control sits a little below 50, so a
    // stronger control term also shifts the league mean. Tuned to NPB 2025's 7.1% of PA.
    baseRate: 0.0695,
    // Control is a real lever: elite control takes about 2.6 points off a pitcher's walk
    // rate, so qualified starters spread from about 4% to 10% as in NPB (3.6%-8.7%).
    controlScale: 900,
    disciplineScale: 1100,
    fatigueBonus: 0.16,
    minRate: 0.018,
    maxRate: 0.16,
  },
  // NPB 2025: 49.6 hit batters per club (0.93% of PA).
  hitByPitch: { baseRate: 0.008, fatigueBonus: 0.004, minRate: 0.004, maxRate: 0.022 },
  // Stage 2 — what kind of ball was hit. Shares are the league-average mix before the
  // pitcher's and batter's tendencies move them; NPB sits near 45% grounders, 20% liners,
  // 27% fly balls and 8% pop-ups.
  battedBall: {
    shares: { ground: 0.45, line: 0.191, fly: 0.27, popup: 0.08 },
    groundPerPitcherLevel: 0.035,
    flyPerPitcherMovement: 0.0016,
    groundPerBatterOppoLevel: 0.02,
    flyPerBatterPullLevel: 0.025,
    flyPerPowerPoint: 0.0022,
    /** Line drives per point of contact above 50 (tapered at the top like the hit rate on
     * contact). The base line share is lowered to match, so the league's mix is where it
     * was with power behind the line drives. */
    linePerContactPoint: 0.0011,
    minShare: 0.02,
  },
  // Stage 3 — pull / centre / opposite field.
  direction: {
    shares: { pull: 0.38, center: 0.34, oppo: 0.28 },
    pullPerPullLevel: 0.05,
    oppoPerOppoLevel: 0.05,
    centerPerSprayLevel: 0.03,
    minShare: 0.05,
  },
  // Stage 4 — does the ball fall in. These are hit rates on contact BEFORE the fielder's
  // ability is applied, so they sit above the finished BABIP.
  hitOnContact: {
    /** Hit rates for a fielder of league-average defence (defenseReference). Raised a
     * little when 対エース○ stopped inflating its holders' hit rates and the speed/contact top
     * end was tapered, so the league BABIP (about .290) did not move. 7c: raised again (from
     * 0.191 / 0.602 / 0.148) with the home-run cut: the fly balls that no longer carried out
     * were mostly caught, and the world opening on its settled, better gloves took the
     * league BABIP from .286 to .282 and its .300 hitters below NPB's band (2.0 a season,
     * against 3-18). Back at .289, with 4.5 of them. 7d: lowered by 0.007 each as contact
     * came to count for more (contactKnee, ballsInPlay.contactScale), which keeps the league
     * BABIP near .293 while the best hitters' climbs. */
    base: { ground: 0.191, line: 0.604, fly: 0.147, popup: 0.01 },
    /** Rating points of fielder defence needed to move the hit rate by one unit. Team
     * defence is the widest run-prevention lever, so it is kept gentle enough that a
     * club's gloves do not outweigh its pitching staff. */
    defenseScale: 480,
    defenseReference: 63.5,
    /** Batter speed matters most on ground balls, least in the air. */
    speedScale: { ground: 700, line: 4000, fly: 4000, popup: 8000 },
    /** Speed and contact count in full up to 75 (25 over average, a good regular) and with
     * diminishing returns above it (see kneeSoftRatingDelta). Linear all the way, the
     * fastest high-contact hitters ran BABIPs over .400 and hit-leader seasons of 230-260
     * (NPB record: 216). */
    topEndKnee: 25,
    topEndSoftness: 40,
    /**
     * Contact's own knee and softness (its hit rate on contact and its line drives). 7d: in
     * full up to 95 (from 75, which is below the median regular's 84), then flattening fast:
     * at 75 a 110-contact hitter batted .271 and a 120 one .275 against a .247 qualifier, and
     * the league had 4.5 .300 hitters a season against NPB's 9. A softer top (40) let the
     * best of them bat .40 with .500 BABIPs, and 20 still gave a 242-hit season and a
     * .386 batting champion in 40 seasons (15: 216 and .374, with 9.3 .300 hitters a season).
     */
    contactKnee: 45,
    contactSoftness: 15,
    /** Balls hit to the gaps and down the lines are harder to field than centre cuts. */
    directionFactor: { pull: 1.04, center: 0.93, oppo: 1.03 },
    /** Rating points of pitcher stuff (velocity, movement and best breaking ball averaged)
     * needed to move the hit rate by one unit; see pitcherContactEdge. */
    pitcherContactScale: 1100,
    /** The stuff rating at which the edge is zero: the settled league's ball-in-play
     * weighted mean (57-58 over 40 measured seasons), so the edge averages out. Re-measure it
     * whenever the pitcher rating distribution moves, or league BABIP will drift with it. */
    pitcherContactReference: 57,
    minRate: 0.01,
    maxRate: 0.92,
  },
  // Stage 4b — a fly ball that carries out. Only outfield fly balls and line drives are
  // eligible; the batter's power moves this far more than anything else.
  homeRunOnFly: {
    // 7c: 0.033 before. Once the world opened at the level its played seasons settle at
    // (burnInPlayingTime.ts), its league hit about 1280 home runs a season from the first to
    // the thirtieth (six worlds of 30 seasons), above NPB's 1000-1200 (target 1096). Lowered
    // by 12%: about 1070 in a new world's first season and 1100-1140 over the thirty that
    // follow (docs/improvement-proposals-2.md 1.1). See hitOnContact.base for the hits.
    flyBase: 0.029,
    lineDriveFactor: 0.28,
    powerCurveReference: 60,
    // Power has its own rating curve (kneeSoftRatingDelta), not the strikeout tail's. 7d: in
    // full up to 120 (`powerKnee` 70 over 50), so each point there multiplies the home runs
    // by the same factor (1.028, `powerCurveScale`), then flattening fast. Before, a softness
    // of 120 from 50 up (scale 22) gave 100-power regulars 17 home runs a 600 PA and 130-power
    // ones only 31: 2.9 30-homer seasons a year against NPB's 6, 0.4 40-homer ones against
    // 1.4. Without the knee, a 130-power hitter on a hot streak reached 79.
    powerKnee: 70,
    powerDeltaSoftness: 25,
    powerCurveScale: 36,
    minimumPowerLogMultiplier: -1.6,
    // A guard rather than the shape of the curve: not reached in play.
    maximumPowerLogMultiplier: 2.4,
    velocityScale: 3400,
    movementScale: 3400,
    directionFactor: { pull: 1.4, center: 0.85, oppo: 0.62 },
    fatigueBonus: 0.18,
    // アーチスト is a finishing touch on top of power, not the source of the tail: at the old
    // 1.38-1.78x its holders (about a tenth of regulars) owned four in five 30+ HR seasons,
    // and stacked with プルヒッター and a hitter's park it produced lone 50+ seasons while
    // 120-130 power hitters without it stalled near 25. 7d: the more power, the more it adds,
    // as its description says (1.05x and a point for each 3 of power over 60, to 1.25x at
    // 120): it was 1.3x from 75 power up. Regulars now learn it from their power
    // (PLAYER_DEVELOPMENT_BALANCE.specialAcquisition), so it sits on two in five 120-power
    // hitters, not one in nine at every level.
    sluggerBaseMultiplier: 1.05,
    sluggerPowerBonusScale: 300,
    sluggerMaximumPowerBonus: 0.2,
    minRate: 0.0005,
    maxRate: 0.6,
  },
  // Stage 5 — how far the batter got on a hit. Calibrated to NPB 2025, where doubles were
  // 3.6% and triples 0.41% of plate appearances (192.9 and 21.9 per club); the speed bonus
  // below adds about two points to every share in a league of 70-speed regulars.
  hitType: {
    tripleShare: { ground: 0.004, line: 0.019, fly: 0.026, popup: 0 },
    doubleShare: { ground: 0.024, line: 0.195, fly: 0.275, popup: 0.02 },
    /** Balls into the gaps stretch into extra bases far more often. */
    directionExtraBase: { pull: 1.08, center: 1.16, oppo: 1.0 },
    speedScale: 900,
    outfieldArmScale: 1100,
  },
  groundBall: {
    // Share of ground balls that become a double play *when one is possible* (runner
    // forced at first, fewer than two outs).
    doublePlayShare: 0.32,
    // Of the other ground-ball outs with a runner forced at first, the share where the
    // fielder takes the lead runner at second and the batter is safe at first (a fielder's
    // choice): likelier with a strong-armed fielder, less likely with a fast runner.
    forceAtSecond: {
      base: 0.37,
      fielderArmScale: 400,
      runnerSpeedScale: 350,
      minimumShare: 0.15,
      maximumShare: 0.6,
    },
  },
  baseRunning: {
    scoreFromFirstOnDouble: { standard: 0.43, fast: 0.58 },
    scoreFromSecondOnSingle: { standard: 0.45, fast: 0.58 },
    scoreFromThirdOnGroundOut: 0.55,
    scoreFromThirdOnFlyOut: 0.38,
    // An unforced runner on second taking third on a ground out (typically to the right side).
    advanceFromSecondOnGroundOut: 0.45,
    // A runner counts as "fast" from their own speed rating, not the batter's.
    fastRunnerSpeed: 72,
    // 走塁センス lifts a runner over the fast threshold without needing raw speed.
    baseRunningInstinctSpeedBonus: 6,
  },
  // Sacrifice bunts, in the textbook situation (no outs, a runner to move over, nobody on
  // third). A manager gives up the out when the batter is worth less than the base: a weak
  // hitter for his lineup who can bunt, above all late in a close game. NPB 2025 clubs
  // bunted 92.8 times (Pacific, with the DH: 77).
  sacrificeBunt: {
    /** The batter's value at the plate: contact and power, measured against his lineup's mean. */
    hitterContactWeight: 0.5,
    hitterPowerWeight: 0.5,
    /** Lineup mean of that value when no lineup is given (a settled league's). */
    defaultLineupHitterValue: 76,
    /** A batter this far above the lineup mean is the point where bunting stops paying. */
    weaknessOffset: 14,
    weaknessScale: 30,
    maximumWeakness: 1.6,
    /** Bunting skill from the 送りバント rating: a poor bunter barely helps by trying. */
    skillFloorRating: 20,
    skillScale: 45,
    minimumSkill: 0.2,
    maximumSkill: 1.6,
    attemptScale: 0.74,
    attemptPerSpecialLevel: 0.05,
    /** Real power is never bunted away: the rate fades from this power to zero over the scale. */
    powerVetoStart: 80,
    powerVetoScale: 20,
    trailingFactor: 0.4,
    leadingFactor: 0.55,
    // Five runs or more apart either way, a sacrifice gives away an out for nothing.
    blowoutMargin: 5,
    blowoutFactor: 0.08,
    lateCloseFactor: 1.3,
    /** Soft ceiling on the situational rate (rate / (1 + rate / saturation)). */
    saturation: 1.2,
    maximumAttemptRate: 0.95,
    /** A failed attempt: the batter swings away after fouling the bunt off, the lead runner
     * is forced out with the batter safe at first, or the bunt is popped up (the rest). */
    failure: { swingAwayShare: 0.4, leadRunnerForcedShare: 0.45 },
    baseSuccessRate: 0.78,
    successRatingScale: 125,
    successPerSpecialLevel: 0.045,
    minimumSuccessRate: 0.35,
    maximumSuccessRate: 0.94,
  },
  // Steals. NPB 2025: 0.759 attempts per club game at a 70.7% success rate, the leader at
  // 35 and 11 players at 20 or more.
  stealing: {
    /** A runner's attempt rate on a steal chance of second grows with speed, convex at first
     * and saturating at the top (raw / (1 + raw / saturation)), so 90- and 110-speed runners
     * are told apart instead of sharing a cap. */
    attemptBase: 0.05,
    attemptPivotSpeed: 70,
    attemptSpeedScale: 22,
    attemptSaturation: 0.25,
    /** With two out the runner goes less often, to get into scoring position. */
    twoOutFactor: 0.7,
    stealerSpecialMultiplier: 1.4,
    stealerGoldMultiplier: 1.6,
    /** Situational restraint and battery deterrence both lower the rate; this restores the
     * league-wide level while keeping attempts concentrated on speed clubs and close games. */
    leagueRateCalibration: 1.65,
    minimumAttemptRate: 0.004,
    maximumAttemptRate: 0.29,
    baseSuccessRate: 0.6,
    successSpeedScale: 280,
    catcherArmScale: 420,
    pitcherControlScale: 900,
    goldSuccessMultiplier: 1.12,
    minimumSuccessRate: 0.4,
    maximumSuccessRate: 0.92,
    /** A catcher's throw into center field on a successful steal of second (the runner takes
     * third), rarer the stronger his arm. */
    throwingErrorRate: 0.04,
    throwingErrorArmScale: 150,
  },
  ballsInPlay: {
    baseAverage: 0.298,
    speedScale: 1600,
    /** 7d: 1500 before; see hitOnContact.contactKnee. */
    contactScale: 1000,
    minAverage: 0.22,
    maxAverage: 0.36,
  },
  // Only about 37% of plate appearances give the batter the platoon edge in a settled league
  // (most pitchers and batters throw and bat right; pinch hitters add a little), so the two
  // sides are set to leave the league's average where the old ±1.8% split had it at 36%
  // (0.3725 × 1.04 + 0.6275 × 0.968 ≈ 0.36 × 1.018 + 0.64 × 0.982): wide enough for a
  // left-handed pinch hitter or reliever to be a real choice.
  platoon: {
    batterAdvantageMultiplier: 1.04,
    pitcherAdvantageMultiplier: 0.968,
  },
  familiarity: {
    perPriorMatchup: 0.004,
    maxMultiplier: 1.016,
  },
  catcherLead: { baseMultiplier: 0.86, ratingShare: 0.14, fallbackMultiplier: 0.93 },
  mastery: { baseMultiplier: 0.92, ratingShare: 0.08, defaultMastery: 0.75 },
  // Specials that act on the game outside the plate-appearance rate formulas.
  specials: {
    /** 疲れにくい: each level stretches how far a stamina rating carries the pitcher. */
    toughPerLevel: 0.07,
    /** 配球の妙: each level adds to the catcher's effective game calling. */
    gameCallingPerLevel: 4,
    /** 勝負強さ: contact bonus with a runner in scoring position. */
    clutchHitPerLevel: 0.022,
    /** 対エース○: share of a pitcher's strikeout, home-run and contact edges each level
     * cancels (level 5 takes back three quarters). It used to multiply the batter's hit and
     * home-run rates outright (up to 1.5x against an ace), lifting holders far past even:
     * with under a tenth of lineup spots they had two in five of the top-five hits seasons. */
    aceShieldPerLevel: 0.15,
    /** 初球○/×: swinging early trades walks for balls in play. */
    firstPitchWalkPerLevel: 0.05,
    firstPitchContactPerLevel: 0.012,
    /**
     * The most アベレージ, 広角打法, 安打製造機 and 芸術的流し打ち together lift a ball in
     * play's chance of a hit (hitSkillMultiplier). 7d: once a regular could learn them, a
     * 130-contact hitter holding all of them (1.33x) batted .442. At 1.12 the league's hits
     * leader averaged 204 with 1.0 seasons of 200 a year and a 242 (NPB record: 216); at 1.10,
     * with contactSoftness 15, 199, 0.65 and 216.
     */
    maximumHitSkillMultiplier: 1.1,
  },
} as const;
