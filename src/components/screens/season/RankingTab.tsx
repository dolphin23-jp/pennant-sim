import { useState, type ReactNode } from 'react';

import { CENTRAL, PACIFIC, TINFO } from '../../../data';
import {
  batterWar,
  fieldingContextFromPlayer,
  fip,
  formatSignedRuns,
  formatWar,
  holdPoints,
  ops,
  pitcherWar,
  popularityLabel,
  popularityOf,
  qualifiesForRate,
  uzr,
  wrcPlus,
} from '../../../engine';
import type { Player, PlayerStats, TeamKey, Teams } from '../../../engine';
import { useGameState } from '../../../state/gameState';
import {
  Card,
  EmptyState,
  PageIntro,
  SectionTitle,
  SegmentedControl,
  teamTextColor,
} from '../../ui';
import { ownTeamRowProps } from '../../tableRows';
import { PHONE_TABLE_QUERY, useMediaQuery } from '../../widgets/useMediaQuery';
import { HistoricalRankings } from './HistoricalRankings';

/** Rows of each title ranking a phone shows before 「10位まで見る」. */
const PHONE_RANKING_ROWS = 5;

type League = 'central' | 'pacific';

const LEAGUE_TEAMS: Record<League, readonly TeamKey[]> = {
  central: CENTRAL,
  pacific: PACIFIC,
};
const LEAGUE_LABEL: Record<League, string> = {
  central: 'セ・リーグ',
  pacific: 'パ・リーグ',
};

function leagueOf(teamKey: TeamKey): League {
  return (CENTRAL as readonly TeamKey[]).includes(teamKey) ? 'central' : 'pacific';
}

interface RankingDefinition {
  id: string;
  label: string;
  kind: 'bat' | 'pit';
  rate: boolean;
  direction: 'asc' | 'desc';
  value(stats: PlayerStats, player: Player): number | null;
  format(value: number): string;
}

interface RankingEntry {
  player: Player;
  teamKey: TeamKey;
  value: number;
}

const integerText = (value: number): string => String(Math.round(value));
const rateText = (value: number): string => value.toFixed(3).replace(/^0/, '');
const eraText = (value: number): string => value.toFixed(2);

const BATTER_RANKINGS: RankingDefinition[] = [
  {
    id: 'batter-war',
    label: 'WAR（野手総合）',
    kind: 'bat',
    rate: false,
    direction: 'desc',
    value: (stats, player) =>
      stats.type === 'bat' && (stats.pa > 0 || stats.g > 0)
        ? batterWar(stats, fieldingContextFromPlayer(player))
        : null,
    format: (v) => formatWar(v),
  },
  {
    id: 'average',
    label: '打率',
    kind: 'bat',
    rate: true,
    direction: 'desc',
    value: (stats) => (stats.type === 'bat' && stats.ab > 0 ? stats.h / stats.ab : null),
    format: rateText,
  },
  {
    id: 'home-runs',
    label: '本塁打',
    kind: 'bat',
    rate: false,
    direction: 'desc',
    value: (stats) => (stats.type === 'bat' ? stats.hr : null),
    format: integerText,
  },
  {
    id: 'runs-batted-in',
    label: '打点',
    kind: 'bat',
    rate: false,
    direction: 'desc',
    value: (stats) => (stats.type === 'bat' ? stats.rbi : null),
    format: integerText,
  },
  {
    id: 'stolen-bases',
    label: '盗塁',
    kind: 'bat',
    rate: false,
    direction: 'desc',
    value: (stats) => (stats.type === 'bat' ? stats.sb : null),
    format: integerText,
  },
  {
    id: 'ops',
    label: 'OPS',
    kind: 'bat',
    rate: true,
    direction: 'desc',
    value: (stats) => (stats.type === 'bat' ? ops(stats) : null),
    format: rateText,
  },
  {
    id: 'wrc-plus',
    label: 'wRC+',
    kind: 'bat',
    rate: true,
    direction: 'desc',
    value: (stats) => (stats.type === 'bat' ? wrcPlus(stats) : null),
    format: integerText,
  },
  {
    id: 'uzr',
    label: 'UZR（守備貢献）',
    kind: 'bat',
    rate: false,
    direction: 'desc',
    value: (stats, player) =>
      stats.type === 'bat' && stats.g > 0 ? uzr(stats, fieldingContextFromPlayer(player)) : null,
    format: (v) => formatSignedRuns(v),
  },
];

const PITCHER_RANKINGS: RankingDefinition[] = [
  {
    id: 'pitcher-war',
    label: 'WAR（投手総合）',
    kind: 'pit',
    rate: false,
    direction: 'desc',
    value: (stats) => (stats.type === 'pit' && stats.ip3 > 0 ? pitcherWar(stats) : null),
    format: (v) => formatWar(v),
  },
  {
    id: 'era',
    label: '防御率',
    kind: 'pit',
    rate: true,
    direction: 'asc',
    value: (stats) => (stats.type === 'pit' && stats.ip3 > 0 ? (stats.er * 27) / stats.ip3 : null),
    format: eraText,
  },
  {
    id: 'fip',
    label: 'FIP',
    kind: 'pit',
    rate: true,
    direction: 'asc',
    value: (stats) => (stats.type === 'pit' ? fip(stats) : null),
    format: eraText,
  },
  {
    id: 'wins',
    label: '勝利',
    kind: 'pit',
    rate: false,
    direction: 'desc',
    value: (stats) => (stats.type === 'pit' ? stats.w : null),
    format: integerText,
  },
  {
    id: 'strikeouts',
    label: '奪三振',
    kind: 'pit',
    rate: false,
    direction: 'desc',
    value: (stats) => (stats.type === 'pit' ? stats.k : null),
    format: integerText,
  },
  {
    id: 'saves',
    label: 'セーブ',
    kind: 'pit',
    rate: false,
    direction: 'desc',
    value: (stats) => (stats.type === 'pit' ? stats.sv : null),
    format: integerText,
  },
  {
    id: 'holds',
    label: 'ホールドポイント (HP)',
    kind: 'pit',
    rate: false,
    direction: 'desc',
    value: (stats) => (stats.type === 'pit' ? holdPoints(stats) : null),
    format: integerText,
  },
];

const teamKeySet = new Set<string>(Object.keys(TINFO));

function teamKeyFor(player: Player): TeamKey | null {
  const candidate = String(player.tk);
  return teamKeySet.has(candidate) ? (candidate as TeamKey) : null;
}

function RankingCard({
  definition,
  players,
  playerTeam,
  gamesByTeam,
  statsByPlayer,
  onSelect,
}: {
  definition: RankingDefinition;
  players: Player[];
  playerTeam: TeamKey;
  gamesByTeam: Record<TeamKey, number>;
  statsByPlayer: Record<string, PlayerStats>;
  onSelect(player: Player): void;
}) {
  const phone = useMediaQuery(PHONE_TABLE_QUERY);
  const [expanded, setExpanded] = useState(false);
  const entries = players
    .map<RankingEntry | null>((player) => {
      const stats = statsByPlayer[player.id];
      const teamKey = teamKeyFor(player);
      if (!stats || !teamKey || stats.type !== definition.kind) return null;
      if (definition.rate && !qualifiesForRate(stats, gamesByTeam[teamKey])) return null;
      const value = definition.value(stats, player);
      return value === null ? null : { player, teamKey, value };
    })
    .filter((entry): entry is RankingEntry => entry !== null)
    .sort((first, second) => {
      const difference = first.value - second.value;
      if (difference !== 0) return definition.direction === 'asc' ? difference : -difference;
      return first.player.name.localeCompare(second.player.name, 'ja');
    });

  const top10 = entries.slice(0, 10);
  // Phones list the top five of each title; the rest of the ten open on request.
  const shown = phone && !expanded ? top10.slice(0, PHONE_RANKING_ROWS) : top10;
  const ownTeamEntries = entries
    .map((entry, leagueIndex) => ({ entry, leagueRank: leagueIndex + 1 }))
    .filter(({ entry }) => entry.teamKey === playerTeam)
    .slice(0, 3);

  return (
    <Card ariaLabel={`${definition.label}ランキング`} className="ranking-card">
      <SectionTitle>{definition.label}</SectionTitle>
      {!top10.length ? (
        <EmptyState>
          {definition.rate ? '規定に達した選手がまだいません。' : '記録した選手がまだいません。'}
        </EmptyState>
      ) : (
        <table
          className="data-table ranking-card__table"
          aria-label={`${definition.label}上位10選手`}
        >
          <thead>
            <tr>
              <th scope="col">順</th>
              <th scope="col" className="ranking-card__name-head">
                選手
              </th>
              <th scope="col">記録</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((entry, index) => (
              <tr
                key={entry.player.id}
                {...ownTeamRowProps(entry.teamKey === playerTeam, TINFO[playerTeam].c)}
              >
                <td className="ranking-card__rank">{index + 1}</td>
                <th scope="row" className="ranking-card__player">
                  <button
                    className="roster-player-button"
                    type="button"
                    aria-label={`${entry.player.name}の詳細を表示`}
                    onClick={() => onSelect(entry.player)}
                  >
                    {entry.player.name}
                  </button>
                  <span
                    className="ranking-card__team"
                    style={{ color: teamTextColor(TINFO[entry.teamKey].c) }}
                  >
                    {TINFO[entry.teamKey].ab}
                  </span>
                </th>
                <td className={`ranking-card__value${index === 0 ? ' rank-leader-value' : ''}`}>
                  {definition.format(entry.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {phone && top10.length > PHONE_RANKING_ROWS && (
        <button
          type="button"
          className="ranking-card__more"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? `${PHONE_RANKING_ROWS}位までに戻す` : `${top10.length}位まで見る`}
        </button>
      )}
      <div className="ranking-card__own">
        <div className="ranking-card__own-title">自球団内順位</div>
        {!ownTeamEntries.length ? (
          <div className="ranking-card__own-row">対象選手なし</div>
        ) : (
          ownTeamEntries.map(({ entry, leagueRank }, teamIndex) => (
            <div key={entry.player.id} className="ranking-card__own-row">
              <button
                type="button"
                className="roster-player-button"
                aria-label={`${entry.player.name}の詳細を表示`}
                onClick={() => onSelect(entry.player)}
              >
                {teamIndex + 1}位 {entry.player.name}
              </button>
              <span>
                リーグ{leagueRank}位 / {definition.format(entry.value)}
              </span>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

function RankingSection({
  title,
  lead,
  leagueLabel,
  definitions,
  actions,
  ...cardProps
}: {
  title: string;
  lead: string;
  leagueLabel: string;
  definitions: RankingDefinition[];
  actions?: ReactNode;
} & Omit<Parameters<typeof RankingCard>[0], 'definition'>) {
  return (
    <section aria-label={`${leagueLabel} ${title}`} className="ranking-section">
      <PageIntro
        title={
          <>
            {title}
            <span className="ranking-section__league">{leagueLabel}</span>
          </>
        }
        lead={lead}
        actions={actions}
      />
      <div className="ranking-grid">
        {definitions.map((definition) => (
          <RankingCard key={definition.id} definition={definition} {...cardProps} />
        ))}
      </div>
    </section>
  );
}

export function RankingTab() {
  const game = useGameState();
  const [league, setLeague] = useState<League | null>(null);
  if (!game.teams || !game.playerTeam) return null;

  const teams = game.teams;
  const playerTeam = game.playerTeam;
  const activeLeague = league ?? leagueOf(playerTeam);
  const leagueTeamSet = new Set<TeamKey>(LEAGUE_TEAMS[activeLeague]);
  const players = Object.entries(teams)
    .filter(([teamKey]) => leagueTeamSet.has(teamKey as TeamKey))
    .flatMap(([, team]) => [...team.fielders, ...team.pitchers]);
  const gamesByTeam = Object.fromEntries(
    (Object.keys(game.standings) as TeamKey[]).map((teamKey) => [
      teamKey,
      game.standings[teamKey].g,
    ]),
  ) as Record<TeamKey, number>;
  const seasonStarted = Object.values(gamesByTeam).some((games) => games > 0);
  const leagueControl = (
    <SegmentedControl<League>
      ariaLabel="ランキングを表示するリーグ"
      value={activeLeague}
      onChange={setLeague}
      options={[
        { id: 'central', label: 'セ・リーグ', ariaLabel: 'セ・リーグのランキングを表示' },
        { id: 'pacific', label: 'パ・リーグ', ariaLabel: 'パ・リーグのランキングを表示' },
      ]}
    />
  );
  const cardProps = {
    players,
    playerTeam,
    gamesByTeam,
    statsByPlayer: game.leagueAccumulated,
    onSelect: game.selectPlayer,
  };

  return (
    <div className="ranking-tab">
      {seasonStarted ? (
        <>
          <RankingSection
            title="打者タイトル争い"
            lead="打率とOPSは規定打席に達した選手が対象です。"
            leagueLabel={LEAGUE_LABEL[activeLeague]}
            definitions={BATTER_RANKINGS}
            actions={leagueControl}
            {...cardProps}
          />
          <RankingSection
            title="投手タイトル争い"
            lead="防御率は規定投球回に達した投手が対象です。"
            leagueLabel={LEAGUE_LABEL[activeLeague]}
            definitions={PITCHER_RANKINGS}
            {...cardProps}
          />
        </>
      ) : (
        <>
          <PageIntro title="タイトル争い" actions={leagueControl} />
          <Card>
            <EmptyState>
              開幕前です。試合が始まると、タイトル争いのランキングがここに表示されます。
            </EmptyState>
          </Card>
        </>
      )}

      <PopularityRanking
        players={players}
        teamOf={(player) => teamKeyOf(teams, player)}
        playerTeam={playerTeam}
        onSelect={game.selectPlayer}
      />

      <HistoricalRankings />
    </div>
  );
}

function teamKeyOf(teams: Teams, player: Player): TeamKey | null {
  for (const [teamKey, team] of Object.entries(teams))
    if (team.fielders.includes(player) || team.pitchers.includes(player)) return teamKey as TeamKey;
  return null;
}

/** The league's ten best-loved players: popularity follows the field, titles and records. */
function PopularityRanking({
  players,
  teamOf,
  playerTeam,
  onSelect,
}: {
  players: Player[];
  teamOf(player: Player): TeamKey | null;
  playerTeam: TeamKey;
  onSelect(player: Player): void;
}) {
  const top = [...players].sort((a, b) => popularityOf(b) - popularityOf(a)).slice(0, 10);
  return (
    <Card ariaLabel="人気選手ランキング">
      <SectionTitle>人気選手</SectionTitle>
      <p className="popularity-ranking__note">
        人気は、アマチュア時代の実績（甲子園・日本代表など）やドラフト1位の前評判から始まり、サヨナラや完封などの活躍でシーズン中にも上がります。オフには成績・タイトル・表彰・日本一で見直されます。観客動員と球団収入に影響し、気質によっては大舞台での力にも少し影響します。
      </p>
      <div className="table-scroll">
        <table className="data-table popularity-ranking">
          <thead>
            <tr>
              <th scope="col">順</th>
              <th scope="col">選手</th>
              <th scope="col">球団</th>
              <th scope="col">人気</th>
            </tr>
          </thead>
          <tbody>
            {top.map((player, index) => {
              const teamKey = teamOf(player);
              const popularity = popularityOf(player);
              return (
                <tr
                  key={player.id}
                  className={teamKey === playerTeam ? 'popularity-ranking__own' : undefined}
                >
                  <td>{index + 1}</td>
                  <th scope="row">
                    <button
                      type="button"
                      className="roster-player-button"
                      onClick={() => onSelect(player)}
                      aria-label={`${player.name}の詳細を表示`}
                    >
                      {player.name}
                    </button>
                  </th>
                  <td>{teamKey ? TINFO[teamKey].ab : '-'}</td>
                  <td>
                    {popularity}・{popularityLabel(popularity)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
