import type { CSSProperties } from 'react';

import { TINFO } from '../../../data';
import type { PostseasonResults } from '../../../engine';
import { seriesRecordText } from '../../../state/postseasonView';

/** The Japan Series champion, right under the header once the postseason is over. */
export function ChampionBanner({ results }: { results: PostseasonResults }) {
  const series = results.japanSeries;
  const champion = series.winner;
  const runnerUp = champion === series.first ? series.second : series.first;
  const info = TINFO[champion];
  return (
    <div className="postseason-champion-wrap">
      <div className="postseason-champion" style={{ '--team-color': info.c } as CSSProperties}>
        <svg
          className="postseason-champion__flag"
          width="46"
          height="52"
          viewBox="0 0 46 52"
          role="img"
          aria-label={`${info.n}が日本一`}
        >
          <path d="M6 2 L6 50 L40 26 Z" stroke="var(--color-bg)" strokeWidth="1.5" />
          <line x1="6" y1="2" x2="6" y2="50" stroke="var(--color-text-faint)" strokeWidth="2" />
        </svg>
        <div>
          <div className="postseason-champion__label">日本一 CHAMPION</div>
          <div className="postseason-champion__name">{info.n}</div>
          <div className="postseason-champion__series">
            日本シリーズ {seriesRecordText(series, champion)}（vs {TINFO[runnerUp].ab}）
          </div>
        </div>
      </div>
    </div>
  );
}
