import { useMemo, type CSSProperties } from 'react';

import { CENTRAL, PACIFIC, TINFO } from '../../../data';
import {
  CLIMAX_SERIES_SPOTS,
  completeGamesByPitcher,
  GRADE_LABEL,
  POSTSEASON_HONOR_IDS,
  SEASON_HONOR_LABEL,
  seasonResultLabel,
  selectSeasonHonors,
  selectSeasonTitles,
  type StandingRecord,
  type TeamKey,
} from '../../../engine';
import { useGameState } from '../../../state/gameState';
import { seasonEndAction, seasonEndSummary } from '../../../state/seasonEnd';
import { buildSeasonRecap } from '../../../state/seasonRecap';
import { Button, Card, SectionTitle } from '../../ui';
import { SeasonRecapPanel } from '../../widgets/SeasonRecapPanel';

const percentage = (record: StandingRecord) => {
  const decided = record.w + record.l;
  return decided ? (record.w / decided).toFixed(3).replace(/^0/, '') : '.000';
};

/** One league's final order: place, club, record, 勝率 and games behind, CS spots marked. */
function FinalStandings({
  title,
  teams,
  standings,
  ownTeam,
  onSelectTeam,
}: {
  title: string;
  teams: readonly TeamKey[];
  standings: Record<TeamKey, StandingRecord>;
  ownTeam: TeamKey;
  onSelectTeam?(teamKey: TeamKey): void;
}) {
  const sorted = [...teams].sort(
    (first, second) => (standings[first].rank ?? 99) - (standings[second].rank ?? 99),
  );
  return (
    <section className="season-end__league" aria-label={`${title}最終順位`}>
      <h3 className="season-end__league-title">{title}</h3>
      <ol className="season-end__table">
        {sorted.map((teamKey) => {
          const record = standings[teamKey];
          const rank = record.rank ?? 0;
          const classes = [
            'season-end__row',
            rank <= CLIMAX_SERIES_SPOTS && 'season-end__row--climax',
            teamKey === ownTeam && 'season-end__row--own',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <li
              key={teamKey}
              className={classes}
              style={{ '--team-color': TINFO[teamKey].c } as CSSProperties}
            >
              <span className="season-end__rank">{rank}</span>
              <button
                type="button"
                className="season-end__team"
                onClick={() => onSelectTeam?.(teamKey)}
                aria-label={`${TINFO[teamKey].n}の球団情報を見る`}
              >
                {TINFO[teamKey].ab}
              </button>
              <span className="season-end__record">
                {record.w}勝{record.l}敗{record.d ? `${record.d}分` : ''}
              </span>
              <span className="season-end__pct">{percentage(record)}</span>
              <span className="season-end__gb">{record.gb ?? '-'}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * The regular season's last word, at the top of the dashboard once every game is played:
 * where the club finished, the owner's goal (and verdict, once October has given it), the
 * club's individual titles, both leagues' final standings, and the way on to October.
 */
export function SeasonEndCard({ onSelectTeam }: { onSelectTeam?(teamKey: TeamKey): void }) {
  const game = useGameState();
  const summary = seasonEndSummary(game);
  const action = seasonEndAction(game);
  const { teams, leagueAccumulated, standings, season, gameBoxScores, honorHistory, yearlyStats } =
    game;
  const titles = useMemo(
    () =>
      teams
        ? selectSeasonTitles(
            season.year,
            teams,
            leagueAccumulated,
            Object.fromEntries(
              Object.entries(standings).map(([teamKey, standing]) => [teamKey, standing.g]),
            ),
          )
        : [],
    [teams, leagueAccumulated, standings, season.year],
  );
  const honors = useMemo(() => {
    if (!teams) return [];
    const regular = selectSeasonHonors(
      season.year,
      teams,
      leagueAccumulated,
      standings,
      completeGamesByPitcher(Object.values(gameBoxScores), season.year),
      yearlyStats,
    );
    const post = honorHistory.filter(
      (record) => record.year === season.year && POSTSEASON_HONOR_IDS.includes(record.honorId),
    );
    return [...regular, ...post];
  }, [teams, season.year, leagueAccumulated, standings, gameBoxScores, honorHistory, yearlyStats]);
  const {
    playerTeam,
    manager,
    postseason,
    championHistory,
    achievementHistory,
    monthlyMvpHistory,
  } = game;
  const recap = useMemo(
    () =>
      buildSeasonRecap({
        season,
        playerTeam,
        standings,
        manager,
        teams,
        leagueAccumulated,
        postseason,
        championHistory,
        achievementHistory,
        monthlyMvpHistory,
      }),
    [
      season,
      playerTeam,
      standings,
      manager,
      teams,
      leagueAccumulated,
      postseason,
      championHistory,
      achievementHistory,
      monthlyMvpHistory,
    ],
  );
  if (!summary) return null;
  const info = TINFO[summary.team];
  const selectPlayer = (playerId: string) => {
    const player = [
      ...(teams?.[summary.team]?.fielders ?? []),
      ...(teams?.[summary.team]?.pitchers ?? []),
    ].find((each) => each.id === playerId);
    if (player) game.selectPlayer(player);
  };
  const ownTitles = titles.filter((title) => title.teamKey === summary.team);
  const ownHonors = honors.filter((honor) => honor.teamKey === summary.team);
  const { record, evaluation, goal } = summary;
  return (
    <Card ariaLabel={`${summary.year}年レギュラーシーズン終了`} className="season-end">
      <div className="season-end__header" style={{ '--team-color': info.c } as CSSProperties}>
        <div>
          <SectionTitle>{summary.year}年 レギュラーシーズン終了</SectionTitle>
          <p className="season-end__result">
            <span className="season-end__club">{info.n}</span>
            <strong className="season-end__place">{summary.place}</strong>
            <span className="season-end__wl">
              {record.w}勝{record.l}敗{record.d ? `${record.d}分` : ''}
            </span>
            <span className={`season-end__badge${summary.climax ? ' season-end__badge--in' : ''}`}>
              {summary.climax ? 'CS進出' : 'CS進出ならず'}
            </span>
          </p>
        </div>
        {action && action.kind !== 'finishLeague' && (
          <Button
            onClick={() =>
              action.kind === 'postseason' ? game.openPostseason() : game.setScreen('offseason')
            }
            color={info.c}
            className="season-end__action"
            ariaLabel={
              action.kind === 'postseason' ? 'ポストシーズン画面へ移動' : 'オフシーズン画面へ移動'
            }
          >
            {action.label}
          </Button>
        )}
      </div>

      <p className="season-end__owner">
        {evaluation ? (
          <>
            監督評価 <strong>{evaluation.grade}</strong>（{GRADE_LABEL[evaluation.grade]}）：目標「
            {evaluation.targetLabel}」→ {seasonResultLabel(evaluation)}
          </>
        ) : goal ? (
          <>
            オーナーの目標「{goal.label}」→ <strong>{goal.met ? '達成' : '届かず'}</strong>
            （評価はポストシーズンの後に決まります）
          </>
        ) : null}
      </p>
      {recap && (
        <>
          <blockquote className="prose-owner-quote">{recap.ownerQuote}</blockquote>
          {recap.octoberLabel && recap.october !== 'none' && (
            <p className="season-end__owner">
              ポストシーズン：<strong>{recap.octoberLabel}</strong>
            </p>
          )}
        </>
      )}

      <div className="season-end__titles">
        <span className="season-end__titles-label">自球団の表彰・タイトル</span>
        {ownHonors.length || ownTitles.length ? (
          <ul className="season-end__title-list">
            {ownHonors.map((honor) => (
              <li
                key={`honor:${honor.honorId}:${honor.position ?? ''}:${honor.playerId}`}
                className="season-end__honor-chip"
              >
                <strong>
                  {SEASON_HONOR_LABEL[honor.honorId]}
                  {honor.position ? `（${honor.position}）` : ''}
                </strong>{' '}
                {honor.playerName}（{honor.summary}）
              </li>
            ))}
            {ownTitles.map((title) => (
              <li key={`${title.titleId}:${title.playerId}`}>
                {title.titleLabel} {title.playerName}（{title.displayValue}）
              </li>
            ))}
          </ul>
        ) : (
          <span className="season-end__none">なし</span>
        )}
      </div>

      {recap && (
        <div style={{ '--team-color': info.c } as CSSProperties}>
          <SeasonRecapPanel recap={recap} onSelectPlayer={selectPlayer} showOwner={false} />
        </div>
      )}

      <div className="season-end__leagues">
        <FinalStandings
          title="セ・リーグ"
          teams={CENTRAL}
          standings={standings}
          ownTeam={summary.team}
          onSelectTeam={onSelectTeam}
        />
        <FinalStandings
          title="パ・リーグ"
          teams={PACIFIC}
          standings={standings}
          ownTeam={summary.team}
          onSelectTeam={onSelectTeam}
        />
      </div>
    </Card>
  );
}
