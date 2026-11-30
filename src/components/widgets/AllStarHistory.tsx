import { useState } from 'react';

import { TINFO } from '../../data';
import { ALL_STAR_LEAGUES, allStarCareer, type AllStarRecord } from '../../engine';
import { allStarScoreText, allStarSeriesText } from '../../state/allStarSeason';
import { useGameState } from '../../state/gameState';
import { Button, Card, EmptyState, PageIntro, SectionTitle, teamTextColor } from '../ui';
import { AllStarSheet } from './AllStarSheet';
import { findPlayer } from './allStarView';

function MvpName({ playerId, name }: { playerId: string; name: string }) {
  const game = useGameState();
  const player = findPlayer(playerId, game.teams, [
    ...game.retiredPlayers,
    ...game.overseasPlayers,
  ]);
  if (!player) return <strong>{name}</strong>;
  return (
    <button
      type="button"
      className="roster-player-button"
      onClick={() => game.selectPlayer(player)}
      aria-label={`${name}の詳細を表示`}
    >
      {name}
    </button>
  );
}

/** The two games of a year, a line each: score, MVP and his line. */
function GameLines({ record }: { record: AllStarRecord }) {
  return (
    <ul className="all-star-history__games">
      {record.games.map((entry) => (
        <li key={entry.number} className="all-star-history__game">
          <span className="all-star-history__label">第{entry.number}戦</span>
          <span className="all-star-history__score">{allStarScoreText(entry)}</span>
          {entry.mvp && (
            <span className="all-star-history__mvp">
              MVP <MvpName playerId={entry.mvp.playerId} name={entry.mvp.name} />
              <span
                className="all-star-history__club"
                style={{ color: teamTextColor(TINFO[entry.mvp.teamKey].c) }}
              >
                {TINFO[entry.mvp.teamKey].ab}
              </span>
              <span className="all-star-history__line">{entry.mvp.summary}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

const ownCount = (record: AllStarRecord, teamKey: keyof typeof TINFO | null): number =>
  teamKey
    ? ALL_STAR_LEAGUES.flatMap((league) => record.leagues[league].roster).filter(
        (entry) => entry.teamKey === teamKey,
      ).length
    : 0;

/** 歴代記録 › オールスター: every year's results and MVPs, newest first. */
export function AllStarHistoryView() {
  const game = useGameState();
  const [openYear, setOpenYear] = useState<number | null>(null);
  const records = [...game.allStarHistory].sort((first, second) => second.year - first.year);
  return (
    <section aria-label="オールスターの歴史" className="history-view">
      <PageIntro
        title="オールスター"
        lead="毎年7月のオールスター休みに行う2試合の結果とMVPです。ファン投票と出場選手は「詳細」で見られます。"
      />
      {records.length === 0 ? (
        <EmptyState>
          まだオールスターの記録がありません。7月のオールスター休みを越えると記録されます。
        </EmptyState>
      ) : (
        <div className="all-star-history">
          {records.map((record) => {
            const own = ownCount(record, game.playerTeam);
            return (
              <Card
                key={record.year}
                ariaLabel={`${record.year}年 オールスター`}
                className="all-star-history__year"
              >
                <div className="all-star-history__header">
                  <span className="all-star-history__title">{record.year}年</span>
                  <span className="all-star-history__series">{allStarSeriesText(record)}</span>
                  <Button
                    onClick={() => setOpenYear(record.year)}
                    color="var(--color-surface-muted)"
                    ariaLabel={`${record.year}年のオールスターの詳細を表示`}
                  >
                    詳細
                  </Button>
                </div>
                <GameLines record={record} />
                {game.playerTeam && own > 0 && (
                  <div className="all-star-history__own">
                    {TINFO[game.playerTeam].ab}から{own}人出場
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
      {openYear !== null && <AllStarSheet year={openYear} onClose={() => setOpenYear(null)} />}
    </section>
  );
}

/** 年度総括: the year's All-Star results and MVPs, with the way in to the whole game. */
export function AllStarReviewSection({ record }: { record: AllStarRecord }) {
  const game = useGameState();
  const [open, setOpen] = useState(false);
  const own = ownCount(record, game.playerTeam);
  return (
    <>
      <Card ariaLabel="オールスター" className="all-star-review">
        <SectionTitle>オールスター</SectionTitle>
        <div className="year-review-muted">
          {allStarSeriesText(record)}
          {game.playerTeam && own > 0 ? ` ・ ${TINFO[game.playerTeam].ab}から${own}人出場` : ''}
        </div>
        <GameLines record={record} />
        <div className="all-star-history__actions">
          <Button
            onClick={() => setOpen(true)}
            color="var(--color-surface-muted)"
            ariaLabel={`${record.year}年のオールスターの詳細を表示`}
          >
            試合結果・出場選手
          </Button>
        </div>
      </Card>
      {open && <AllStarSheet year={record.year} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Player detail: how many times he was an All-Star, and his MVPs. */
export function AllStarTicket({ playerId }: { playerId: string }) {
  const game = useGameState();
  const career = allStarCareer(game.allStarHistory, playerId);
  if (!career.years.length) return null;
  const mvpText = career.mvps.length ? `・MVP${career.mvps.length}回` : '';
  const title = `オールスター出場：${[...career.years]
    .reverse()
    .map((year) => `${year}年`)
    .join('、')}${
    career.mvps.length
      ? `（MVP：${career.mvps.map((entry) => `${entry.year}年第${entry.game}戦`).join('、')}）`
      : ''
  }`;
  return (
    <span className="player-modal__ticket player-modal__ticket--all-star" title={title}>
      オールスター{career.years.length}回{mvpText}
    </span>
  );
}
