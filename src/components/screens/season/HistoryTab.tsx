import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';

import { TINFO } from '../../../data';
import {
  ACHIEVEMENT_KIND_LABEL,
  achievementValueText,
  dedupeAchievements,
  SEASON_HONOR_LABEL,
} from '../../../engine';
import { buildHallOfFamePlaque, buildPennantClinchDocumentary } from '../../../presentation/prose';
import type { AchievementEvent, SeasonHonorRecord, TeamKey } from '../../../engine';
import { useGameState } from '../../../state/gameState';
import {
  buildFranchiseHistory,
  buildHallOfFameCandidates,
  buildRecordWatch,
  HALL_OF_FAME_VOTE,
  latestHallOfFameVoteYear,
  splitHallOfFame,
  type HallOfFameEntry,
  type HistorySource,
} from '../../../state/history';
import type { ChampionRecord } from '../../../state/storage';
import { Button, Card, EmptyState, PageIntro, SectionTitle, teamTextColor } from '../../ui';
import { AllStarHistoryView } from '../../widgets/AllStarHistory';
import { CollectionView } from '../../widgets/CollectionView';
import { DraftReportView } from '../../widgets/DraftReportView';
import { hallSeenKey } from '../../widgets/firstView';
import { HonorsHistoryView } from '../../widgets/HonorsHistoryView';
import { SeasonPaceSections } from '../../widgets/SeasonPaceWatch';
import { TeamCrest } from '../../widgets/TeamCrest';
import { useFirstView } from '../../widgets/useFirstView';

const ACHIEVEMENT_KIND_CLASS: Record<AchievementEvent['kind'], string> = {
  milestone: 'history-achievement__kind--milestone',
  seasonRecord: 'history-achievement__kind--season-record',
  careerRecord: 'history-achievement__kind--career-record',
  feat: 'history-achievement__kind--feat',
};

function ChampionCard({
  record,
  seriesMvp,
}: {
  record: ChampionRecord;
  seriesMvp?: SeasonHonorRecord;
}) {
  const [expanded, setExpanded] = useState(false);
  const champion = TINFO[record.champion];
  return (
    <Card
      ariaLabel={`${record.year}年 優勝 ${champion.n}`}
      style={{ borderLeft: `4px solid ${champion.c}` }}
    >
      <div className="history-champion__header">
        <div className="history-champion__club">
          <TeamCrest teamKey={record.champion} size={38} />
          <div>
            <div className="history-champion__year">{record.year}年 日本一</div>
            <div className="history-champion__name" style={{ color: teamTextColor(champion.c) }}>
              {champion.n}
            </div>
          </div>
        </div>
        {record.record && (
          <div className="history-champion__record">
            {record.record.w}勝{record.record.l}敗{record.record.d}分
          </div>
        )}
      </div>
      {record.runnerUp && (
        <div className="history-champion__runner-up">
          日本シリーズ相手：{TINFO[record.runnerUp].n}
        </div>
      )}
      {seriesMvp && (
        <div className="history-champion__runner-up">
          日本シリーズMVP：{seriesMvp.playerName}（{seriesMvp.summary}）
        </div>
      )}
      {record.interleague && (
        <div className="history-champion__runner-up">
          交流戦優勝：{TINFO[record.interleague.champion].n}（{record.interleague.w}勝
          {record.interleague.l}敗{record.interleague.d}分）
        </div>
      )}
      {record.teamStats && (
        <div className="history-champion__stats">
          <span>打率 {record.teamStats.avg.toFixed(3).replace(/^0/, '')}</span>
          <span>本塁打 {record.teamStats.hr}</span>
          <span>盗塁 {record.teamStats.sb}</span>
          <span>防御率 {record.teamStats.era.toFixed(2)}</span>
          <span>奪三振 {record.teamStats.k}</span>
        </div>
      )}
      {((record.keyBatters?.length ?? 0) > 0 || (record.keyPitchers?.length ?? 0) > 0) && (
        <div className="history-champion__key-players">
          主力：{[...(record.keyBatters ?? []), ...(record.keyPitchers ?? [])].join('、')}
        </div>
      )}
      {record.record && (
        <p className="prose-champion-doc">
          {buildPennantClinchDocumentary({
            year: record.year,
            teamKey: record.champion,
            wins: record.record.w,
            losses: record.record.l,
            draws: record.record.d,
            isJapanSeries: true,
          })}
        </p>
      )}
      {record.lineup && record.lineup.length > 0 && (
        <div className="history-champion__lineup">
          <Button
            onClick={() => setExpanded((current) => !current)}
            color="var(--color-surface-muted)"
            ariaLabel={`${record.year}年優勝時のスタメンを${expanded ? '隠す' : '表示'}`}
          >
            {expanded ? 'スタメンを隠す' : '優勝時のスタメンを表示'}
          </Button>
          {expanded && (
            <ol className="history-champion__lineup-list">
              {record.lineup.map((entry) => (
                <li key={entry.playerId}>
                  {entry.playerName}（{entry.pos}）
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </Card>
  );
}

function AchievementRow({ event }: { event: AchievementEvent }) {
  const info = TINFO[event.teamKey];
  return (
    <div className="history-achievement">
      <strong className={`history-achievement__kind ${ACHIEVEMENT_KIND_CLASS[event.kind]}`}>
        {ACHIEVEMENT_KIND_LABEL[event.kind]}
      </strong>
      <span>
        <span className="history-achievement__team" style={{ color: teamTextColor(info.c) }}>
          {info.ab}
        </span>{' '}
        {event.feat?.pitcherNames?.join('→') ?? event.playerName} ― {event.metricLabel}{' '}
        {achievementValueText(event)}
        {event.previousHolderName && event.previousValue != null && (
          <span className="history-achievement__previous">
            {' '}
            （従来：{event.previousHolderName} {event.previousValue}）
          </span>
        )}
      </span>
      <span className="history-achievement__date">{event.date}</span>
    </div>
  );
}

type HistoryView =
  | 'collection'
  | 'honors'
  | 'franchise'
  | 'hall'
  | 'watch'
  | 'draft'
  | 'champions'
  | 'allStar'
  | 'achievements';

// Nine views in three places: the league's records, its titles and honors, and its clubs and people.
const HISTORY_GROUPS: Array<{
  id: string;
  label: string;
  views: Array<{ id: HistoryView; label: string }>;
}> = [
  {
    id: 'records',
    label: '記録',
    views: [
      { id: 'collection', label: 'コレクション' },
      { id: 'achievements', label: 'メモリアル・新記録' },
      { id: 'watch', label: '記録ウォッチ' },
    ],
  },
  {
    id: 'titles',
    label: '優勝と表彰',
    views: [
      { id: 'champions', label: '日本一の歴史' },
      { id: 'honors', label: '年度別表彰・B9/GG' },
      { id: 'allStar', label: 'オールスター' },
    ],
  },
  {
    id: 'people',
    label: '球団と人',
    views: [
      { id: 'franchise', label: '球団史' },
      { id: 'hall', label: '殿堂' },
      { id: 'draft', label: 'ドラフト答え合わせ' },
    ],
  },
];

const historyGroupOf = (view: HistoryView) =>
  HISTORY_GROUPS.find((group) => group.views.some((entry) => entry.id === view))!;

function PlayerName({ playerId, name }: { playerId: string; name: string }) {
  const game = useGameState();
  const player =
    Object.values(game.teams ?? {})
      .flatMap((team) => [...team.pitchers, ...team.fielders])
      .find((candidate) => candidate.id === playerId) ??
    game.retiredPlayers.find((candidate) => candidate.id === playerId) ??
    game.overseasPlayers.find((candidate) => candidate.id === playerId) ??
    null;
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

function FranchiseView({ source }: { source: HistorySource }) {
  const game = useGameState();
  const [teamKey, setTeamKey] = useState<TeamKey>(game.playerTeam ?? 'giants');
  const history = useMemo(() => buildFranchiseHistory(source, teamKey), [source, teamKey]);
  const info = TINFO[teamKey];
  return (
    <div className="history-franchise">
      <PageIntro
        title="球団史"
        lead="優勝の回数、年度別成績、球団での通算記録、表彰をまとめています。"
        actions={
          <label className="history-franchise__team-select">
            球団
            <select
              aria-label="球団史を表示する球団"
              className="ui-select"
              value={teamKey}
              onChange={(event) => setTeamKey(event.target.value as TeamKey)}
            >
              {(Object.keys(TINFO) as TeamKey[]).map((key) => (
                <option key={key} value={key}>
                  {TINFO[key].n}
                </option>
              ))}
            </select>
          </label>
        }
      />
      <Card ariaLabel={`${info.n}の球団史`} style={{ borderLeft: `4px solid ${info.c}` }}>
        <div className="history-franchise__team-name" style={{ color: teamTextColor(info.c) }}>
          {info.n}
        </div>
        <div className="history-franchise__summary">
          <span>リーグ優勝 {history.pennants}回</span>
          <span>日本一 {history.championships}回</span>
          <span>記録のある年 {history.seasons.length}年</span>
        </div>
      </Card>
      <div className="history-franchise__grid">
        <Card ariaLabel="年度別成績">
          <SectionTitle>年度別成績</SectionTitle>
          {history.seasons.length ? (
            <div className="history-franchise__scroll">
              {history.seasons.map((season) => (
                <div key={season.year} className="history-row">
                  <span>
                    {season.year}年 {season.rank ? `${season.rank}位` : ''}
                    {season.champion ? ' 日本一' : season.runnerUp ? ' 日本シリーズ進出' : ''}
                  </span>
                  <span className="history-row__muted">
                    {season.wins != null
                      ? `${season.wins}勝${season.losses}敗${season.draws}分`
                      : '―'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState>まだ記録がありません。</EmptyState>
          )}
        </Card>
        <Card ariaLabel="球団通算記録">
          <SectionTitle>球団通算記録（在籍中の成績）</SectionTitle>
          {history.leaders.length ? (
            history.leaders.map((leader) => (
              <div key={leader.label} className="history-franchise__leader">
                <div className="history-franchise__leader-label">{leader.label}</div>
                {leader.entries.map((entry, index) => (
                  <div key={entry.playerId} className="history-row">
                    <span>
                      {index + 1}. <PlayerName playerId={entry.playerId} name={entry.playerName} />
                    </span>
                    <span>{entry.value}</span>
                  </div>
                ))}
              </div>
            ))
          ) : (
            <EmptyState>まだ年度別成績がありません。</EmptyState>
          )}
        </Card>
        <Card ariaLabel="球団のMVPとタイトル">
          <SectionTitle>MVP・タイトル</SectionTitle>
          {history.honors.length || history.titles.length ? (
            <div className="history-franchise__scroll">
              {history.honors.map((honor) => (
                <div
                  key={`${honor.honorId}:${honor.year}:${honor.playerId}`}
                  className="history-row"
                >
                  <span>
                    {honor.year} {SEASON_HONOR_LABEL[honor.honorId]}{' '}
                    <PlayerName playerId={honor.playerId} name={honor.playerName} />
                  </span>
                  <span className="history-row__muted">{honor.summary}</span>
                </div>
              ))}
              {history.titles.map((title) => (
                <div
                  key={`${title.year}:${title.titleId}:${title.playerId}`}
                  className="history-row"
                >
                  <span>
                    {title.year} {title.titleLabel}{' '}
                    <PlayerName playerId={title.playerId} name={title.playerName} />
                  </span>
                  <span className="history-row__muted">{title.displayValue}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState>まだ受賞者はいません。</EmptyState>
          )}
        </Card>
      </div>
    </div>
  );
}

/**
 * One member of the hall, hung in the bronze relief frame (honours.css). A member elected in
 * the latest vote is unveiled the first time the card is seen: a slow light runs across the bronze.
 */
function HallInductee({
  entry,
  fresh,
  children,
}: {
  entry: HallOfFameEntry;
  fresh: boolean;
  children: ReactNode;
}) {
  const { worldId } = useGameState();
  const { ref, state } = useFirstView<HTMLElement>(
    fresh && worldId ? hallSeenKey(worldId, entry.playerId) : null,
  );
  return (
    <section
      ref={ref}
      aria-label={`殿堂 ${entry.playerName}`}
      className={`card history-hall__inductee history-hall__inductee--${state}`}
    >
      {children}
    </section>
  );
}

function HallView({ source }: { source: HistorySource }) {
  const lastVoteYear = latestHallOfFameVoteYear(source);
  const { inducted, latestVote, waiting, dropped } = useMemo(
    () => splitHallOfFame(buildHallOfFameCandidates(source), lastVoteYear),
    [source, lastVoteYear],
  );
  const rule = HALL_OF_FAME_VOTE;
  return (
    <section aria-label="殿堂" className="history-view">
      <PageIntro
        className="page-intro--hall-of-fame"
        title="殿堂"
        lead={`引退から${rule.waitYears}年たった冬に記者投票の対象となり、得票率${rule.threshold}%以上で殿堂入りします（投票の対象は最長${rule.ballotYears}年）。候補になるのは、名球会の基準（2000安打・200勝・250セーブ）や400本塁打・2500奪三振に達した選手、三冠王・投手三冠の選手、MVPや沢村賞を2回以上受賞した選手、タイトルとベストナインを重ねた選手です。`}
      />
      {latestVote.length > 0 && (
        <Card ariaLabel={`${lastVoteYear}年の記者投票`} className="history-hall__ballot">
          <SectionTitle>{lastVoteYear}年の記者投票</SectionTitle>
          <ol className="history-hall__votes">
            {latestVote.map(({ candidate, vote }) => (
              <li key={candidate.playerId} className="history-hall__vote">
                <span className="history-hall__vote-name">
                  <PlayerName playerId={candidate.playerId} name={candidate.playerName} />
                </span>
                <span
                  className="history-hall__vote-bar"
                  aria-hidden="true"
                  style={{ '--vote-share': `${vote.percent}%` } as CSSProperties}
                />
                <span className="history-hall__vote-share">{vote.percent.toFixed(1)}%</span>
                <span className="history-hall__vote-note">
                  資格{vote.ballot}年目・
                  {candidate.status === 'inducted'
                    ? '殿堂入り'
                    : candidate.status === 'dropped'
                      ? '今回で対象外'
                      : `残り${rule.ballotYears - vote.ballot}回`}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {inducted.length ? (
        <div className="history-hall__list">
          {inducted.map((entry) => (
            <HallInductee
              key={entry.playerId}
              entry={entry}
              fresh={lastVoteYear !== null && entry.vote?.year === lastVoteYear}
            >
              <div className="history-hall__header">
                <span className="history-hall__name">
                  <PlayerName playerId={entry.playerId} name={entry.playerName} />{' '}
                  {entry.teamKey && (
                    <span
                      className="history-hall__team"
                      style={{ color: teamTextColor(TINFO[entry.teamKey].c) }}
                    >
                      {TINFO[entry.teamKey].ab}
                    </span>
                  )}
                </span>
                <span className="history-hall__retired">
                  {entry.vote
                    ? `${entry.vote.year}年選出・得票率${entry.vote.percent.toFixed(1)}%（資格${entry.vote.ballot}年目）`
                    : '記録以前の名選手'}
                  {entry.retiredYear ? `・${entry.retiredYear}年引退` : ''}
                </span>
              </div>
              <div className="history-hall__career">{entry.careerLine}</div>
              <div className="history-hall__reasons">{entry.reasons.join('・')}</div>
              <blockquote className="prose-hof-plaque">{buildHallOfFamePlaque(entry)}</blockquote>
            </HallInductee>
          ))}
        </div>
      ) : (
        <EmptyState>まだ殿堂入りした選手はいません。</EmptyState>
      )}
      {waiting.length > 0 && (
        <Card ariaLabel="資格取得を待つ候補" className="history-hall__waiting">
          <SectionTitle>資格取得を待つ候補（{waiting.length}人）</SectionTitle>
          <ul className="history-hall__pending">
            {waiting.map((candidate) => (
              <li key={candidate.playerId}>
                <PlayerName playerId={candidate.playerId} name={candidate.playerName} />
                <span className="history-hall__vote-note">
                  {candidate.retiredYear}年引退・{candidate.eligibleYear}年の投票から ／{' '}
                  {candidate.careerLine}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {dropped.length > 0 && (
        <details className="disclosure history-hall__dropped">
          <summary>投票の対象から外れた選手（{dropped.length}人）</summary>
          <ul className="history-hall__pending">
            {dropped.map((candidate) => (
              <li key={candidate.playerId}>
                <PlayerName playerId={candidate.playerId} name={candidate.playerName} />
                <span className="history-hall__vote-note">
                  最高得票率{Math.max(...candidate.votes.map((vote) => vote.percent)).toFixed(1)}%
                  ／ {candidate.careerLine}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function WatchView({ source }: { source: HistorySource }) {
  const entries = useMemo(() => buildRecordWatch(source), [source]);
  return (
    <section aria-label="記録ウォッチ" className="history-view">
      <SeasonPaceSections />
      <PageIntro
        title="通算記録の節目"
        lead="現役選手のうち、通算記録の節目が近い選手です（リーグ通算）。"
      />
      {entries.length ? (
        <Card ariaLabel="節目の近い選手">
          {entries.map((entry) => (
            <div key={`${entry.playerId}:${entry.label}`} className="history-row">
              <span>
                <PlayerName playerId={entry.playerId} name={entry.playerName} />{' '}
                <span
                  className="history-watch__team"
                  style={{ color: teamTextColor(TINFO[entry.teamKey].c) }}
                >
                  {TINFO[entry.teamKey].ab}
                </span>{' '}
                {entry.label}
                {entry.target}まで
              </span>
              <strong>あと{entry.remaining}</strong>
            </div>
          ))}
        </Card>
      ) : (
        <EmptyState>節目が近い選手はいません。</EmptyState>
      )}
    </section>
  );
}

export function HistoryTab() {
  const game = useGameState();
  const [view, setView] = useState<HistoryView>('collection');
  const activeGroup = historyGroupOf(view);
  const champions = [...game.championHistory].sort((first, second) => second.year - first.year);
  const achievements = useMemo(
    () => dedupeAchievements(game.achievementHistory).reverse().slice(0, 200),
    [game.achievementHistory],
  );
  const source: HistorySource = useMemo(
    () => ({
      teams: game.teams,
      retiredPlayers: game.retiredPlayers,
      overseasPlayers: game.overseasPlayers,
      leagueCareerAccumulated: game.leagueCareerAccumulated,
      yearlyStats: game.yearlyStats,
      championHistory: game.championHistory,
      awardHistory: game.awardHistory,
      honorHistory: game.honorHistory,
      narrativeEvents: game.narrativeEvents,
    }),
    [
      game.teams,
      game.retiredPlayers,
      game.overseasPlayers,
      game.leagueCareerAccumulated,
      game.yearlyStats,
      game.championHistory,
      game.awardHistory,
      game.honorHistory,
      game.narrativeEvents,
    ],
  );

  return (
    <div className="history-tab">
      <nav aria-label="歴代記録の分類" className="history-tab__nav history-tab__nav--groups">
        {HISTORY_GROUPS.map((group) => (
          <button
            key={group.id}
            type="button"
            className="history-tab__group"
            aria-pressed={group.id === activeGroup.id}
            onClick={() => setView(group.views[0]!.id)}
          >
            {group.label}
          </button>
        ))}
      </nav>
      <nav aria-label={`${activeGroup.label}の表示切り替え`} className="history-tab__nav">
        {activeGroup.views.map((entry) => (
          <Button
            key={entry.id}
            onClick={() => setView(entry.id)}
            color={view === entry.id ? 'var(--color-accent)' : 'var(--color-surface-muted)'}
            ariaLabel={`${entry.label}を表示`}
          >
            {entry.label}
          </Button>
        ))}
      </nav>
      {view === 'collection' && <CollectionView source={source} />}
      {view === 'honors' && <HonorsHistoryView source={source} />}
      {view === 'franchise' && <FranchiseView source={source} />}
      {view === 'hall' && <HallView source={source} />}
      {view === 'watch' && <WatchView source={source} />}
      {view === 'draft' && <DraftReportView source={source} />}
      {view === 'allStar' && <AllStarHistoryView />}
      {view === 'champions' && (
        <section aria-label="優勝球団の歴史" className="history-view">
          <PageIntro
            title="日本一の歴史"
            lead="歴代の日本一球団と、そのシーズンの成績・主力・優勝時のオーダーです。"
          />
          {champions.length === 0 ? (
            <EmptyState>
              まだ優勝球団の記録がありません。日本シリーズを制覇すると記録されます。
            </EmptyState>
          ) : (
            <div className="history-tab__champions">
              {champions.map((record) => (
                <ChampionCard
                  key={record.year}
                  record={record}
                  seriesMvp={game.honorHistory.find(
                    (honor) => honor.year === record.year && honor.honorId === 'japanSeriesMvp',
                  )}
                />
              ))}
            </div>
          )}
        </section>
      )}
      {view === 'achievements' && (
        <section aria-label="メモリアル・新記録の歴史" className="history-view">
          <PageIntro
            title="メモリアル・新記録"
            lead="通算記録の節目、シーズン最多・リーグ通算最多の更新、ノーヒットノーランなどの快挙です。"
          />
          {achievements.some((event) => event.kind === 'feat') && (
            <p className="history-note">
              快挙の「史上○人目」は、ゲーム開始前の架空のリーグ史（過去20年）に記録された快挙を含めて数えています。
            </p>
          )}
          {achievements.length === 0 ? (
            <EmptyState>まだ達成された記録はありません。</EmptyState>
          ) : (
            <div className="history-tab__achievements">
              {achievements.map((event) => (
                <AchievementRow key={event.id} event={event} />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
