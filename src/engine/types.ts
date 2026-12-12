export type TeamKey =
  | 'giants'
  | 'tigers'
  | 'baystars'
  | 'dragons'
  | 'carp'
  | 'swallows'
  | 'hawks'
  | 'eagles'
  | 'marines'
  | 'lions'
  | 'buffaloes'
  | 'fighters';
export type League = 'central' | 'pacific';
export type FieldPosition =
  '捕手' | '一塁手' | '二塁手' | '三塁手' | '遊撃手' | '左翼手' | '中堅手' | '右翼手';
export type Temperament = 'bigStage' | 'steady' | 'pressure';
export type PitcherRole = '先発' | 'リリーフ' | 'クローザー';
export type Maturity = '超早熟' | '早熟' | '通常' | '晩成' | '超晩成';
export type PotentialClass = 'standard' | 'elite';
export type DraftOrigin = '高卒' | '大卒' | '社会人';
export type ForeignOrigin =
  | 'アメリカ'
  | 'ドミニカ共和国'
  | 'ベネズエラ'
  | 'キューバ'
  | 'メキシコ'
  | '韓国'
  | '台湾'
  | 'その他';
export interface ForeignPlayerProfile {
  origin: ForeignOrigin;
  arrivalYear: number;
  contractYearsRemaining: number;
  npbSeasons: number;
  adaptationFactor: number;
}
export type TrainPolicyId =
  'balanced' | 'power' | 'contact' | 'speed' | 'defense' | 'velocity' | 'control' | 'stamina_t';
export type PlayerTeamKey = TeamKey | 'foreign' | '外' | 'fa' | 'FA' | 'draft';
export interface TeamPolicy {
  fa: number;
  for: number;
  pitF: number;
  pwrF: number;
  dev: number;
}
export interface ParkFactors {
  homeRun: number;
  hit: number;
}
export interface TeamInfo {
  n: string;
  /** Compact label for tables and scoreboards (De, SB, Orix). */
  ab: string;
  /** The name newspapers and broadcasts use in a sentence (DeNA, ソフトバンク, オリックス). */
  press: string;
  lg: League;
  c: string;
  bd: number;
  park: ParkFactors;
  pol: TeamPolicy;
}
export interface PositionAptitude {
  pos: FieldPosition;
  apt: number;
}
export interface PitchDefinition {
  type: string;
  shr: number;
  brk: number;
  ctl: number;
}
export interface PlayerParams {
  vel?: number;
  ctrl?: number;
  stam: number;
  nobi?: number;
  fld?: number;
  pitches?: PitchDefinition[];
  cf?: number;
  cb?: number;
  pw?: number;
  dc?: number;
  sp?: number;
  df?: number;
  arm?: number;
  bnt?: number;
  ld?: number;
}
export type PotentialParams = Partial<Record<keyof PlayerParams, number>>;
export interface SpecialAbility {
  id: string;
  n: string;
  c: string;
  p: number;
  tierMax: number;
  rarity: 'normal' | 'gold';
}
export interface GrowthChange {
  param: keyof PlayerParams;
  before: number;
  after: number;
  diff: number;
}
export interface GrowthLogEntry {
  year: number;
  ovrBefore?: number;
  ovrAfter?: number;
  delta?: number;
  changes?: GrowthChange[];
  type?: 'awakening';
  isBreakthrough?: boolean;
  events?: Array<{ param: keyof PlayerParams; boost: number }>;
  newSpecial?: string | null;
  /** The 練習方針 the yearly growth ran under; missing under 'balanced'. */
  policy?: TrainPolicyId;
}
/** A contract extension agreed during the season; it takes effect when the season's
 * service time is counted, before FA declarations (contracts.ts accrueServiceTime). */
export interface ContractExtension {
  /** Seasons of the new contract, starting with the next one. */
  years: number;
  /** Yearly salary (万円) for those seasons. */
  salary: number;
  /** The season in which it was agreed. */
  agreedYear: number;
}
/** 調子 in words: 絶好調 / 好調 / 普通 / 不調 / 絶不調 (engine/form.ts formLevel). */
export type FormLevel = 'hot' | 'good' | 'even' | 'bad' | 'cold';

/**
 * A player's form on the broadcast set by hand (each field optional; the rest stays the
 * player's own): the pitching arm's angle, the batter's leg kick, how the bat is held, a
 * one-handed finish, the throwing hand of a position player (whose data has none), and
 * what the batter does with the bat after a home run.
 */
export interface MotionOverride {
  arm?: 'over' | 'three' | 'side' | 'under';
  legKick?: 'high' | 'lift' | 'toe' | 'slide';
  bat?: 'flat' | 'angled' | 'tall';
  oneHand?: boolean;
  throws?: '右' | '左';
  homeRunBat?: 'drop' | 'toss' | 'flip';
}

export interface Player {
  id: string;
  name: string;
  age: number;
  tk: PlayerTeamKey;
  isP: boolean;
  role?: PitcherRole;
  pos?: FieldPosition;
  _assignedPos?: FieldPosition;
  /** Transient lineup marker. The designated hitter bats but never takes the field. */
  _isDH?: boolean;
  positions?: PositionAptitude[];
  mat: Maturity;
  hand: { th?: '右' | '左'; bat?: '右' | '左' | '両' };
  p: PlayerParams;
  pot: PotentialParams;
  potentialClass?: PotentialClass;
  /** Rare draft class with a broader ceiling than ordinary elite potential. */
  generationalTalent?: boolean;
  specials?: SpecialAbility[];
  specialLevels?: Record<string, number>;
  trainPolicy: TrainPolicyId;
  /** 0-100. A pitcher's from the outings, a position player's from the games played
   * (FIELDER_FATIGUE_BALANCE); both recover by the calendar day from fatigueUpdatedOn. */
  fatigue?: number;
  fatigueUpdatedOn?: string;
  /** 調子, -10 (絶不調) to 10 (絶好調), moved after each game played (engine/form.ts). */
  form?: number;
  /** The club turned down this player's posting request this winter: the player opens the
   * next season out of sorts (the winter's rest leaves 調子 low, then clears this). */
  postingRefused?: boolean;
  lastPitchedOn?: string;
  consecutivePitchingGames?: number;
  injuryDays?: number;
  injurySeverity?: 'light' | 'mid' | 'heavy';
  awakeCount?: number;
  seasonAwakenDone?: boolean;
  growthLog?: GrowthLogEntry[];
  ask?: number;
  note?: string;
  signedVia?: string;
  /** The club that drafted or first signed the player (生え抜き there). Missing on players
   * from saves before it was kept: see isHomegrown. */
  originTeam?: TeamKey;
  draftOrigin?: DraftOrigin;
  /** The first season he was on a club's roster (支配下登録): set for draftees and for
   * development-squad promotions; estimated from his age for players from before it was
   * kept (honors.ts registeredYearOf). */
  registeredYear?: number;
  /** ドラフトで指名されたルーキーがデビューする1シーズンだけ立つフラグ。翌年の成長フェーズで自動的に外れる。 */
  rookieSeason?: boolean;
  /** 一軍登録フラグ。undefined/true = 一軍、false = 二軍。既存セーブは全員一軍扱い。 */
  activeRoster?: boolean;
  /** The date the player was last taken off the 一軍 in season: he can be registered again
   * ACTIVE_ROSTER_BALANCE.reregistrationDays later (see registrationOpensOn). */
  demotedOn?: string;
  /** リハビリ登板: farm games still to play after a long injury healed in the farm; the CPU
   * calls the player up only once they are played. */
  rehabGames?: number;
  foreignProfile?: ForeignPlayerProfile;
  /** 守備位置コンバート練習の対象。オフシーズンごとに当該ポジションの適性が徐々に上がる。 */
  conversionTarget?: { pos: FieldPosition; startedAge: number };
  /** 年俸（万円）。旧セーブでは読み込み時に推定値が入る。 */
  salary?: number;
  /** Seasons left on the current contract, the coming one included; 0 means expired. */
  contractYears?: number;
  /** Over the winter, while his contract has run out: the salary his 契約更改 is expected
   * to bring (set when the winter opens, gone once he renews). Clubs plan on it. */
  renewalEstimate?: number;
  /** Seasons of top-team service, the basis of FA rights. */
  serviceYears?: number;
  /** serviceYears when FA rights were last exercised; they return after four more. */
  faExercisedAt?: number;
  /** An extension agreed in his final contract year, pending until the winter. */
  extension?: ContractExtension;
  /** The season in which he turned an extension down; no further offers that season. */
  extensionRefusedYear?: number;
  /** Market-only: the club a declared free agent left and his compensation rank. */
  faFrom?: TeamKey;
  faRank?: FreeAgentRank;
  /** Market-only: contract length the player asks for, with `ask` as the yearly salary. */
  askYears?: number;
  /** Playing in MLB since this offseason; `homeTeam` is the NPB club he left (and the one
   * he is drawn back to on his return). */
  abroadSince?: number;
  homeTeam?: TeamKey;
  /** Seasons played in MLB before returning to NPB. A returnee does not leave again. */
  mlbSeasons?: number;
  /** 7d: each season played in MLB (leagueHistory.ts generateMlbSeason), kept through a
   * return home so the player's 日米通算 can be told. */
  mlbStats?: MlbSeasonRecord[];
  /** 7d: the year a player who went to MLB ended a career there instead of coming home. */
  mlbRetiredYear?: number;
  /** 7d: what MLB left a returning player with (freeAgency.ts applyMlbExperience). */
  mlbReturn?: {
    year: number;
    changes: Array<{ param: keyof PlayerParams; diff: number }>;
    newSpecial?: string;
  };
  /** Fan following, 0-100 (engine/popularity.ts). Missing until the first season is
   * scored; popularityOf() then falls back to a value from ability. */
  popularity?: number;
  /** Popularity gained from single games this season, against the in-season cap. */
  popularityGain?: { year: number; value: number };
  /** Draft round when he signed (1 = 1位指名). Missing for players from before it was kept. */
  draftRound?: number;
  /** How he takes the spotlight: raised by it, unmoved, or tightened by it. */
  temperament?: Temperament;
  /** Consecutive games started at catcher; resets to 0 on any game he does not start behind the plate. */
  catcherStreak?: number;
  /** Uniform jersey number (0-99). Backfilled deterministically when missing. */
  jerseyNumber?: number;
  /** The player's form on the broadcast, as the user set it (選手詳細のフォーム): what is
   * missing is the player's own, drawn from the id and the ratings. */
  motion?: MotionOverride;
  /** Offseason veteran-apprentice joint training history (#2). */
  mentorHistory?: MentorHistoryEntry[];
  /** Offseason new-pitch / batting-form remodel history (#3). */
  skillLabHistory?: SkillLabHistoryEntry[];
  /** Career first milestones recorded in live box scores (#6). */
  firstCareerMarks?: FirstCareerMark[];
  [key: string]: unknown;
}
export type FirstCareerMarkKind = 'firstHit' | 'firstHr' | 'firstWin' | 'firstSave';
/** Whose first it is: a career's (プロ初), a foreign player's in NPB (来日初) or a player
 * back from MLB whose NPB seasons before he left are not in the books (日本復帰後初). */
export type FirstCareerMarkScope = 'pro' | 'npb' | 'return';
export interface FirstCareerMark {
  kind: FirstCareerMarkKind;
  /** Missing on marks from older saves: a career's first. */
  scope?: FirstCareerMarkScope;
  year: number;
  date: string;
  opponentKey: TeamKey;
  venueKey: TeamKey;
  counterpartName?: string;
  detail: string;
}
export interface MentorHistoryEntry {
  year: number;
  mentorId: string;
  mentorName: string;
  boostedParams: string[];
  inheritedSpecial?: string | null;
  summary: string;
}
export type SkillLabKind =
  'newPitch' | 'sharpenPitch' | 'powerRemodel' | 'contactRemodel' | 'eyeRemodel';
export interface SkillLabHistoryEntry {
  year: number;
  kind: SkillLabKind;
  label: string;
  summary: string;
}
export type CoachRole = 'batting' | 'pitching' | 'farm';
export interface CoachAppointment {
  role: CoachRole;
  playerId: string;
  name: string;
  appointedYear: number;
  formerJerseyNumber?: number;
  specialtyLabel: string;
  focusParams: Array<keyof PlayerParams>;
  boostLevel: 1 | 2 | 3;
  description: string;
}
export type ClubCoachingStaff = Partial<Record<CoachRole, CoachAppointment>>;
export interface RetiredJerseyRecord {
  teamKey: TeamKey;
  number: number;
  playerId: string;
  playerName: string;
  isPitcher: boolean;
  honoredYear: number;
  careerLine: string;
  reason: string;
}
/** 人的補償 ranks: A and B bring the former club a player (or cash); C brings nothing. */
export type FreeAgentRank = 'A' | 'B' | 'C';
/** User-selectable roster & lineup policy for AI lineup generation, 一軍 registration, and auto-advance. */
export type RosterPolicy = 'balanced' | 'youth' | 'defense' | 'power' | 'speed';
/** A club's money, in 万円: the payroll budget for the coming season, the revenue it
 * followed from, star/team popularity merchandise income, and carried-over surplus reserve. */
export interface TeamFinance {
  budget: number;
  revenue: number;
  /** Carryover reserve from prior seasons' unused budget (万円), available as extra spending room. */
  reserve?: number;
  /** Merchandise & sponsorship revenue from team and star-player popularity (万円, included in revenue). */
  merchandiseRevenue?: number;
  /** 金銭補償 received this winter for free agents who left (万円, already in `reserve`). */
  compensation?: number;
  /** 課徴金: taken from this budget because last season's payroll ran past the budget and
   * reserve (万円, FINANCE_BALANCE.overspendLevyRate of the excess). */
  overspendLevy?: number;
  /** One-off costs taken out of this season's operating budget since the budget was last
   * set (万円): facility upkeep and upgrades, 金銭補償 paid. The next budget is set from the
   * budget before them, so a cost paid once is not carried into the years after. */
  spentFromBudget?: number;
  /** 8b 前借り: borrowed this winter from the budget set next winter (万円; the user's club
   * only). It counts as budget until then, and the next budget repays it with interest
   * (FINANCE_BALANCE.budgetAdvanceInterest). */
  budgetAdvance?: number;
  /** 8b: the 前借り repaid out of this budget, interest included (万円). */
  advanceRepaid?: number;
}
export interface Team extends TeamInfo {
  key: TeamKey;
  pitchers: Player[];
  fielders: Player[];
  rotSize: number;
  finance?: TeamFinance;
  /** Optional manager roster policy (used on the user's club; CPU clubs use their club philosophy). */
  rosterPolicy?: RosterPolicy;
}
export type Teams = Record<TeamKey, Team>;
export type Side = 'home' | 'away';
// SH (犠打) and SF (犠飛) are official scoring outcomes: they count as plate
// appearances but not at-bats, so they must be distinguishable from GO/FO.
// 'E' is reaching base on an error: an at-bat and a time on base, but not a hit, and no
// out is recorded. SH/SF are plate appearances but not at-bats.
export type PlateAppearanceResult =
  'K' | 'BB' | 'HBP' | 'HR' | '3B' | '2B' | '1B' | 'GO' | 'FO' | 'DP' | 'SH' | 'SF' | 'E';
export type RunningResult = 'SB' | 'CS';
export type AtBatResult = PlateAppearanceResult | RunningResult;
export type BaseRunner = Player | boolean;
export type BaseState = [BaseRunner, BaseRunner, BaseRunner];
export interface AtBatSituation {
  pStam?: number;
  isPinch: boolean;
  isLead: boolean;
  outs: number;
  bases: BaseState;
  /** The defence on the field, so a batted ball can be resolved against a real fielder. */
  fieldingLineup?: Player[];
  /** A moment that matters: late and close, or any postseason plate appearance. */
  highLeverage?: boolean;
  /** The season the game belongs to: the spotlight reads the name each player brought into
   * it. Left out (a test at-bat), it reads the popularity as it stands. */
  year?: number;
}
export interface AtBatOutcome {
  result: PlateAppearanceResult;
  pc: number;
  dir: string | null;
  battedBall?: BattedBallType;
  fieldingSlot?: string;
  /** Where the ball went relative to the batter: pulled, up the middle or the other way. */
  spray?: 'pull' | 'center' | 'oppo';
  errorFielderId?: string | null;
  /** A ground out on which the lead runner was forced out and the batter reached first. */
  forceOutAt?: 'second' | 'third';
}
export interface Score {
  home: number;
  away: number;
}
/**
 * A run that crossed the plate on this play. The pitcher charged is the one who put the
 * runner on base, not necessarily the one pitching now, and `earned` follows the official
 * rule that a run is unearned when it would not have scored without an error.
 */
export interface ScoredRun {
  runnerId: string;
  chargedPitcherId: string;
  earned: boolean;
}
export interface AtBatLogEntry {
  inning: number;
  isBot: boolean;
  batter: string;
  batterId: string;
  bSide: TeamKey;
  pitcher: string;
  pitcherId: string;
  pSide: TeamKey;
  result: AtBatResult;
  dir?: string | null;
  pc?: number;
  rbi: number;
  desc: string;
  snap: Score;
  scoredIds?: string[];
  /** Per-run scoring detail. When present it supersedes `scoredIds` for run accounting. */
  runsScored?: ScoredRun[];
  /** Fielder charged with an error on this play, if any. */
  errorFielderId?: string;
  /** Defensive position that handled the ball, for box-score attribution. */
  fielderPosition?: FieldPosition;
  /** Batted-ball classification for balls put in play. */
  battedBall?: BattedBallType;
  /** Occupied bases before the play, so rule checks read real state instead of replaying it. */
  basesBefore?: [boolean, boolean, boolean];
  /** Outs before the play. */
  outsBefore?: number;
  /** Who fielded the ball ('投手' for the pitcher), for replaying the play. */
  fieldingSlot?: string;
  /** Pulled, up the middle or the other way, for replaying the play. */
  spray?: 'pull' | 'center' | 'oppo';
  /** Occupied bases after the play. */
  basesAfter?: [boolean, boolean, boolean];
  /** A ground out on which the lead runner was forced out here and the batter reached
   * first (a fielder's choice, or a failed sacrifice). */
  forceOutAt?: 'second' | 'third';
  /** Pitcher throwing hand ('右' | '左') for platoon split accounting. */
  pHand?: '右' | '左';
  /** Batter handedness ('右' | '左' | '両') for pitcher platoon split accounting. */
  bHand?: '右' | '左' | '両';
  /** A walk the fielding side's manager called for (申告敬遠: no pitches). */
  intentional?: true;
}
/**
 * The user's call at a 勝負所 in a game the user manages (采配モード). 'auto' leaves it to
 * the AI, as every other moment is. At bat: let the batter hit (no pinch hitter, steal or
 * bunt), send up a pinch hitter, steal, or bunt. In the field: keep the pitcher (null) or
 * bring in a reliever, and walk the batter or not.
 */
export type ManagerChoice =
  | { kind: 'auto' }
  | { kind: 'swingAway' }
  | { kind: 'pinchHit'; playerId: string }
  | { kind: 'steal' }
  | { kind: 'bunt' }
  | { kind: 'pitch'; pitcherId: string | null; walk: boolean };
/** A 勝負所 the user's club reached in a managed game, with what could be done there. */
export interface ManagerMoment {
  /** Its place among the game's moments, from 0: the n-th call answers it. */
  index: number;
  side: 'batting' | 'fielding';
  /** 1-based inning and half, and the plays already made in that half: the moment comes
   * just before the next one. */
  inning: number;
  isBot: boolean;
  playIndex: number;
  outs: number;
  bases: [boolean, boolean, boolean];
  /** The user's club's lead (negative: behind). */
  lead: number;
  batterId: string;
  batterName: string;
  pitcherId: string;
  pitcherName: string;
  /** Pitches the pitcher on the mound has thrown in this game. */
  pitcherPitches: number;
  /** At bat: who could pinch-hit, best against this pitcher first; whether a steal (of
   * second, or of third) and a bunt are on. */
  pinchHitterIds?: string[];
  canSteal?: boolean;
  canBunt?: boolean;
  /** The pinch hitter the AI would send up now, if any. */
  aiPinchHitterId?: string;
  /** In the field: the relievers who could come in, and the AI's call (null: stay). */
  relieverIds?: string[];
  aiPitcherId?: string | null;
  /** The form, when not 普通, of the batter, the pitcher and everyone who could come in. */
  forms?: Record<string, FormLevel>;
  /** In the field: the fatigue (0-100) of the pitcher on the mound and of each reliever. */
  fatigue?: Record<string, number>;
  /** What was done (the user's call, or 'auto'). */
  choice: ManagerChoice;
}
export type ManagementDecisionType =
  'bunt' | 'steal' | 'pitchingChange' | 'pinchHitter' | 'pinchRunner' | 'defensiveSub';
/** How a substitute came into the game. */
export type SubstitutionKind = 'pinchHitter' | 'pinchRunner' | 'defensive';
/** A player sent into a game for another, who leaves it for good. */
export interface GameSubstitution {
  side: Side;
  /** 1-based inning, and the half it was made in. */
  inning: number;
  isBot: boolean;
  kind: SubstitutionKind;
  /** Batting-order slot, 0-8. */
  slot: number;
  inId: string;
  inName: string;
  outId: string;
  outName: string;
  /** Where the substitute played in the field ('DH' for the designated hitter); null for a
   * pinch hitter or runner replaced before taking the field. Settled when that side next
   * takes the field. */
  position: FieldPosition | 'DH' | null;
  /** The position of the player replaced, which a pinch hitter or runner takes over. */
  vacated: FieldPosition | 'DH';
}
/**
 * One auditable AI decision. Tactic opportunities are recorded even when the manager
 * holds, so an audit can distinguish "no suitable situations" from "never tries".
 */
export interface ManagementDecision {
  teamKey: TeamKey;
  inning: number;
  /** Plays already logged in this half-inning when the decision was made. */
  playIndex?: number;
  type: ManagementDecisionType;
  playerId: string;
  playerName: string;
  attempted: boolean;
  success?: boolean;
  probability?: number;
  scoreDifference: number;
  outs: number;
  bases: [boolean, boolean, boolean];
  reason: string;
  runsAtDecision: number;
  /** Runs scored later in the same half-inning; observational, not a causal estimate. */
  runsAfterDecision?: number;
}
export type BattedBallType = 'ground' | 'line' | 'fly' | 'popup';
/** State captured when a pitcher takes the mound and when he leaves it. */
export interface PitcherAppearance {
  pitcherId: string;
  side: Side;
  isStarter: boolean;
  enteredInning: number;
  /** Outs already recorded in that half-inning when he entered. */
  enteredOuts: number;
  /** Runners on base when he entered, for the tying-run save rule. */
  enteredRunners: number;
  scoreOnEntry: Score;
  scoreOnExit: Score;
  /** Scoring events already in `scoringSequence` when he entered, to find the pitcher of
   * record at any run. Absent on records built before this field existed. */
  entrySeq?: number;
  outsRecorded: number;
  runsCharged: number;
}

/** A run crossing the plate, with the score it produced. */
export interface ScoringEvent {
  scoringSide: Side;
  chargedPitcherId: string;
  homeScore: number;
  awayScore: number;
}

export interface InjuryEvent {
  teamKey: TeamKey;
  playerId: string;
  name: string;
  isP: boolean;
  severity: NonNullable<Player['injurySeverity']>;
  days: number;
  permanentChanges: GrowthChange[];
}
export interface InSeasonAwakeningEvent {
  teamKey: TeamKey;
  playerId: string;
  name: string;
  isP: boolean;
  isBreakthrough: boolean;
  newSpecial: string | null;
  changes: Array<{ param: keyof PlayerParams; boost: number }>;
}
export interface PostGameEvents {
  awakenings: InSeasonAwakeningEvent[];
  injuries: InjuryEvent[];
  recoveries?: Array<{ teamKey: TeamKey; playerId: string; name: string }>;
}
export interface DatedPostGameEvents {
  date: string;
  events: PostGameEvents;
}
export interface GameState {
  /** A postseason game makes every plate appearance a big moment. */
  stage?: 'regular' | 'postseason';
  /** The season of a game played on a date (see AtBatSituation.year). */
  year?: number;
  teams: Record<Side, Team>;
  lineups: Record<Side, Player[]>;
  park: ParkFactors;
  matchupCounts: Record<string, number>;
  score: Score;
  innings: Score[];
  atBatLog: AtBatLogEntry[];
  changes: Array<{ inning: number; isBot: boolean; pitcher: string; side: Side }>;
  curP: Record<Side, Player>;
  pc: Record<Side, number>;
  batIdx: Record<Side, number>;
  usedR: Record<Side, Set<string>>;
  starterH: Player;
  starterA: Player;
  winnerPitcherId?: string | null;
  loserPitcherId?: string | null;
  savePitcherId?: string | null;
  holdPitcherIds?: string[];
  blownSavePitcherIds?: string[];
  /** One record per pitcher outing, in the order they took the mound. */
  appearances?: PitcherAppearance[];
  /** Runs in the order they scored, used to find the go-ahead run. */
  scoringSequence?: ScoringEvent[];
  /** CPU decisions captured for season-level strategy and frequency audits. */
  managementLog?: ManagementDecision[];
  /** The nine each side started with; `lineups` is who is in the game now. */
  startingLineups?: Record<Side, Player[]>;
  /** In-game substitutions, in the order they were made. */
  substitutions?: GameSubstitution[];
  /** The form each player who took part carried into the game, for those not 普通. */
  formBefore?: Record<string, FormLevel>;
  /** The 勝負所 of the user's club in a managed game (采配モード), in order. */
  managerMoments?: ManagerMoment[];
  postGameEvents: PostGameEvents;
}
export interface HalfInningResult {
  runs: number;
  atBats: AtBatLogEntry[];
}
export interface ScheduleGame {
  id: string;
  date: string;
  originalDate?: string;
  postponedFrom?: string | null;
  doubleHeaderGame?: 1 | 2 | null;
  homeKey: TeamKey;
  awayKey: TeamKey;
  played: boolean;
  hs: number | null;
  as: number | null;
  seriesType: 'league' | 'interleague';
  isInterleague: boolean;
}
export interface StandingRecord {
  w: number;
  l: number;
  d: number;
  rs: number;
  ra: number;
  g: number;
  pct?: number;
  gb?: string;
  rank?: number;
}
export interface TeamForm {
  streak: string;
  last10: { w: number; l: number; d: number };
  home: { w: number; l: number; d: number };
  away: { w: number; l: number; d: number };
}
export interface BatterStats {
  type: 'bat';
  name: string;
  g: number;
  pa: number;
  ab: number;
  h: number;
  s: number;
  d: number;
  t: number;
  hr: number;
  bb: number;
  k: number;
  rbi: number;
  sb: number;
  cs: number;
  bnt: number;
  sf: number;
  /** 得点。走者として生還した回数。 */
  r: number;
  /** 死球。出塁率の公式計算に必要。 */
  hbp: number;
  /** 併殺打。 */
  gdp: number;
  /** 失策。守備者としての記録。 */
  e: number;
  /** 簡易スプリット（対右投手・対左投手・得点圏）。旧セーブでは未設定または0。 */
  vsRAb?: number;
  vsRH?: number;
  vsRHr?: number;
  vsLAb?: number;
  vsLH?: number;
  vsLHr?: number;
  rispAb?: number;
  rispH?: number;
  rispHr?: number;
  rispRbi?: number;
  /** 守備位置ごとの出場試合（先発でも途中からでも、その位置で守った試合）。DH・代打・代走だけの
   * 試合は数えない。stats.ts の FIELDING_GAMES_KEY を参照。旧セーブでは未設定。 */
  gC?: number;
  g1B?: number;
  g2B?: number;
  g3B?: number;
  gSS?: number;
  gLF?: number;
  gCF?: number;
  gRF?: number;
  /** 指名打者として出場した試合。 */
  gDH?: number;
}
export interface PitcherStats {
  type: 'pit';
  name: string;
  g: number;
  gs: number;
  w: number;
  l: number;
  sv: number;
  hld: number;
  bs: number;
  ip3: number;
  h: number;
  bb: number;
  k: number;
  er: number;
  pc: number;
  /** 失点。自責点(er)と区別して集計する。 */
  r: number;
  /** 与死球。 */
  hbp: number;
  /** 被本塁打。 */
  hr: number;
  /** 対戦打者数。 */
  bf: number;
  /** 失策 (his own misplays on the mound). Missing on saves from before it was counted, so
   * read it as `e ?? 0`. */
  e?: number;
  /** 救援勝利数（ホールドポイント HP = hld + rw 算出用）。 */
  rw?: number;
  /** 簡易スプリット（対右打者・対左打者・得点圏被打数/被安打/被本塁打）。 */
  vsRAb?: number;
  vsRH?: number;
  vsRHr?: number;
  vsLAb?: number;
  vsLH?: number;
  vsLHr?: number;
  rispAb?: number;
  rispH?: number;
  rispHr?: number;
}
export type PlayerStats = BatterStats | PitcherStats;

/** 7d: one season of a player's in MLB: in the majors (some or all of it, with its line) or
 * wholly in the minor leagues (no line). */
export interface MlbSeasonRecord {
  year: number;
  age: number;
  level: 'majors' | 'minors';
  /** A regular (lineup, rotation or closer) for the season, not a part-time player. */
  regular: boolean;
  stats?: PlayerStats;
}
export type AccumulatedStats = Record<string, PlayerStats>;
export interface PlayerSeasonRecord {
  playerId: string;
  playerName: string;
  year: number;
  age: number;
  teamKey: TeamKey;
  teamName: string;
  teamAbbreviation: string;
  isPitcher: boolean;
  role?: PitcherRole;
  position?: FieldPosition;
  ovr: number;
  params: PlayerParams;
  stats: PlayerStats;
}
export type YearlyPlayerRecords = Record<string, PlayerSeasonRecord[]>;
export interface AwakeningEvent {
  param: keyof PlayerParams;
  boost: number;
  isBreakthrough: boolean;
}
export interface AwakeningResult {
  player: Player;
  events: AwakeningEvent[];
  isBreakthrough: boolean;
  newSpecial: SpecialAbility | null;
}

export type FacilityDepartment = 'scouting' | 'farm' | 'medical';
export interface ClubFacilities {
  /** スカウト網レベル (1..5) */
  scouting: number;
  /** 二軍育成施設レベル (1..5) */
  farm: number;
  /** メディカル・コンディショニング部門レベル (1..5) */
  medical: number;
}
export type ClubFacilitiesMap = Record<TeamKey, ClubFacilities>;

export type MonthlyMvpPeriod = '3・4月' | '5月' | '6月' | '7月' | '8月' | '9・10月';
export interface MonthlyMvpRecord {
  year: number;
  period: MonthlyMvpPeriod;
  league: 'central' | 'pacific';
  kind: 'bat' | 'pit';
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  summary: string;
}
