import { useMemo, useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import {
  SEASON_HONOR_LABEL,
  type AwardLeague,
  type Player,
  type SeasonHonorId,
  type SeasonHonorRecord,
} from '../../engine';
import { describeHonorSelectionReason } from '../../presentation/prose';
import { useGameState } from '../../state/gameState';
import type { HistorySource } from '../../state/history';
import { Card, EmptyState, PageIntro, SectionTitle, teamTextColor } from '../ui';

const LEAGUE_LABEL: Record<AwardLeague, string> = {
  central: 'セ・リーグ',
  pacific: 'パ・リーグ',
};

const MAJOR_IDS: readonly SeasonHonorId[] = [
  'mvp',
  'rookieOfYear',
  'sawamura',
  'tripleCrown',
  'pitchingTripleCrown',
  'climaxMvp',
];

const POSITION_ORDER = [
  '投手',
  '捕手',
  '一塁手',
  '二塁手',
  '三塁手',
  '遊撃手',
  '外野手',
  '指名打者',
];

function sortByPosition(records: SeasonHonorRecord[]): SeasonHonorRecord[] {
  return [...records].sort((a, b) => {
    const ai = POSITION_ORDER.indexOf(a.position ?? '');
    const bi = POSITION_ORDER.indexOf(b.position ?? '');
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
}

export function HonorsHistoryView({ source }: { source: HistorySource }) {
  const game = useGameState();
  const years = useMemo(() => {
    const set = new Set<number>();
    for (const h of source.honorHistory) set.add(h.year);
    for (const t of source.awardHistory) set.add(t.year);
    return [...set].sort((a, b) => b - a);
  }, [source.honorHistory, source.awardHistory]);

  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const activeYear =
    selectedYear !== null && years.includes(selectedYear) ? selectedYear : (years[0] ?? null);

  const playerLookup = useMemo(() => {
    const map = new Map<string, Player>();
    for (const club of Object.values(game.teams ?? {})) {
      for (const p of [...club.pitchers, ...club.fielders]) map.set(p.id, p);
    }
    for (const p of game.retiredPlayers) map.set(p.id, p);
    for (const p of game.overseasPlayers) map.set(p.id, p);
    return map;
  }, [game.teams, game.retiredPlayers, game.overseasPlayers]);

  const renderName = (playerId: string, name: string) => {
    const player = playerLookup.get(playerId);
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
  };

  if (activeYear === null) {
    return (
      <section
        aria-label="年度別表彰・ベストナイン・ゴールデングラブ賞"
        className="history-view honors-history"
      >
        <PageIntro
          title="年度別表彰・ベストナイン・GG"
          lead="各シーズンのMVP・新人王・沢村賞・ベストナイン（B9）・ゴールデングラブ賞（GG）を年ごとに振り返ります。"
        />
        <EmptyState>
          まだシーズン表彰の記録がありません。シーズン終了後に受賞者が記録されます。
        </EmptyState>
      </section>
    );
  }

  const yearHonors = source.honorHistory.filter((h) => h.year === activeYear);
  const yearTitles = source.awardHistory.filter((t) => t.year === activeYear);
  const jsMvp = yearHonors.find((h) => h.honorId === 'japanSeriesMvp');
  const championRec = source.championHistory.find((c) => c.year === activeYear);
  const sawamuraVacant = Boolean(championRec?.vacantHonors?.includes('sawamura'));

  return (
    <section
      aria-label="年度別表彰・ベストナイン・ゴールデングラブ賞"
      className="history-view honors-history"
    >
      <PageIntro
        title="年度別表彰・ベストナイン・GG"
        lead="各年度のMVP・新人王・沢村賞、ポジション別のベストナインとゴールデングラブ賞、個人タイトルを一覧できます。"
        actions={
          <label className="history-franchise__team-select">
            年度
            <select
              aria-label="表彰を表示する年度を選択"
              className="ui-select"
              value={activeYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}年
                </option>
              ))}
            </select>
          </label>
        }
      />

      {(jsMvp || sawamuraVacant) && (
        <Card className="honors-history__banner">
          {jsMvp && (
            <div className="honors-history__js-mvp">
              <span className="honors-history__badge honors-history__badge--gold">
                {SEASON_HONOR_LABEL.japanSeriesMvp}
              </span>
              <span
                className="honors-history__club"
                style={{ color: teamTextColor(TINFO[jsMvp.teamKey].c) }}
              >
                {TINFO[jsMvp.teamKey].n}
              </span>
              {renderName(jsMvp.playerId, jsMvp.playerName)}
              <span className="honors-history__summary">{jsMvp.summary}</span>
            </div>
          )}
          {sawamuraVacant && (
            <div className="honors-history__vacant">
              {activeYear}年 沢村賞：該当者なし（選考基準到達者不在）
            </div>
          )}
        </Card>
      )}

      <div className="honors-history__leagues">
        {(['central', 'pacific'] as const).map((league) => {
          const lHonors = yearHonors.filter((h) => h.league === league);
          const lTitles = yearTitles.filter((t) => t.league === league);
          const majors = MAJOR_IDS.flatMap((id) => lHonors.filter((h) => h.honorId === id));
          const bestNine = sortByPosition(lHonors.filter((h) => h.honorId === 'bestNine'));
          const goldenGlove = sortByPosition(lHonors.filter((h) => h.honorId === 'goldenGlove'));

          return (
            <Card
              key={league}
              ariaLabel={`${activeYear}年 ${LEAGUE_LABEL[league]}表彰`}
              className="honors-history__league-card"
            >
              <SectionTitle>
                {activeYear}年 {LEAGUE_LABEL[league]}
              </SectionTitle>

              <div className="honors-history__section">
                <h3 className="honors-history__subhead">主要表彰</h3>
                {majors.length ? (
                  <div className="honors-history__rows">
                    {majors.map((honor) => (
                      <div
                        key={`${honor.honorId}:${honor.playerId}`}
                        className="honors-history__row honors-history__row--prose"
                      >
                        <div className="honors-history__row-main">
                          <span className="honors-history__badge">
                            {SEASON_HONOR_LABEL[honor.honorId]}
                          </span>
                          <span
                            className="honors-history__club"
                            style={{ color: teamTextColor(TINFO[honor.teamKey].c) }}
                          >
                            {TINFO[honor.teamKey].ab}
                          </span>
                          {renderName(honor.playerId, honor.playerName)}
                          <span className="honors-history__summary">{honor.summary}</span>
                        </div>
                        <div className="prose-honor-reason">
                          {describeHonorSelectionReason(honor)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="honors-history__empty">該当記録なし</div>
                )}
              </div>

              <div className="honors-history__section">
                <h3 className="honors-history__subhead">ベストナイン（B9）</h3>
                {bestNine.length ? (
                  <div className="honors-history__rows">
                    {bestNine.map((item, idx) => (
                      <div
                        key={`b9:${item.position ?? idx}:${item.playerId}`}
                        className="honors-history__row honors-history__row--prose"
                        style={{ '--team-color': TINFO[item.teamKey].c } as CSSProperties}
                      >
                        <div className="honors-history__row-main">
                          <span className="honors-history__pos">{item.position ?? '-'}</span>
                          <span
                            className="honors-history__club"
                            style={{ color: teamTextColor(TINFO[item.teamKey].c) }}
                          >
                            {TINFO[item.teamKey].ab}
                          </span>
                          {renderName(item.playerId, item.playerName)}
                          <span className="honors-history__summary">{item.summary}</span>
                        </div>
                        <div className="prose-honor-reason">
                          {describeHonorSelectionReason(item)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="honors-history__empty">
                    この年度のベストナイン記録はありません
                  </div>
                )}
              </div>

              <div className="honors-history__section">
                <h3 className="honors-history__subhead">ゴールデングラブ賞（GG）</h3>
                {goldenGlove.length ? (
                  <div className="honors-history__rows">
                    {goldenGlove.map((item, idx) => (
                      <div
                        key={`gg:${item.position ?? idx}:${item.playerId}`}
                        className="honors-history__row honors-history__row--prose"
                      >
                        <div className="honors-history__row-main">
                          <span className="honors-history__pos">{item.position ?? '-'}</span>
                          <span
                            className="honors-history__club"
                            style={{ color: teamTextColor(TINFO[item.teamKey].c) }}
                          >
                            {TINFO[item.teamKey].ab}
                          </span>
                          {renderName(item.playerId, item.playerName)}
                          <span className="honors-history__summary">{item.summary}</span>
                        </div>
                        <div className="prose-honor-reason">
                          {describeHonorSelectionReason(item)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="honors-history__empty">
                    この年度のゴールデングラブ賞記録はありません
                  </div>
                )}
              </div>

              {lTitles.length > 0 && (
                <div className="honors-history__section">
                  <h3 className="honors-history__subhead">個人タイトル</h3>
                  <div className="honors-history__rows">
                    {lTitles.map((title) => (
                      <div
                        key={`${title.titleId}:${title.playerId}`}
                        className="honors-history__row"
                      >
                        <span className="honors-history__pos">{title.titleLabel}</span>
                        <span
                          className="honors-history__club"
                          style={{ color: teamTextColor(TINFO[title.teamKey].c) }}
                        >
                          {TINFO[title.teamKey].ab}
                        </span>
                        {renderName(title.playerId, title.playerName)}
                        <span className="honors-history__summary">{title.displayValue}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
