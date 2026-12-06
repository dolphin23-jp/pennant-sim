import {
  ratingToGrade,
  specialLevel,
  staminaLeft,
  velocityToKmh,
  type AbilityGrade,
  type AtBatResult,
  type FormLevel,
  type Player,
} from '../../engine';
import { averageText, formatRate, inningsTextJa } from '../../engine/statsFormat';
import { SPECIAL_INDEX } from '../../data';
import type { MatchupLine } from '../../state/matchups';
import { describePitchArsenal } from '../widgets/pitchArsenal';
import type { BatterSoFar, PitcherSoFar, SeasonBefore } from './liveLineups';
import { isRunningPlay, type LiveGame } from './liveTimeline';

/**
 * 観戦画面の打席カード: the batter and the pitcher of the at-bat in view, side by side. What
 * each did today counts only the plays already shown; the season is as it stood before this
 * game (the replay gives nothing away); the ratings are the players' as they are now.
 */

export interface CardRating {
  label: string;
  /** The number as shown (球速 in km/h). */
  value: string;
  grade: AbilityGrade;
  /** 0-1, for the bar. */
  fill: number;
}

export interface CardSpecial {
  name: string;
  tier: 'gold' | 'silver' | 'bronze';
  level: number | null;
}

export interface CardSplit {
  label: string;
  value: string;
  /** The split that applies to this at-bat. */
  current: boolean;
}

export interface BatterCard {
  id: string;
  name: string;
  /** 「3番」, when the order is known. */
  order: string | null;
  /** One-character position (指 for the DH), when known. */
  position: string | null;
  /** 「右打」「左打」「両打」. */
  hand: string | null;
  form: FormLevel | null;
  /** 「3打数1安打1打点」, or 「今日初打席」 before the first. */
  today: string;
  /** Each plate appearance so far: 安, 二, 本, 振, 四, ゴ, 飛... */
  marks: string[];
  /** 「.284 18本 61点 OPS .812」, 「今季打数なし」, or null when the season is not known. */
  season: string | null;
  ratings: CardRating[];
  specials: CardSpecial[];
  splits: CardSplit[];
  /** 「この投手と 5打数2安打」, 「この投手と初対戦」, or null when not known. */
  versus: string | null;
}

export interface PitcherCard {
  id: string;
  name: string;
  hand: string | null;
  /** 先発 or 救援, in this game. */
  role: '先発' | '救援';
  form: FormLevel | null;
  /** Pitches thrown so far, the at-bat in view included; null when the log lacks them. */
  pitches: number | null;
  /** 「6回0/3 被安打5 失点2 四死球1 奪三振6」, or 「この試合初めての打者」. */
  today: string;
  /** 「防2.85 8勝4敗 1S 0H 112奪三振 WHIP1.08」, 「今季初登板」, or null. */
  season: string | null;
  ratings: CardRating[];
  /** Stamina left after the pitches so far (20-100), as the game reads it; null without
   * the player or the pitch count. */
  staminaLeft: number | null;
  pitchTypes: Array<{ type: string; breakLevel: number; outPitch: boolean }>;
  splits: CardSplit[];
}

export interface AtBatCardData {
  batter: BatterCard;
  pitcher: PitcherCard;
  /** For the screen reader when the batter steps in: 「打者 佐藤、今日2打数1安打」. */
  announcement: string;
  /** The one-line summary the card folds to on a phone. */
  summary: string;
}

const MARK: Record<AtBatResult, string> = {
  '1B': '安',
  '2B': '二',
  '3B': '三',
  HR: '本',
  K: '振',
  BB: '四',
  HBP: '死',
  GO: 'ゴ',
  FO: '飛',
  DP: '併',
  SH: '犠',
  SF: '犠飛',
  E: '失',
  SB: '盗',
  CS: '盗死',
};
const HIT = new Set<AtBatResult>(['1B', '2B', '3B', 'HR']);
const NOT_AT_BAT = new Set<AtBatResult>(['BB', 'HBP', 'SH', 'SF']);

const HAND_LABEL = { 右: '右', 左: '左', 両: '両' } as const;

/** Ratings run to about 130 at the very top; the bar is full from there. */
const RATING_BAR_TOP = 130;
const rating = (label: string, value: number | undefined): CardRating | null =>
  value === undefined || !Number.isFinite(value)
    ? null
    : {
        label,
        value: String(Math.round(value)),
        grade: ratingToGrade(value),
        fill: Math.max(0, Math.min(1, value / RATING_BAR_TOP)),
      };

function specialsOf(player: Player | undefined): CardSpecial[] {
  return (player?.specials ?? []).map((special) => {
    const definition = SPECIAL_INDEX[special.id] ?? special;
    const level = specialLevel(player!, special.id);
    const gold = definition.rarity === 'gold';
    return {
      name: definition.n,
      tier: gold ? 'gold' : level >= 3 ? 'silver' : 'bronze',
      level: gold ? null : level,
    };
  });
}

const opsOf = (line: BatterSoFar): number | null => {
  const obpBase = line.ab + line.bb + line.hbp + line.sf;
  if (line.ab <= 0 || obpBase <= 0) return null;
  const obp = (line.h + line.bb + line.hbp) / obpBase;
  const singles = line.h - line.d - line.t - line.hr;
  const slg = (singles + 2 * line.d + 3 * line.t + 4 * line.hr) / line.ab;
  return obp + slg;
};

export function batterSeasonText(line: BatterSoFar | null, known: boolean): string | null {
  if (!known) return null;
  if (!line || line.pa <= 0) return '今季打席なし';
  const ops = opsOf(line);
  return [
    averageText(line.h, line.ab),
    `${line.hr}本`,
    `${line.rbi}点`,
    ...(ops === null ? [] : [`OPS ${formatRate(ops)}`]),
  ].join(' ');
}

export function pitcherSeasonText(line: PitcherSoFar | null, known: boolean): string | null {
  if (!known) return null;
  if (!line || line.g <= 0) return '今季初登板';
  const era = line.ip3 > 0 ? ((line.er * 27) / line.ip3).toFixed(2) : '-.--';
  const whip = line.ip3 > 0 ? ((line.h + line.bb) * 3) / line.ip3 : null;
  return [
    `防${era}`,
    `${line.w}勝${line.l}敗`,
    ...(line.sv ? [`${line.sv}S`] : []),
    ...(line.hld ? [`${line.hld}H`] : []),
    `${line.k}奪三振`,
    ...(whip === null ? [] : [`WHIP${whip.toFixed(2)}`]),
  ].join(' ');
}

/** 「5打数2安打 1本」, 「初対戦」 (in the ledger with no plate appearance), or null. */
export function versusText(line: MatchupLine | null): string | null {
  if (!line) return null;
  if (line.pa <= 0) return 'この投手と初対戦';
  const extras = [
    ...(line.hr ? [`${line.hr}本`] : []),
    ...(line.bb ? [`四死球${line.bb}`] : []),
    ...(line.k ? [`${line.k}三振`] : []),
  ];
  return `この投手と ${line.ab}打数${line.h}安打${extras.length ? ` ${extras.join(' ')}` : ''}`;
}

export interface AtBatCardInput {
  game: LiveGame;
  /** The frame in view. */
  frameIndex: number;
  /** Its play has been shown. */
  resolved: boolean;
  /** Pitches of its at-bat shown so far. */
  shownPitches: number;
  players?: ReadonlyMap<string, Player>;
  season: SeasonBefore | null;
  /** This season's meetings of the two before this game, when known. */
  matchup: MatchupLine | null;
  /** Batting order and position by player, from the box score or the lineups. */
  slots: ReadonlyMap<string, { order: number; position: string | null }>;
  /** The form each player brought into the game, when not 普通. */
  forms: Readonly<Record<string, FormLevel>>;
  /** The pitches the pitcher had thrown when the at-bat in view began, and with what is
   * shown of it. */
  pitchCount: number | null;
}

/** The at-bat card for the frame in view, or null before the first pitch or on a steal. */
export function atBatCard(input: AtBatCardInput): AtBatCardData | null {
  const frame = input.game.frames[input.frameIndex];
  if (!frame) return null;
  const batterId = frame.batterId;
  const pitcherId = frame.pitcherId ?? frame.pitcher;
  const shown = input.game.frames.slice(0, input.frameIndex + (input.resolved ? 1 : 0));
  const batter = input.players?.get(batterId);
  const pitcher = frame.pitcherId ? input.players?.get(frame.pitcherId) : undefined;
  const throws = pitcher?.hand.th ?? null;
  const bats = batter?.hand.bat ?? null;

  // The batter today: the plate appearances shown so far.
  const appearances = shown.filter(
    (played) => played.batterId === batterId && !isRunningPlay(played.result),
  );
  const ab = appearances.filter((played) => !NOT_AT_BAT.has(played.result)).length;
  const hits = appearances.filter((played) => HIT.has(played.result)).length;
  const rbi = appearances.reduce((sum, played) => sum + played.rbi, 0);
  const batterToday = appearances.length
    ? `${ab}打数${hits}安打${rbi ? `${rbi}打点` : ''}`
    : '今日初打席';

  // The pitcher today: the plays shown with this pitcher on the mound.
  const faced = shown.filter((played) => (played.pitcherId ?? played.pitcher) === pitcherId);
  const outs = faced.reduce((sum, played) => sum + (played.outs - played.outsBefore), 0);
  const plateAppearances = faced.filter((played) => !isRunningPlay(played.result));
  const hitsAllowed = plateAppearances.filter((played) => HIT.has(played.result)).length;
  const walks = plateAppearances.filter(
    (played) => played.result === 'BB' || played.result === 'HBP',
  ).length;
  const strikeouts = plateAppearances.filter((played) => played.result === 'K').length;
  // Runs charged to this pitcher, whoever was pitching when they scored (an inherited runner
  // is the earlier pitcher's); logs from before that was kept count the runs on the
  // pitcher's own plays.
  const runs = shown.reduce(
    (sum, played) =>
      sum +
      (played.charged
        ? played.charged.filter((id) => id === pitcherId).length
        : (played.pitcherId ?? played.pitcher) === pitcherId
          ? played.runs
          : 0),
    0,
  );
  const pitcherToday = plateAppearances.length
    ? `${inningsTextJa(outs)} 被安打${hitsAllowed} 失点${runs} 四死球${walks} 奪三振${strikeouts}`
    : 'この試合初めての打者';
  const firstPitcher = input.game.frames.find((played) => played.battingTeam === frame.battingTeam);
  const role = (firstPitcher?.pitcherId ?? firstPitcher?.pitcher) === pitcherId ? '先発' : '救援';

  const batterLine = input.season?.batterLine(batterId) ?? null;
  const pitcherLine = frame.pitcherId ? (input.season?.pitcherLine(frame.pitcherId) ?? null) : null;
  const known = input.season !== null;
  const batterSide = bats === '両' ? (throws === '左' ? '右' : '左') : bats;

  const slot = input.slots.get(batterId);
  const batterCard: BatterCard = {
    id: batterId,
    name: frame.batter,
    order: slot ? `${slot.order}番` : null,
    position: slot?.position ?? null,
    hand: bats ? `${HAND_LABEL[bats]}打` : null,
    form: input.forms[batterId] ?? null,
    today: batterToday,
    marks: appearances.map((played) => MARK[played.result]),
    season: batterSeasonText(batterLine, known),
    ratings: [
      rating('ミート直', batter?.p.cf),
      rating('ミート変', batter?.p.cb),
      rating('パワー', batter?.p.pw),
      rating('選球眼', batter?.p.dc),
      rating('走力', batter?.p.sp),
    ].filter((entry): entry is CardRating => entry !== null),
    specials: specialsOf(batter),
    // Shown once there is an at-bat either way (the season line says when there is none).
    splits:
      batterLine && batterLine.vsR.ab + batterLine.vsL.ab > 0
        ? [
            {
              label: '対右',
              value: averageText(batterLine.vsR.h, batterLine.vsR.ab),
              current: throws === '右',
            },
            {
              label: '対左',
              value: averageText(batterLine.vsL.h, batterLine.vsL.ab),
              current: throws === '左',
            },
          ]
        : [],
    versus: versusText(input.matchup),
  };

  const velocity = pitcher?.p.vel;
  const arsenal = pitcher ? describePitchArsenal(pitcher) : null;
  const pitcherCard: PitcherCard = {
    id: pitcherId,
    name: frame.pitcher,
    hand: throws ? `${throws}投` : null,
    role,
    form: input.forms[pitcherId] ?? null,
    pitches: input.pitchCount,
    today: pitcherToday,
    season: pitcherSeasonText(pitcherLine, known),
    ratings: [
      ...(velocity === undefined
        ? []
        : [{ ...rating('球速', velocity)!, value: `${velocityToKmh(velocity)}km/h` }]),
      rating('制球', pitcher?.p.ctrl),
      rating('スタミナ', pitcher?.p.stam),
      rating('ノビ', pitcher?.p.nobi),
    ].filter((entry): entry is CardRating => entry !== null),
    staminaLeft:
      pitcher && input.pitchCount !== null
        ? Math.round(staminaLeft(pitcher, input.pitchCount))
        : null,
    pitchTypes: (arsenal?.entries ?? [])
      .filter((entry) => !entry.isFastball)
      .map((entry) => ({
        type: entry.type,
        breakLevel: entry.breakLevel,
        outPitch: entry.isOutPitch,
      })),
    splits:
      pitcherLine && pitcherLine.vsR.ab + pitcherLine.vsL.ab > 0
        ? [
            {
              label: '対右打者',
              value: averageText(pitcherLine.vsR.h, pitcherLine.vsR.ab),
              current: batterSide === '右',
            },
            {
              label: '対左打者',
              value: averageText(pitcherLine.vsL.h, pitcherLine.vsL.ab),
              current: batterSide === '左',
            },
          ]
        : [],
  };

  const currentSplit = batterCard.splits.find((split) => split.current);
  const pitcherSummary = [
    `投 ${pitcherCard.name}`,
    ...(velocity === undefined ? [] : [`${velocityToKmh(velocity)}km`]),
    ...(pitcherLine && pitcherLine.ip3 > 0
      ? [`防${((pitcherLine.er * 27) / pitcherLine.ip3).toFixed(2)}`]
      : []),
    ...(input.pitchCount === null ? [] : [`${input.pitchCount}球`]),
  ].join(' ');
  const batterSummary = [
    `打 ${batterCard.name}`,
    ...(batterLine && batterLine.ab > 0
      ? [averageText(batterLine.h, batterLine.ab), `${batterLine.hr}本`]
      : []),
    ...(currentSplit ? [`${currentSplit.label}${currentSplit.value}`] : []),
  ].join(' ');

  return {
    batter: batterCard,
    pitcher: pitcherCard,
    announcement: `打者 ${batterCard.name}、${appearances.length ? `今日${batterToday}` : batterToday}`,
    summary: `${pitcherSummary}｜${batterSummary}`,
  };
}
