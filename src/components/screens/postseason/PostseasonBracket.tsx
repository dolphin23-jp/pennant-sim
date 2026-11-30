import { TINFO } from '../../../data';
import type { PostseasonState, TeamKey } from '../../../engine';
import { SeriesCard, type SeriesShown } from './SeriesCard';

function BracketArrow() {
  return (
    <div aria-hidden="true" className="postseason-bracket__arrow">
      →
    </div>
  );
}

/** The club a decided series sends on, or null while it is still being played. */
const decided = (series: SeriesShown | undefined): TeamKey | null =>
  series?.finished ? series.winner : null;

/** One league's Climax Series: the First Stage (2nd vs 3rd) feeding the Final Stage. */
function LeagueBracketRow({
  leagueLabel,
  ranking,
  firstSeries,
  finalSeries,
  ownTeam,
  onSelectPlayer,
}: {
  leagueLabel: string;
  /** The league's top three, in order. */
  ranking: readonly [TeamKey, TeamKey, TeamKey];
  firstSeries: SeriesShown | undefined;
  finalSeries: SeriesShown | undefined;
  ownTeam: TeamKey | null;
  onSelectPlayer(playerId: string): void;
}) {
  const [first, second, third] = ranking;
  return (
    <div className="postseason-bracket__row">
      <SeriesCard
        title={`${leagueLabel} CS 1st`}
        series={firstSeries ?? null}
        slots={[{ team: second }, { team: third }]}
        ownTeam={ownTeam}
        note={`2位 ${TINFO[second].ab} vs 3位 ${TINFO[third].ab}（全試合 ${TINFO[second].ab}の本拠地）`}
        onSelectPlayer={onSelectPlayer}
      />
      <BracketArrow />
      <SeriesCard
        title={`${leagueLabel} CS Final`}
        series={finalSeries ?? null}
        slots={[
          { team: first },
          // The First Stage decides the challenger; until then no club is presumed.
          {
            team: decided(firstSeries),
            placeholder: 'ファーストステージ勝者',
            hint: `${TINFO[second].ab}・${TINFO[third].ab}`,
          },
        ]}
        ownTeam={ownTeam}
        note={`1位 ${TINFO[first].ab} に1勝のアドバンテージ（全試合 ${TINFO[first].ab}の本拠地）`}
        mvpLabel="CSファイナルMVP"
        onSelectPlayer={onSelectPlayer}
      />
    </div>
  );
}

/** Both leagues' Climax Series and the Japan Series, as far as they have been played. */
export function PostseasonBracket({
  state,
  ownTeam,
  onSelectPlayer,
}: {
  state: PostseasonState;
  ownTeam: TeamKey | null;
  onSelectPlayer(playerId: string): void;
}) {
  const { series } = state;
  const japan = series.japanSeries;
  // 2-3-2, the leagues taking turns to open at home (even years: the Central League's).
  const opener = state.year % 2 === 0 ? 'セ・リーグ' : 'パ・リーグ';
  return (
    <>
      <LeagueBracketRow
        leagueLabel="セ・リーグ"
        ranking={state.central}
        firstSeries={series.centralFirst}
        finalSeries={series.centralFinal}
        ownTeam={ownTeam}
        onSelectPlayer={onSelectPlayer}
      />
      <LeagueBracketRow
        leagueLabel="パ・リーグ"
        ranking={state.pacific}
        firstSeries={series.pacificFirst}
        finalSeries={series.pacificFinal}
        ownTeam={ownTeam}
        onSelectPlayer={onSelectPlayer}
      />
      <div className="postseason-bracket__final">
        <div />
        <BracketArrow />
        <SeriesCard
          title="日本シリーズ"
          series={japan ?? null}
          slots={[
            { team: decided(series.centralFinal), placeholder: 'セ・リーグ代表' },
            { team: decided(series.pacificFinal), placeholder: 'パ・リーグ代表' },
          ]}
          ownTeam={ownTeam}
          note={`第1・2・6・7戦は${opener}代表の本拠地、第3〜5戦は相手の本拠地`}
          mvpLabel="日本シリーズMVP"
          onSelectPlayer={onSelectPlayer}
        />
      </div>
    </>
  );
}
