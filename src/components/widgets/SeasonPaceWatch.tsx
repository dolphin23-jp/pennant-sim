import { TINFO } from '../../data';
import type { TeamKey } from '../../engine';
import { useGameState } from '../../state/gameState';
import {
  crownCategoriesText,
  PACE_MIN_TEAM_GAMES,
  PACE_SHARE,
  paceText,
} from '../../state/recordPace';
import { Card, EmptyState, SectionTitle, teamTextColor } from '../ui';
import { useSeasonPace } from './useSeasonPace';

export function TeamAbbreviation({ teamKey }: { teamKey: TeamKey }) {
  const info = TINFO[teamKey];
  return (
    <span className="record-pace__team" style={{ color: teamTextColor(info.c) }}>
      {info.ab}
    </span>
  );
}

export function PacePlayer({ playerId, name }: { playerId: string; name: string }) {
  const game = useGameState();
  const player = Object.values(game.teams ?? {})
    .flatMap((team) => [...team.pitchers, ...team.fielders])
    .find((candidate) => candidate.id === playerId);
  if (!player) return <strong>{name}</strong>;
  return (
    <button
      type="button"
      className="roster-player-button"
      onClick={() => game.selectPlayer(player)}
    >
      {name}
    </button>
  );
}

/** 記録ウォッチ's in-season sections: シーズン記録ペース and 三冠王争い. */
export function SeasonPaceSections() {
  const { pace, crowns } = useSeasonPace();
  return (
    <>
      <section aria-label="シーズン記録ペース" className="record-pace">
        <SectionTitle>シーズン記録ペース</SectionTitle>
        <p className="history-note">
          {PACE_MIN_TEAM_GAMES}
          試合消化から、143試合に換算したペースがシーズン最多記録の{Math.round(PACE_SHARE * 10)}
          割に届いた選手です。打率と防御率は、規定到達者のうち歴代最高に迫る選手だけを載せます。
        </p>
        {pace.length ? (
          <Card ariaLabel="記録ペースの選手">
            {pace.slice(0, 12).map((entry) => (
              <div
                key={`${entry.playerId}:${entry.metric}`}
                className="history-row record-pace__row"
              >
                <span>
                  <PacePlayer playerId={entry.playerId} name={entry.playerName} />{' '}
                  <TeamAbbreviation teamKey={entry.teamKey} /> {paceText(entry)}
                </span>
                <span className="history-row__muted">
                  {entry.rate ? '最高' : '最多'} {entry.recordText}（{entry.record.holderName}{' '}
                  {entry.record.year}年）
                </span>
              </div>
            ))}
          </Card>
        ) : (
          <EmptyState>シーズン最多記録のペースで進んでいる選手はいません。</EmptyState>
        )}
      </section>
      <section aria-label="三冠王争い" className="record-pace">
        <SectionTitle>三冠王争い</SectionTitle>
        <p className="history-note">
          三冠王（打率・本塁打・打点）と投手三冠（勝利・防御率・奪三振）の2部門で1位、残る1部門でも3位以内の選手です。
        </p>
        {crowns.length ? (
          <Card ariaLabel="三冠王争いの選手">
            {crowns.map((entry) => (
              <div
                key={`${entry.crown}:${entry.playerId}`}
                className="history-row record-pace__row"
              >
                <span>
                  <span className="record-pace__crown">{entry.crown}</span>{' '}
                  <PacePlayer playerId={entry.playerId} name={entry.playerName} />{' '}
                  <TeamAbbreviation teamKey={entry.teamKey} />
                </span>
                <span className="history-row__muted">{crownCategoriesText(entry)}</span>
              </div>
            ))}
          </Card>
        ) : (
          <EmptyState>三冠を争っている選手はいません。</EmptyState>
        )}
      </section>
    </>
  );
}
