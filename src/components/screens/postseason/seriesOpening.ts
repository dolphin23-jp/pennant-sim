import { ballparkFor, CENTRAL, TINFO } from '../../../data';
import {
  POSTSEASON_SERIES_ORDER,
  postseasonHomeTeam,
  type PostseasonSeries,
  type PostseasonState,
  type TeamKey,
} from '../../../engine';
import { SERIES_LABEL } from '../../../state/postseasonView';

/**
 * The postseason's opening card (SeriesOpening): which series to announce and what it says.
 * Pure, so it is tested without a browser (tests/season-moments).
 */

/**
 * The series to open with a card now: one that is open with no game played yet and that the
 * user's club plays in, or else the Japan Series (every October ends with it, whoever is in
 * it). The other league's rounds, and rounds without the user's club, pass without a card.
 */
export function seriesToOpen(
  state: PostseasonState,
  ownTeam: TeamKey | null,
): PostseasonSeries | null {
  const waiting = POSTSEASON_SERIES_ORDER.map((id) => state.series[id]).filter(
    (series): series is PostseasonSeries =>
      Boolean(series && !series.finished && series.games.length === 0),
  );
  return (
    waiting.find(
      (series) => ownTeam !== null && (series.first === ownTeam || series.second === ownTeam),
    ) ??
    waiting.find((series) => series.id === 'japanSeries') ??
    null
  );
}

export interface SeriesOpeningSide {
  team: TeamKey;
  /** 「2位」「リーグ優勝」「セ・リーグ代表」 */
  seed: string;
}

export interface SeriesOpeningCopy {
  /** 「2027年 セ・リーグ クライマックスシリーズ」 */
  eyebrow: string;
  /** 「CSファイナルステージ 開幕」 */
  title: string;
  /** The higher seed (the home club of the Climax Series) on the left. */
  sides: [SeriesOpeningSide, SeriesOpeningSide];
  /** The format and the advantage, one short line each. */
  terms: string[];
  /** The user's club plays in it. */
  own: boolean;
  /** For a screen reader, in one sentence. */
  label: string;
}

/** What the card says for `series` in `state`'s October. */
export function seriesOpeningCopy(
  series: PostseasonSeries,
  state: Pick<PostseasonState, 'year' | 'central' | 'pacific'>,
  ownTeam: TeamKey | null,
): SeriesOpeningCopy {
  const first = TINFO[series.first];
  const second = TINFO[series.second];
  const target = Math.ceil(series.bestOf / 2);
  const own = ownTeam !== null && (series.first === ownTeam || series.second === ownTeam);
  const title = `${SERIES_LABEL[series.id]} 開幕`;
  if (series.id === 'japanSeries') {
    const opener = postseasonHomeTeam(series, 1, state.year);
    return {
      eyebrow: `${state.year}年 日本シリーズ`,
      title,
      sides: [
        { team: series.first, seed: 'セ・リーグ代表' },
        { team: series.second, seed: 'パ・リーグ代表' },
      ],
      terms: [
        `先に${target}勝で日本一`,
        `第1・2・6・7戦は${TINFO[opener].ab}の本拠地（${ballparkFor(opener).name}）`,
      ],
      own,
      label: `${state.year}年 日本シリーズ開幕。${first.n}対${second.n}`,
    };
  }
  const central = CENTRAL.includes(series.first);
  const ranking = central ? state.central : state.pacific;
  const seedOf = (team: TeamKey) => {
    const place = ranking.indexOf(team) + 1;
    return place === 1 ? 'リーグ優勝' : place ? `${place}位` : '';
  };
  const park = `全試合 ${first.ab}の本拠地（${ballparkFor(series.first).name}）`;
  const terms = series.advantage
    ? [
        `${first.ab}に${series.advantage}勝のアドバンテージ`,
        `先に${target}勝で日本シリーズ進出（アドバンテージを含む）`,
        park,
      ]
    : [`先に${target}勝でファイナルステージ進出`, park];
  return {
    eyebrow: `${state.year}年 ${central ? 'セ・リーグ' : 'パ・リーグ'} クライマックスシリーズ`,
    title,
    sides: [
      { team: series.first, seed: seedOf(series.first) },
      { team: series.second, seed: seedOf(series.second) },
    ],
    terms,
    own,
    label: `${state.year}年 ${central ? 'セ・リーグ' : 'パ・リーグ'} ${title}。${first.n}対${second.n}`,
  };
}
