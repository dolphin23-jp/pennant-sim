import type { CSSProperties } from 'react';

import { TINFO } from '../../../data';
import {
  SEASON_HONOR_LABEL,
  type AwardLeague,
  type Player,
  type SeasonHonorId,
  type SeasonHonorRecord,
  type SeasonTitleRecord,
  type TeamKey,
} from '../../../engine';
import { TitleIcon } from '../../icons';
import { Card, SectionTitle } from '../../ui';
import { AwardsCeremonyButton } from './AwardsCeremony';
import { sortByPosition } from './ceremonyAwards';

const AWARD_LEAGUE_LABEL: Record<AwardLeague, string> = {
  central: 'セ・リーグ',
  pacific: 'パ・リーグ',
};

const MAJOR_HONOR_IDS: readonly SeasonHonorId[] = [
  'mvp',
  'rookieOfYear',
  'sawamura',
  'tripleCrown',
  'pitchingTripleCrown',
  'climaxMvp',
];

/** The regular season's individual titles and major honors, one panel per league, and the
 * awards ceremony that hands them out one at a time (表彰式を見る). */
export function SeasonTitlesPanel({
  year,
  ownTeam,
  titles,
  honors = [],
  players,
  onSelect,
}: {
  year: number;
  /** The user's club: its league is called first at the ceremony. */
  ownTeam?: TeamKey | null;
  titles: SeasonTitleRecord[];
  honors?: SeasonHonorRecord[];
  players: Map<string, Player>;
  onSelect(player: Player): void;
}) {
  const japanSeriesMvp = honors.find((h) => h.honorId === 'japanSeriesMvp');

  const renderPlayerLink = (playerId: string, playerName: string, label: string) => {
    const player = players.get(playerId);
    if (!player) return <span>{playerName}</span>;
    return (
      <button
        type="button"
        className="roster-player-button"
        aria-label={`${label} ${playerName}の詳細を表示`}
        onClick={() => onSelect(player)}
      >
        {playerName}
      </button>
    );
  };

  return (
    <section aria-label="レギュラーシーズン個人タイトル" className="card postseason-titles">
      <div className="postseason-titles__head">
        <SectionTitle>今季の表彰・タイトル</SectionTitle>
        <AwardsCeremonyButton year={year} titles={titles} honors={honors} ownTeam={ownTeam} />
      </div>
      {japanSeriesMvp && (
        <div
          className="postseason-titles__js-mvp"
          style={{ '--team-color': TINFO[japanSeriesMvp.teamKey].c } as CSSProperties}
        >
          <strong>{SEASON_HONOR_LABEL.japanSeriesMvp}</strong>
          {renderPlayerLink(
            japanSeriesMvp.playerId,
            japanSeriesMvp.playerName,
            SEASON_HONOR_LABEL.japanSeriesMvp,
          )}
          <span className="postseason-titles__team">
            {TINFO[japanSeriesMvp.teamKey].ab} {japanSeriesMvp.summary}
          </span>
        </div>
      )}
      <div className="postseason-titles__grid">
        {(['central', 'pacific'] as const).map((league) => {
          const leagueHonors = honors.filter((record) => record.league === league);
          const majorHonors = MAJOR_HONOR_IDS.flatMap((id) =>
            leagueHonors.filter((h) => h.honorId === id),
          );
          const bestNine = sortByPosition(leagueHonors.filter((h) => h.honorId === 'bestNine'));
          const goldenGlove = sortByPosition(
            leagueHonors.filter((h) => h.honorId === 'goldenGlove'),
          );
          return (
            <Card key={league} ariaLabel={`${AWARD_LEAGUE_LABEL[league]}個人タイトル`}>
              <SectionTitle>{AWARD_LEAGUE_LABEL[league]}</SectionTitle>
              {majorHonors.length > 0 && (
                <div className="postseason-titles__honors">
                  {majorHonors.map((honor) => {
                    const label = SEASON_HONOR_LABEL[honor.honorId];
                    return (
                      <div
                        key={`${honor.honorId}:${honor.playerId}`}
                        className="postseason-titles__row postseason-titles__row--honor"
                      >
                        <strong className="postseason-titles__label postseason-titles__label--honor">
                          {label}
                        </strong>
                        {renderPlayerLink(honor.playerId, honor.playerName, label)}
                        <span
                          className="postseason-titles__team"
                          style={{ '--team-color': TINFO[honor.teamKey].c } as CSSProperties}
                        >
                          {TINFO[honor.teamKey].ab} {honor.summary}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="postseason-titles__list">
                {titles
                  .filter((record) => record.league === league)
                  .map((record) => (
                    <div
                      key={`${record.titleId}:${record.playerId}`}
                      className="postseason-titles__row"
                    >
                      <strong className="postseason-titles__label">
                        <TitleIcon titleId={record.titleId} size={14} />
                        {record.titleLabel}
                      </strong>
                      {renderPlayerLink(record.playerId, record.playerName, record.titleLabel)}
                      <span
                        className="postseason-titles__team"
                        style={{ '--team-color': TINFO[record.teamKey].c } as CSSProperties}
                      >
                        {TINFO[record.teamKey].ab} {record.displayValue}
                      </span>
                    </div>
                  ))}
              </div>
              {(bestNine.length > 0 || goldenGlove.length > 0) && (
                <div className="postseason-titles__awards-details">
                  {bestNine.length > 0 && (
                    <details className="postseason-titles__details">
                      <summary>ベストナイン（{bestNine.length}名）</summary>
                      <div className="postseason-titles__mini-list">
                        {bestNine.map((item, idx) => (
                          <div
                            key={`b9:${item.position ?? idx}:${item.playerId}`}
                            className="postseason-titles__mini-row"
                          >
                            <span className="postseason-titles__pos">{item.position ?? '-'}</span>
                            {renderPlayerLink(
                              item.playerId,
                              item.playerName,
                              `ベストナイン ${item.position ?? ''}`,
                            )}
                            <span className="postseason-titles__mini-team">
                              {TINFO[item.teamKey].ab} {item.summary}
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                  {goldenGlove.length > 0 && (
                    <details className="postseason-titles__details">
                      <summary>ゴールデングラブ賞（{goldenGlove.length}名）</summary>
                      <div className="postseason-titles__mini-list">
                        {goldenGlove.map((item, idx) => (
                          <div
                            key={`gg:${item.position ?? idx}:${item.playerId}`}
                            className="postseason-titles__mini-row"
                          >
                            <span className="postseason-titles__pos">{item.position ?? '-'}</span>
                            {renderPlayerLink(
                              item.playerId,
                              item.playerName,
                              `ゴールデングラブ賞 ${item.position ?? ''}`,
                            )}
                            <span className="postseason-titles__mini-team">
                              {TINFO[item.teamKey].ab} {item.summary}
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
