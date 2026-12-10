import { useMemo, useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import { formatWar, managerTenures, type Player, type TeamKey } from '../../engine';
import { buildDreamNineCaption, buildRetiredNumberPlaque } from '../../presentation/prose';
import {
  BADGE_CATEGORY_LABEL,
  buildCollectionBadges,
  buildDreamNine,
  type BadgeCategory,
} from '../../state/collection';
import { useGameState } from '../../state/gameState';
import type { HistorySource } from '../../state/history';
import { Card, EmptyState, PageIntro, SectionTitle, SegmentedControl, teamTextColor } from '../ui';
import { medalArtSrc } from './medalArt';
import { PlayerPortrait } from './PlayerPortrait';
import { TeamCrest } from './TeamCrest';

type CategoryFilter = 'all' | BadgeCategory;

const CATEGORY_OPTIONS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'すべて' },
  { id: 'team', label: '球団栄誉' },
  { id: 'batting', label: '打撃・守備' },
  { id: 'pitching', label: '投手・快挙' },
  { id: 'legend', label: '名球会・育成' },
  { id: 'challenge', label: '挑戦' },
];

export function CollectionView({ source }: { source: HistorySource }) {
  const game = useGameState();
  const ownTeam = game.playerTeam ?? 'giants';
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [dreamTeamKey, setDreamTeamKey] = useState<TeamKey>(ownTeam);

  const startYear = useMemo(() => {
    const firstManaged = game.manager.history[0]?.year;
    return firstManaged
      ? Math.min(firstManaged, game.season.year)
      : Math.min(2026, game.season.year);
  }, [game.manager.history, game.season.year]);

  const badges = useMemo(
    () =>
      buildCollectionBadges({
        playerTeam: ownTeam,
        currentYear: game.season.year,
        startYear,
        tenures: managerTenures(game.manager, ownTeam, startYear),
        managerHistory: game.manager.history,
        midTermHistory: game.manager.midTermHistory,
        teams: game.teams,
        retiredPlayers: game.retiredPlayers,
        overseasPlayers: game.overseasPlayers,
        currentAccumulated: game.accumulated,
        leagueCareerAccumulated: game.leagueCareerAccumulated,
        yearlyStats: game.yearlyStats,
        championHistory: game.championHistory,
        awardHistory: game.awardHistory,
        honorHistory: game.honorHistory,
        achievementHistory: game.achievementHistory,
        historySource: source,
      }),
    [
      ownTeam,
      game.season.year,
      startYear,
      game.manager,
      game.teams,
      game.retiredPlayers,
      game.overseasPlayers,
      game.accumulated,
      game.leagueCareerAccumulated,
      game.yearlyStats,
      game.championHistory,
      game.awardHistory,
      game.honorHistory,
      game.achievementHistory,
      source,
    ],
  );

  const unlockedCount = badges.filter((b) => b.unlocked).length;
  const pct = Math.round((unlockedCount / badges.length) * 100);
  const shownBadges = category === 'all' ? badges : badges.filter((b) => b.category === category);

  const playerLookup = useMemo(() => {
    const map = new Map<string, Player>();
    if (game.teams) {
      for (const team of Object.values(game.teams)) {
        for (const p of [...team.fielders, ...team.pitchers]) map.set(p.id, p);
      }
    }
    for (const p of [...game.retiredPlayers, ...game.overseasPlayers]) {
      if (!map.has(p.id)) map.set(p.id, p);
    }
    return map;
  }, [game.teams, game.retiredPlayers, game.overseasPlayers]);

  const dreamNine = useMemo(
    () =>
      buildDreamNine(
        game.yearlyStats,
        game.teams,
        dreamTeamKey === game.playerTeam ? game.accumulated : game.leagueAccumulated,
        dreamTeamKey,
        game.season.year,
      ),
    [
      game.yearlyStats,
      game.teams,
      game.playerTeam,
      game.accumulated,
      game.leagueAccumulated,
      dreamTeamKey,
      game.season.year,
    ],
  );

  const dreamClub = TINFO[dreamTeamKey];
  const clubRetiredJerseys = useMemo(
    () =>
      game.retiredNumbers
        .filter((r) => r.teamKey === dreamTeamKey)
        .sort((a, b) => a.number - b.number),
    [game.retiredNumbers, dreamTeamKey],
  );

  return (
    <section aria-label="コレクション・歴代ベストナイン" className="history-view stack">
      <PageIntro
        className="page-intro--hall-of-fame"
        title="コレクション・勲章図鑑"
        lead={`監督就任以降の球団栄誉・大記録・WAR/UZRハイライト・育成実績の勲章コレクションと、球団別の歴代通算WARドリームナイン・永久欠番レリーフです。`}
      >
        <div className="collection-progress" aria-label="勲章コンプリート率">
          <div className="collection-progress__head">
            <strong>
              獲得勲章 {unlockedCount} / {badges.length}
            </strong>
            <span>達成率 {pct}%</span>
          </div>
          <div className="collection-progress__bar" aria-hidden="true">
            <div className="collection-progress__fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </PageIntro>

      {/* 1. Trophy & Feat Badges */}
      <Card ariaLabel="監督・球団勲章一覧">
        <div className="collection-badges__header">
          <SectionTitle>{TINFO[ownTeam].n} 勲章コレクション</SectionTitle>
          <SegmentedControl<CategoryFilter>
            ariaLabel="勲章カテゴリ絞り込み"
            value={category}
            onChange={setCategory}
            options={CATEGORY_OPTIONS}
          />
        </div>
        <div className="collection-grid">
          {shownBadges.map((badge) => (
            <article
              key={badge.id}
              className={`collection-badge collection-badge--${badge.rarity}${badge.unlocked ? ' collection-badge--unlocked' : ' collection-badge--locked'}`}
            >
              <div className="collection-badge__top">
                <span className="collection-badge__cat">
                  {BADGE_CATEGORY_LABEL[badge.category]}
                </span>
                <span className="collection-badge__status">
                  {badge.unlocked
                    ? badge.unlockedYear
                      ? `${badge.unlockedYear}年達成`
                      : '達成済'
                    : '未達成'}
                </span>
              </div>
              <div className="collection-badge__title">
                <span className="collection-badge__medal" aria-hidden="true">
                  <img src={medalArtSrc(badge.category)} alt="" loading="lazy" decoding="async" />
                  {!badge.unlocked && <span className="collection-badge__lock">🔒</span>}
                </span>
                <strong>{badge.title}</strong>
              </div>
              <p className="collection-badge__cond">{badge.condition}</p>
              {badge.unlocked && badge.unlockedBy && (
                <div className="collection-badge__holder">{badge.unlockedBy}</div>
              )}
            </article>
          ))}
        </div>
      </Card>

      {/* 2. All-Time Franchise Dream Nine by Career WAR */}
      <Card ariaLabel={`${dreamClub.n} 歴代ドリームナイン`}>
        <div className="collection-dream__header">
          <div className="collection-dream__title-row">
            <TeamCrest teamKey={dreamTeamKey} size={36} />
            <div>
              <SectionTitle>球団別・歴代ドリームナイン（在籍通算WAR順）</SectionTitle>
              <p className="collection-dream__note">
                当該球団での在籍シーズンに積み上げた通算WAR（打撃・走塁・UZR・投球FIP）から各ポジションの歴代最高選手を選出します。
              </p>
            </div>
          </div>
          <label className="ui-field collection-dream__select">
            球団選択
            <select
              aria-label="ドリームナインを表示する球団"
              className="ui-select"
              value={dreamTeamKey}
              onChange={(event) => setDreamTeamKey(event.target.value as TeamKey)}
            >
              {(Object.keys(TINFO) as TeamKey[]).map((key) => (
                <option key={key} value={key}>
                  {TINFO[key].n}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="dream-nine-grid">
          {dreamNine.map((member) => {
            const player = playerLookup.get(member.playerId);
            return (
              <article
                key={`${member.slotLabel}:${member.playerId}`}
                className="dream-card"
                style={{ '--team-color': dreamClub.c } as CSSProperties}
              >
                <div className="dream-card__slot">
                  <span style={{ color: teamTextColor(dreamClub.c) }}>{member.slotLabel}</span>
                  <span className="dream-card__years">
                    {member.firstYear === member.lastYear
                      ? `${member.firstYear}年`
                      : `${member.firstYear}–${member.lastYear}`}{' '}
                    ({member.seasons}季{member.isActiveOnClub ? '・現所属' : ''})
                  </span>
                </div>
                <div className="dream-card__main">
                  {player ? (
                    <PlayerPortrait player={player} teamKey={dreamTeamKey} size={54} />
                  ) : (
                    <TeamCrest teamKey={dreamTeamKey} size={42} />
                  )}
                  <div className="dream-card__info">
                    {player ? (
                      <button
                        type="button"
                        className="roster-player-button dream-card__name"
                        onClick={() => game.selectPlayer(player)}
                      >
                        {member.playerName}
                      </button>
                    ) : (
                      <strong className="dream-card__name">{member.playerName}</strong>
                    )}
                    <div className="dream-card__war">
                      <span className="dream-card__war-chip">
                        在籍WAR <strong>{formatWar(member.war)}</strong>
                      </span>
                      <span className="dream-card__submetric">
                        {member.subMetricLabel} {member.subMetricValue}
                      </span>
                    </div>
                    <div className="dream-card__stats">{member.statSummary}</div>
                  </div>
                </div>
                <p className="prose-dream-caption">{buildDreamNineCaption(member, dreamClub.ab)}</p>
              </article>
            );
          })}
        </div>
      </Card>

      {/* 3. Retired Jersey Numbers Relief Plaque Gallery (#9) */}
      <Card ariaLabel={`${dreamClub.n} 永久欠番レリーフ`}>
        <SectionTitle>{dreamClub.n} 永久欠番レリーフ棚</SectionTitle>
        {clubRetiredJerseys.length > 0 ? (
          <div className="retired-jerseys-grid">
            {clubRetiredJerseys.map((rec) => {
              const pObj = playerLookup.get(rec.playerId);
              return (
                <div key={`${rec.teamKey}:${rec.number}`} className="retired-jersey-plaque">
                  <div className="retired-jersey-plaque__num">#{rec.number}</div>
                  <div className="retired-jersey-plaque__info">
                    {pObj ? (
                      <button
                        type="button"
                        className="roster-player-button"
                        onClick={() => game.selectPlayer(pObj)}
                      >
                        {rec.playerName}
                      </button>
                    ) : (
                      <strong>{rec.playerName}</strong>
                    )}
                    <span className="retired-jersey-plaque__meta">
                      {rec.honoredYear}年制定 ・ {rec.reason}
                    </span>
                    <p className="retired-jersey-plaque__prose">{buildRetiredNumberPlaque(rec)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState>
            {dreamClub.n}
            にはまだ永久欠番が制定されていません。球団情報タブやオフの引退管理から功労者（2000安打・400本塁打・180勝・250S・通算WAR35以上など）の背番号を顕彰できます。
          </EmptyState>
        )}
      </Card>
    </section>
  );
}
