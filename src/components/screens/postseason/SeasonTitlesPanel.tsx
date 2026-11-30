import type { CSSProperties } from 'react';

import { TINFO } from '../../../data';
import type { AwardLeague, Player, SeasonTitleRecord } from '../../../engine';
import { TitleIcon } from '../../icons';
import { Card, SectionTitle } from '../../ui';

const AWARD_LEAGUE_LABEL: Record<AwardLeague, string> = {
  central: 'セ・リーグ',
  pacific: 'パ・リーグ',
};

/** The regular season's individual titles, one panel per league. */
export function SeasonTitlesPanel({
  titles,
  players,
  onSelect,
}: {
  titles: SeasonTitleRecord[];
  players: Map<string, Player>;
  onSelect(player: Player): void;
}) {
  return (
    <section aria-label="レギュラーシーズン個人タイトル" className="card postseason-titles">
      <SectionTitle>今季のタイトル</SectionTitle>
      <div className="postseason-titles__grid">
        {(['central', 'pacific'] as const).map((league) => (
          <Card key={league} ariaLabel={`${AWARD_LEAGUE_LABEL[league]}個人タイトル`}>
            <SectionTitle>{AWARD_LEAGUE_LABEL[league]}</SectionTitle>
            <div className="postseason-titles__list">
              {titles
                .filter((record) => record.league === league)
                .map((record) => {
                  const player = players.get(record.playerId);
                  return (
                    <div
                      key={`${record.titleId}:${record.playerId}`}
                      className="postseason-titles__row"
                    >
                      <strong className="postseason-titles__label">
                        <TitleIcon titleId={record.titleId} size={14} />
                        {record.titleLabel}
                      </strong>
                      {player ? (
                        <button
                          type="button"
                          className="roster-player-button"
                          aria-label={`${record.titleLabel} ${record.playerName}の詳細を表示`}
                          onClick={() => onSelect(player)}
                        >
                          {record.playerName}
                        </button>
                      ) : (
                        <span>{record.playerName}</span>
                      )}
                      <span
                        className="postseason-titles__team"
                        style={{ '--team-color': TINFO[record.teamKey].c } as CSSProperties}
                      >
                        {TINFO[record.teamKey].ab} {record.displayValue}
                      </span>
                    </div>
                  );
                })}
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
