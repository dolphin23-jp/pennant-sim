import { TINFO } from '../../../data';
import type { PostseasonResults, SeriesResult, TeamKey } from '../../../engine';
import { SeriesCard } from './SeriesCard';

function BracketArrow() {
  return (
    <div aria-hidden="true" className="postseason-bracket__arrow">
      →
    </div>
  );
}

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
  firstSeries: SeriesResult | null;
  finalSeries: SeriesResult | null;
  ownTeam: TeamKey | null;
  onSelectPlayer(playerId: string): void;
}) {
  const [first, second, third] = ranking;
  return (
    <div className="postseason-bracket__row">
      <SeriesCard
        title={`${leagueLabel} CS 1st`}
        series={firstSeries}
        slots={[{ team: second }, { team: third }]}
        ownTeam={ownTeam}
        note={`2位 ${TINFO[second].ab} vs 3位 ${TINFO[third].ab}`}
        onSelectPlayer={onSelectPlayer}
      />
      <BracketArrow />
      <SeriesCard
        title={`${leagueLabel} CS Final`}
        series={finalSeries}
        slots={[
          { team: first },
          // The First Stage decides the challenger; until then no club is presumed.
          {
            team: firstSeries?.winner ?? null,
            placeholder: 'ファーストステージ勝者',
            hint: `${TINFO[second].ab}・${TINFO[third].ab}`,
          },
        ]}
        ownTeam={ownTeam}
        note={`1位 ${TINFO[first].ab} に1勝のアドバンテージ`}
        mvpLabel="CSファイナルMVP"
        onSelectPlayer={onSelectPlayer}
      />
    </div>
  );
}

/** Both leagues' Climax Series and the Japan Series. */
export function PostseasonBracket({
  centralRanking,
  pacificRanking,
  results,
  ownTeam,
  onSelectPlayer,
}: {
  centralRanking: readonly [TeamKey, TeamKey, TeamKey];
  pacificRanking: readonly [TeamKey, TeamKey, TeamKey];
  results: PostseasonResults | null;
  ownTeam: TeamKey | null;
  onSelectPlayer(playerId: string): void;
}) {
  return (
    <>
      <LeagueBracketRow
        leagueLabel="セ・リーグ"
        ranking={centralRanking}
        firstSeries={results?.centralFirst ?? null}
        finalSeries={results?.centralFinal ?? null}
        ownTeam={ownTeam}
        onSelectPlayer={onSelectPlayer}
      />
      <LeagueBracketRow
        leagueLabel="パ・リーグ"
        ranking={pacificRanking}
        firstSeries={results?.pacificFirst ?? null}
        finalSeries={results?.pacificFinal ?? null}
        ownTeam={ownTeam}
        onSelectPlayer={onSelectPlayer}
      />
      <div className="postseason-bracket__final">
        <div />
        <BracketArrow />
        <SeriesCard
          title="日本シリーズ"
          series={results?.japanSeries ?? null}
          slots={[
            { team: results?.centralFinal.winner ?? null, placeholder: 'セ・リーグ代表' },
            { team: results?.pacificFinal.winner ?? null, placeholder: 'パ・リーグ代表' },
          ]}
          ownTeam={ownTeam}
          mvpLabel="日本シリーズMVP"
          onSelectPlayer={onSelectPlayer}
        />
      </div>
    </>
  );
}
