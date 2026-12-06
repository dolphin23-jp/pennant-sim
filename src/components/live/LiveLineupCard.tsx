import type { CSSProperties } from 'react';

import { FORM_LEVEL_LABEL, type FormLevel } from '../../engine';
import type { Lineups, TeamLineup } from './liveLineups';
import { liveTeam, type LiveGame } from './liveTimeline';

const FORM_MARK: Record<FormLevel, string> = {
  hot: '↑↑',
  good: '↑',
  even: '',
  bad: '↓',
  cold: '↓↓',
};

/** 今日の調子: an arrow after the name for a player who came in hot or cold. */
export function FormMark({ form }: { form?: FormLevel }) {
  if (!form || form === 'even') return null;
  const label = FORM_LEVEL_LABEL[form];
  const tone = form === 'hot' || form === 'good' ? 'up' : 'down';
  return (
    <span
      className={`live-lineups__form live-lineups__form--${tone}`}
      title={`今日の調子：${label}`}
      role="img"
      aria-label={`調子 ${label}`}
    >
      {FORM_MARK[form]}
    </span>
  );
}

const POSITION_TITLE: Record<string, string> = {
  捕: '捕手',
  一: '一塁手',
  二: '二塁手',
  三: '三塁手',
  遊: '遊撃手',
  左: '左翼手',
  中: '中堅手',
  右: '右翼手',
  指: '指名打者',
};

function TeamColumn({
  lineup,
  side,
  teamLabels,
}: {
  lineup: TeamLineup;
  side: 'away' | 'home';
  teamLabels?: LiveGame['teamLabels'];
}) {
  const team = liveTeam({ teamLabels }, lineup.team);
  return (
    <section
      className="live-lineups__team"
      aria-label={`${team.n}のスタメン`}
      style={{ '--team': team.c } as CSSProperties}
    >
      <h3 className="live-lineups__team-name">
        {team.ab}
        <span>{side === 'away' ? '先攻' : '後攻'}</span>
      </h3>
      <ol className="live-lineups__order">
        {lineup.batters.map((batter) => (
          <li key={batter.playerId} className="live-lineups__batter">
            <span className="live-lineups__n">{batter.order}</span>
            <span
              className="live-lineups__pos"
              title={batter.position ? POSITION_TITLE[batter.position] : undefined}
            >
              {batter.position ?? ''}
            </span>
            <span className="live-lineups__who">
              <span className="live-lineups__name">{batter.name}</span>
              <FormMark form={batter.form} />
            </span>
            <span className="live-lineups__avg">{batter.avg ?? '—'}</span>
            <span className="live-lineups__hr">{batter.hr === null ? '' : `${batter.hr}本`}</span>
          </li>
        ))}
      </ol>
      {lineup.starter && (
        <p className="live-lineups__starter">
          <span className="live-lineups__starter-label">先発</span>
          <span className="live-lineups__name">{lineup.starter.name}</span>
          <FormMark form={lineup.starter.form} />
          {lineup.starter.line && (
            <span className="live-lineups__starter-line">{lineup.starter.line}</span>
          )}
        </p>
      )}
    </section>
  );
}

/**
 * Both starting lineups and the starting pitchers before the first pitch (and on request
 * during the game), with each player's season as it stood before the game and the form
 * brought into it (↑ 好調, ↓ 不調). The replay waits here until プレイボール; 「次から省略」
 * goes straight to the first pitch next time.
 */
export function LiveLineupCard({
  lineups,
  teamLabels,
  pregame,
  skip,
  onSkipChange,
  onStart,
}: {
  lineups: Lineups;
  /** 8a: the All-Star teams' names and colours. */
  teamLabels?: LiveGame['teamLabels'];
  /** Before the first pitch: the button starts the game rather than going back to it. */
  pregame: boolean;
  skip: boolean;
  onSkipChange(skip: boolean): void;
  onStart(): void;
}) {
  return (
    <div className="live-lineups" role="region" aria-labelledby="live-lineups-title">
      <div className="live-lineups__header">
        <h2 id="live-lineups-title" className="live-lineups__title">
          スタメン
        </h2>
        <span className="live-lineups__note">
          打率・本塁打・先発の成績は試合前のもの。↑は好調、↓は不調
        </span>
      </div>
      <div className="live-lineups__teams">
        <TeamColumn lineup={lineups.away} side="away" teamLabels={teamLabels} />
        <TeamColumn lineup={lineups.home} side="home" teamLabels={teamLabels} />
      </div>
      <div className="live-lineups__footer">
        <label className="live-lineups__skip">
          <input
            type="checkbox"
            checked={skip}
            onChange={(event) => onSkipChange(event.target.checked)}
          />
          次から省略する
        </label>
        <button type="button" className="live__button live__button--primary" onClick={onStart}>
          {pregame ? 'プレイボール' : '試合に戻る'}
        </button>
      </div>
    </div>
  );
}
