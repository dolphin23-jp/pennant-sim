import { averageText, earnedRunAverage, holdPoints } from '../../engine/statsFormat';
import type { FirstCareerMark, FirstCareerMarkKind, PlayerStats } from '../../engine/types';
import { parseSeen, rememberSeen } from './firstView';

/*
 * The pure decisions behind the career moments (career-moments.css): what is written on a
 * keepsake ball, the totals a retirement ceremony counts up, the number a new manager holds
 * up, which worlds have had their inauguration, and where the offering club's crest sits on
 * an envelope's seal. Kept apart from the components so the tests can reach it without a
 * browser.
 */

/* --- J1 Keepsake balls ------------------------------------------------------- */

const MARK_SUFFIX: Record<FirstCareerMarkKind, string> = {
  firstHit: '初安打',
  firstHr: '初本塁打',
  firstWin: '初勝利',
  firstSave: '初セーブ',
};

const MARK_SCOPE_PREFIX: Record<NonNullable<FirstCareerMark['scope']>, string> = {
  pro: 'プロ',
  npb: '来日',
  return: '日本復帰後',
};

/** The order a shelf keeps marks made on the same day in: as a game goes, hit before homer. */
const MARK_ORDER: readonly FirstCareerMarkKind[] = ['firstHit', 'firstHr', 'firstWin', 'firstSave'];

const isMarkKind = (value: string | undefined): value is FirstCareerMarkKind =>
  value !== undefined && Object.prototype.hasOwnProperty.call(MARK_SUFFIX, value);

/** What is written on the ball's clean panel, and on its tag. */
export interface KeepsakeWriting {
  kind: FirstCareerMarkKind;
  /** The mark's whole name: プロ初安打, 来日初本塁打, 日本復帰後初勝利. */
  label: string;
  /** Written small, above: プロ, 来日, 日本復帰後. */
  prefix: string;
  /** Written large: 初安打, 初本塁打, 初勝利, 初セーブ. */
  suffix: string;
  /** The day, as a ball is dated by hand: "2026.4.3"; '' when it cannot be read. */
  date: string;
}

/** "2026-04-03" as written on a ball: "2026.4.3". Anything else is written as it is. */
export function keepsakeDate(date: string | undefined): string {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec((date ?? '').trim());
  if (!match) return (date ?? '').trim();
  return `${match[1]}.${Number(match[2])}.${Number(match[3])}`;
}

/** A mark's name split for the ball: the scope small, the first itself large. */
export function splitMarkLabel(
  label: string,
  kind: FirstCareerMarkKind,
): { prefix: string; suffix: string } {
  const suffix = MARK_SUFFIX[kind];
  return label.endsWith(suffix)
    ? { prefix: label.slice(0, -suffix.length), suffix }
    : { prefix: MARK_SCOPE_PREFIX.pro, suffix };
}

/** The writing for one of a player's first marks. */
export function keepsakeFromMark(
  mark: Pick<FirstCareerMark, 'kind' | 'scope' | 'date'>,
): KeepsakeWriting {
  const prefix = MARK_SCOPE_PREFIX[mark.scope ?? 'pro'];
  const suffix = MARK_SUFFIX[mark.kind];
  return {
    kind: mark.kind,
    label: `${prefix}${suffix}`,
    prefix,
    suffix,
    date: keepsakeDate(mark.date),
  };
}

/**
 * The keepsake for a first-mark notice (id `firstmark:<playerId>:<kind>`, runtime.ts). The
 * mark's name is read from the notice's title (「祝・〇〇がプロ初安打！」), which carries the
 * scope the id leaves out; a title that does not name it gives a career first. Null for any
 * other notice or an id it cannot read.
 */
export function keepsakeFromNotice(notice: {
  id: string;
  title?: string;
  date?: string;
}): KeepsakeWriting | null {
  const parts = notice.id.split(':');
  const kind = parts.at(-1);
  if (parts[0] !== 'firstmark' || parts.length < 3 || !parts[1] || !isMarkKind(kind)) return null;
  const suffix = MARK_SUFFIX[kind];
  const named = /が([^が！!]*?初(?:安打|本塁打|勝利|セーブ))[！!]?\s*$/.exec(
    notice.title ?? '',
  )?.[1];
  const label = named && named.endsWith(suffix) ? named : `${MARK_SCOPE_PREFIX.pro}${suffix}`;
  return { kind, label, ...splitMarkLabel(label, kind), date: keepsakeDate(notice.date) };
}

/** A shelf's balls in the order they were earned: by day, then hit, homer, win, save. */
export function shelfOrder<T extends Pick<FirstCareerMark, 'kind' | 'date'>>(
  marks: readonly T[],
): T[] {
  return [...marks].sort(
    (first, second) =>
      first.date.localeCompare(second.date) ||
      MARK_ORDER.indexOf(first.kind) - MARK_ORDER.indexOf(second.kind),
  );
}

/**
 * The first-view key (useFirstView) of one player's shelf in one world: it names how many
 * balls stand on it, so a ball newly earned brings the shelf's entrance back once.
 */
export const keepsakeShelfKey = (worldId: string, playerId: string, count: number) =>
  `${worldId}:keepsakes:${playerId}:${count}`;

/* --- J3 Retirement ceremony -------------------------------------------------- */

/** One career total the ceremony counts up. */
export interface CeremonyFigure {
  key: string;
  /** What it counts: 試合, 安打, 勝利... */
  label: string;
  value: number;
}

export interface RetirementTotals {
  figures: CeremonyFigure[];
  /** The rate stated once the figures are up: 通算打率 .287, 通算防御率 2.95. */
  rate: { label: string; text: string };
  /** The whole line in words, for screen readers (the figures count up on screen). */
  spoken: string;
}

/**
 * What the ceremony counts up from a career line: games, hits, home runs and RBI for a
 * batter; appearances, wins, saves (or hold points, for a set-up man with more of those) and
 * strikeouts for a pitcher. Null without a career line.
 */
export function retirementTotals(stats: PlayerStats | undefined): RetirementTotals | null {
  if (!stats) return null;
  if (stats.type === 'bat') {
    const figures: CeremonyFigure[] = [
      { key: 'g', label: '試合', value: stats.g },
      { key: 'h', label: '安打', value: stats.h },
      { key: 'hr', label: '本塁打', value: stats.hr },
      { key: 'rbi', label: '打点', value: stats.rbi },
    ];
    const average = averageText(stats.h, stats.ab);
    return {
      figures,
      rate: { label: '通算打率', text: average },
      spoken: `通算${stats.g}試合、${stats.h}安打、${stats.hr}本塁打、${stats.rbi}打点、打率${average}`,
    };
  }
  const hp = holdPoints(stats);
  const relief: CeremonyFigure =
    hp > stats.sv
      ? { key: 'hp', label: 'ホールドポイント', value: hp }
      : { key: 'sv', label: 'セーブ', value: stats.sv };
  const figures: CeremonyFigure[] = [
    { key: 'g', label: '登板', value: stats.g },
    { key: 'w', label: '勝利', value: stats.w },
    relief,
    { key: 'k', label: '奪三振', value: stats.k },
  ];
  const era = earnedRunAverage(stats);
  const eraText = era === null ? '-.--' : era.toFixed(2);
  return {
    figures,
    rate: { label: '通算防御率', text: eraText },
    spoken: `通算${stats.g}登板、${stats.w}勝${stats.l}敗、${relief.value}${relief.label === 'セーブ' ? 'セーブ' : 'ホールドポイント'}、${stats.k}奪三振、防御率${eraText}`,
  };
}

/** How the player's number is honoured: already made a retired number, or qualified for it. */
export interface JerseyHonour {
  kind: 'retired' | 'eligible';
  number: number;
  /** Why (evaluateRetiredNumberEligibility, or the record's own reason). */
  reason: string;
}

/** The line under the totals for a number that is (or may be) retired. */
export function jerseyHonourLine(honour: JerseyHonour): string {
  const why = honour.reason ? `（${honour.reason}）` : '';
  return honour.kind === 'retired'
    ? `背番号${honour.number}は永久欠番に${why}`
    : `背番号${honour.number}は永久欠番の資格を満たしています${why}`;
}

/* --- K1 Inauguration press conference --------------------------------------- */

/**
 * The number the new manager holds up at the press conference. 77 is the number that has
 * long gone with the manager's post across Japanese baseball as a whole (not one club's
 * custom), above the numbers aces and stars wear, so it reads as 監督 at a glance.
 */
export const MANAGER_NUMBER = 77;

/** Where the worlds whose new manager has been introduced are remembered (preferenceStore). */
export const INAUGURATION_KEY = 'pennant-sim:inaugurations';
/** Worlds remembered; the oldest falls off (a world that old is long past its first day). */
export const INAUGURATION_WORLDS_KEPT = 40;

/** The stored list read back: only its strings. */
export const inauguratedWorlds = (stored: unknown): string[] => parseSeen(stored);

/** The list with `worldId` added once, newest last, the oldest dropped past the limit. */
export const rememberInauguration = (list: readonly string[], worldId: string): string[] =>
  rememberSeen(list, worldId, INAUGURATION_WORLDS_KEPT);

/** What the new manager says at the microphone, from the owner's goal for the season. */
export function inaugurationQuote(goal: string | null | undefined): string {
  switch (goal) {
    case 'リーグ優勝':
      return '目標はリーグ優勝、ただひとつです。この戦力で頂点を取りにいきます。';
    case 'CS進出':
      return 'まずはCS進出。秋に強いチームをつくり、その先の頂点を目指します。';
    case 'Aクラス入り':
      return 'Aクラス入りを目標に、一戦一戦を大切に戦います。';
    case '4位以上':
      return 'ひとつでも上の順位へ。若い力を伸ばしながら、粘り強く戦います。';
    case '最下位脱出':
      return 'ここから這い上がります。最下位脱出から、新しい歴史を始めましょう。';
    default:
      return 'ファンの皆さんと一緒に、新しい歴史をつくります。';
  }
}

/* --- K2 Sealed offers -------------------------------------------------------- */

/**
 * The wax seal on offer-envelope.webp (640x446): its centre and diameter as shares of the
 * picture's width and height. The crest is laid over it, and the seal's two halves are cut
 * from the same picture so they sit exactly on it until they break apart.
 */
export const ENVELOPE_SEAL = {
  x: 50.07,
  y: 66.61,
  /** Diameter, % of the picture's width. */
  size: 19.2,
  /** The picture's width over its height. */
  aspect: 640 / 446,
} as const;

/**
 * Where the seal's box sits (% of the envelope) and the background-position that shows the
 * seal inside it when the box carries the whole picture scaled up (background-size).
 */
export function envelopeSealBox(seal = ENVELOPE_SEAL) {
  const width = seal.size;
  const height = seal.size * seal.aspect;
  const left = seal.x - width / 2;
  const top = seal.y - height / 2;
  const round = (value: number) => Number(value.toFixed(2));
  return {
    left: round(left),
    top: round(top),
    width: round(width),
    height: round(height),
    backgroundSize: { x: round((100 / width) * 100), y: round((100 / height) * 100) },
    backgroundPosition: {
      x: round((left / (100 - width)) * 100),
      y: round((top / (100 - height)) * 100),
    },
  };
}

/** The dismissal's key, for the session's memory of what has already played. */
export const dismissalKey = (dismissal: { year: number; teamKey: string }) =>
  `${dismissal.year}:${dismissal.teamKey}`;

/**
 * The photographers' flashes at the inauguration, by where each camera stands in
 * press-room.webp (x, y in %), when it first fires (ms) and how often it fires again (ms):
 * staggered and uneven, so they read as a volley (ceremony.css `.press-conf__volley`). A
 * new manager draws a bigger pack than a signing, so it opens with a denser first burst.
 */
export const INAUGURATION_FLASHES: ReadonlyArray<
  readonly [x: number, y: number, delay: number, every: number]
> = [
  [14, 82, 90, 2400],
  [29, 76, 160, 3000],
  [50, 74, 220, 2600],
  [71, 75, 280, 3400],
  [38, 84, 340, 2800],
  [86, 79, 400, 2500],
  [6, 90, 470, 3200],
  [62, 88, 540, 3600],
  [22, 91, 620, 2700],
  [79, 92, 700, 3800],
  [44, 92, 820, 3300],
  [95, 86, 960, 2900],
];
