// 難易度: how hard the owner, the market and the rival clubs make the manager's job. Chosen
// with the club at a new game and changeable in the settings; a save from before it plays
// at ふつう, the game as it was.

export type Difficulty = 'easy' | 'normal' | 'hard';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

export const DEFAULT_DIFFICULTY: Difficulty = 'normal';

export type FaCompetition = 'none' | 'normal' | 'fierce';

export interface DifficultyRules {
  label: string;
  /** One line for the picker. */
  summary: string;
  /** What the level changes, one item a line. */
  points: readonly string[];
  /**
   * The owner dismisses the manager when a season ends with trust at or below this; null:
   * the owner never does, however bad it gets.
   */
  dismissalTrust: number | null;
  /** Scales the trust a good season earns and a bad one costs. */
  trustGainScale: number;
  trustLossScale: number;
  /** Added to the owner's budget decision every season (0.01 = +1%). */
  budgetBias: number;
  /** Places the owner's season goal moves: -1 asks one place higher, +1 one place lower. */
  goalShift: -1 | 0 | 1;
  /** Whether CPU clubs bid against the user for free agents and foreign players. */
  faCompetition: FaCompetition;
  /** Added to the user's scouting power: how far off draft and foreign reports read. */
  scoutingShift: number;
  /** Whether the CPU clubs train over the winter (coaches, 師弟自主トレ, skill lab). */
  cpuWinterTraining: boolean;
}

export const DIFFICULTY_RULES: Readonly<Record<Difficulty, DifficultyRules>> = {
  easy: {
    label: 'やさしい',
    summary: '解任なし。他球団の補強と育成がおだやかで、じっくり球団を作れます。',
    points: [
      'オーナーは解任しない。信頼度は上がりやすく下がりにくい',
      'シーズン目標は1つ低め、予算の査定は毎年+1%',
      'FAと外国人の交渉で他球団が競り合わない',
      'スカウトの見立てが正確（調査力+12）',
      'CPU球団は冬のコーチ指導・自主トレ・改造を行わない',
    ],
    dismissalTrust: null,
    trustGainScale: 1.25,
    trustLossScale: 0.6,
    budgetBias: 0.01,
    goalShift: 1,
    faCompetition: 'none',
    scoutingShift: 12,
    cpuWinterTraining: false,
  },
  normal: {
    label: 'ふつう',
    summary: '標準のバランス。信頼度が0まで落ちるとシーズン後に解任されます。',
    points: [
      'シーズン終了時に信頼度0なら解任',
      'FAと外国人の交渉で他球団が競り合う',
      '全球団が冬にコーチ指導・自主トレ・改造を行う',
    ],
    dismissalTrust: 0,
    trustGainScale: 1,
    trustLossScale: 1,
    budgetBias: 0,
    goalShift: 0,
    faCompetition: 'normal',
    scoutingShift: 0,
    cpuWinterTraining: true,
  },
  hard: {
    label: 'きびしい',
    summary: 'オーナーは結果に厳しく、他球団は補強に貪欲。腕に自信のある監督向けです。',
    points: [
      'シーズン終了時に信頼度15以下で解任。信頼度は上がりにくく下がりやすい',
      'シーズン目標は1つ高め、予算の査定は毎年-1%',
      'FAと外国人の交渉で他球団がより多く、より激しく競り合う',
      'スカウトの見立ての誤差が大きい（調査力-10）',
      '全球団が冬にコーチ指導・自主トレ・改造を行う',
    ],
    dismissalTrust: 15,
    trustGainScale: 0.8,
    trustLossScale: 1.3,
    budgetBias: -0.01,
    goalShift: -1,
    faCompetition: 'fierce',
    scoutingShift: -10,
    cpuWinterTraining: true,
  },
};

export function isDifficulty(value: unknown): value is Difficulty {
  return DIFFICULTIES.includes(value as Difficulty);
}

export function difficultyRules(difficulty: Difficulty | undefined): DifficultyRules {
  return DIFFICULTY_RULES[difficulty ?? DEFAULT_DIFFICULTY];
}

/** The user's scouting power at the difficulty: the club's own, read better or worse. */
export function userScoutingPower(power: number, difficulty: Difficulty | undefined): number {
  return Math.max(45, Math.min(98, power + difficultyRules(difficulty).scoutingShift));
}
