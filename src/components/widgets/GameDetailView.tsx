import { useMemo, type ReactNode } from 'react';
import { TINFO } from '../../data';
import {
  type BatterLine,
  type GameBoxScore,
  type GameSummary,
  type PitcherLine,
  type Player,
} from '../../engine';
import {
  buildHeroInterview,
  buildManagerPostGameQuotes,
  buildSportsPaperDeck,
  describeBallparkFlavor,
} from '../../presentation/prose';
import { useOptionalGameState } from '../../state/gameState';
import { deckStoryFor } from '../../state/meetingStory';
import { Card, EmptyState, SectionTitle, teamTextColor } from '../ui';
import { Linescore } from './Linescore';
import { ColorTag, PaperDeck } from './PaperDeck';

function StatusBadge({
  tone,
  children,
}: {
  tone: 'accent' | 'warning' | 'muted';
  children: ReactNode;
}) {
  return <span className={`game-detail-badge game-detail-badge--${tone}`}>{children}</span>;
}

export function DecisionsRow({ decisions }: { decisions: GameSummary['decisions'] }) {
  const parts = [decisions.winnerText, decisions.loserText, decisions.saveText].filter(
    (text): text is string => Boolean(text),
  );
  if (!parts.length) return null;
  return (
    <div className="game-detail-decisions">
      {parts.map((text) => (
        <span key={text}>{text}</span>
      ))}
    </div>
  );
}

/** Box-score columns: one-character headers as in a newspaper box score, with the full
 * name kept for the tooltip and for screen readers. */
const BATTER_COLUMNS: Array<{ key: keyof BatterLine; label: string; title: string }> = [
  { key: 'ab', label: '打', title: '打数' },
  { key: 'r', label: '得', title: '得点' },
  { key: 'h', label: '安', title: '安打' },
  { key: 'd', label: '二', title: '二塁打' },
  { key: 't', label: '三', title: '三塁打' },
  { key: 'hr', label: '本', title: '本塁打' },
  { key: 'rbi', label: '点', title: '打点' },
  { key: 'bb', label: '四', title: '四球' },
  { key: 'hbp', label: '死', title: '死球' },
  { key: 'k', label: '振', title: '三振' },
  { key: 'sb', label: '盗', title: '盗塁' },
  { key: 'cs', label: '盗死', title: '盗塁死' },
  { key: 'sh', label: '犠', title: '犠打' },
  { key: 'sf', label: '犠飛', title: '犠飛' },
  { key: 'gdp', label: '併', title: '併殺打' },
  { key: 'e', label: '失', title: '失策' },
];

type SelectBoxScorePlayer = (playerId: string, teamKey: BatterLine['teamKey']) => void;

/** One-character positions, as in a newspaper box score. */
const POSITION_SHORT: Record<NonNullable<BatterLine['position']>, string> = {
  捕手: '捕',
  一塁手: '一',
  二塁手: '二',
  三塁手: '三',
  遊撃手: '遊',
  左翼手: '左',
  中堅手: '中',
  右翼手: '右',
  DH: '指',
};

const positionTitle = (position: NonNullable<BatterLine['position']>) =>
  position === 'DH' ? '指名打者' : position;

/** How a substitute came in, before the position as in a newspaper box score (打左 etc.). */
const SUBSTITUTION_SHORT: Record<NonNullable<BatterLine['substitution']>, string> = {
  PH: '打',
  PR: '走',
  DEF: '',
};

const SUBSTITUTION_NAME: Record<NonNullable<BatterLine['substitution']>, string> = {
  PH: '代打',
  PR: '代走',
  DEF: '守備交代',
};

function substitutionTitle(line: BatterLine): string | undefined {
  const position = line.position ? positionTitle(line.position) : null;
  if (!line.substitution) return position ?? undefined;
  return position
    ? `${SUBSTITUTION_NAME[line.substitution]}で出場（${position}）`
    : `${SUBSTITUTION_NAME[line.substitution]}で出場`;
}

/** `title` is the table's whole heading (「読売ジャイアンツ 打者成績」): the card and the
 * table are named by it as it stands. */
export function BatterTable({
  title,
  lines,
  onSelectPlayer,
}: {
  title: string;
  lines: BatterLine[];
  onSelectPlayer?: SelectBoxScorePlayer;
}) {
  return (
    <Card ariaLabel={title}>
      <SectionTitle>{title}</SectionTitle>
      {!lines.length ? (
        <EmptyState>打者成績がありません。</EmptyState>
      ) : (
        <div className="table-scroll">
          <table className="data-table" aria-label={title}>
            <thead>
              <tr>
                <th scope="col">打順</th>
                <th scope="col" className="game-detail-table__player-head">
                  選手
                </th>
                <th scope="col">守備</th>
                {BATTER_COLUMNS.map((column) => (
                  <th scope="col" key={column.key} title={column.title} aria-label={column.title}>
                    {column.label}
                  </th>
                ))}
                <th scope="col" title="試合後の今季打率（本塁打・打点）">
                  今季打率
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr
                  key={line.playerId}
                  className={line.substitution ? 'game-detail-table__row--sub' : undefined}
                >
                  <td className="game-detail-table__cell">
                    {line.substitution ? '' : line.battingOrder}
                  </td>
                  <th scope="row" className="game-detail-table__player">
                    {onSelectPlayer ? (
                      <button
                        type="button"
                        className="roster-player-button"
                        aria-label={`${line.name}の選手詳細を表示`}
                        onClick={() => onSelectPlayer(line.playerId, line.teamKey)}
                      >
                        {line.name}
                      </button>
                    ) : (
                      line.name
                    )}
                  </th>
                  <td className="game-detail-table__cell" title={substitutionTitle(line)}>
                    {line.substitution && SUBSTITUTION_SHORT[line.substitution]}
                    {line.position
                      ? (POSITION_SHORT[line.position] ?? line.position)
                      : line.substitution
                        ? ''
                        : '-'}
                  </td>
                  {BATTER_COLUMNS.map((column) => (
                    <td key={column.key} className="game-detail-table__cell">
                      {line[column.key]}
                    </td>
                  ))}
                  <td className="game-detail-table__cell game-detail-table__cell--nowrap">
                    {line.seasonAvgAfter.toFixed(3).replace(/^0/, '')}（{line.seasonHrAfter}本
                    {line.seasonRbiAfter}点）
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const PITCHER_COLUMNS: Array<{ key: keyof PitcherLine; label: string; title: string }> = [
  { key: 'pitches', label: '球数', title: '球数' },
  { key: 'battersFaced', label: '打者', title: '打者数' },
  { key: 'h', label: '安', title: '被安打' },
  { key: 'hr', label: '本', title: '被本塁打' },
  { key: 'bb', label: '四', title: '与四球' },
  { key: 'k', label: '振', title: '奪三振' },
  { key: 'r', label: '失', title: '失点' },
  { key: 'er', label: '責', title: '自責点' },
  { key: 'hbp', label: '死', title: '与死球' },
];

function ipText(ip3: number): string {
  const outs = ip3 % 3;
  return `${Math.floor(ip3 / 3)}${outs > 0 ? ` ${outs}/3` : ''}`;
}

export function PitcherTable({
  title,
  lines,
  onSelectPlayer,
}: {
  title: string;
  lines: PitcherLine[];
  onSelectPlayer?: SelectBoxScorePlayer;
}) {
  return (
    <Card ariaLabel={title}>
      <SectionTitle>{title}</SectionTitle>
      {!lines.length ? (
        <EmptyState>投手成績がありません。</EmptyState>
      ) : (
        <div className="table-scroll">
          <table className="data-table" aria-label={title}>
            <thead>
              <tr>
                <th scope="col" className="game-detail-table__player-head">
                  選手
                </th>
                <th scope="col">結果</th>
                <th scope="col" title="投球回" aria-label="投球回">
                  回
                </th>
                {PITCHER_COLUMNS.map((column) => (
                  <th scope="col" key={column.key} title={column.title} aria-label={column.title}>
                    {column.label}
                  </th>
                ))}
                <th scope="col" title="試合後の今季勝敗と防御率">
                  今季成績
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.playerId}>
                  <th scope="row" className="game-detail-table__player">
                    {onSelectPlayer ? (
                      <button
                        type="button"
                        className="roster-player-button"
                        aria-label={`${line.name}の選手詳細を表示`}
                        onClick={() => onSelectPlayer(line.playerId, line.teamKey)}
                      >
                        {line.name}
                      </button>
                    ) : (
                      line.name
                    )}
                    {line.role === 'start' && <span className="game-detail-table__role">先発</span>}
                  </th>
                  <td
                    className={
                      line.decision
                        ? 'game-detail-table__decision game-detail-table__decision--active'
                        : 'game-detail-table__decision'
                    }
                  >
                    {line.decision ?? '-'}
                  </td>
                  <td className="game-detail-table__cell game-detail-table__cell--nowrap">
                    {ipText(line.ip3)}
                  </td>
                  {PITCHER_COLUMNS.map((column) => (
                    <td key={column.key} className="game-detail-table__cell">
                      {line[column.key]}
                    </td>
                  ))}
                  <td className="game-detail-table__cell">
                    {line.seasonWAfter}勝{line.seasonLAfter}敗 {line.seasonEraAfter.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function GameDetailView({
  box,
  onSelectPlayer,
}: {
  box: GameSummary | GameBoxScore;
  onSelectPlayer?: SelectBoxScorePlayer;
}) {
  const ctx = useOptionalGameState();
  const home = TINFO[box.homeKey];
  const away = TINFO[box.awayKey];
  const fullBox = box.hasBoxScore ? (box as GameBoxScore) : null;
  const parkFlavor = useMemo(
    () => describeBallparkFlavor(box.homeKey, box.gameId),
    [box.homeKey, box.gameId],
  );
  const playerLookup = useMemo(() => {
    const map = new Map<string, Player>();
    if (ctx?.teams) {
      for (const tk of [box.awayKey, box.homeKey]) {
        const club = ctx.teams[tk];
        if (!club) continue;
        for (const p of club.pitchers) map.set(p.id, p);
        for (const f of club.fielders) map.set(f.id, f);
      }
    }
    return map;
  }, [ctx?.teams, box.awayKey, box.homeKey]);
  const paperDeck = useMemo(
    () =>
      fullBox
        ? buildSportsPaperDeck(fullBox, ctx?.standings, ctx ? deckStoryFor(ctx, fullBox) : {})
        : null,
    [fullBox, ctx],
  );
  const hero = useMemo(
    () => (fullBox ? buildHeroInterview(fullBox, playerLookup) : null),
    [fullBox, playerLookup],
  );
  const managerQuotes = useMemo(
    () => (fullBox ? buildManagerPostGameQuotes(fullBox) : null),
    [fullBox],
  );

  return (
    <div className="game-detail">
      <Card ariaLabel={`${away.n}対${home.n}`}>
        <div className="game-detail__header">
          <div>
            <div className="game-detail__date">{box.date}</div>
            <div className="game-detail__matchup">
              <span style={{ color: teamTextColor(away.c) }}>{away.n}</span>
              <span className="game-detail__score">
                {box.awayScore} - {box.homeScore}
              </span>
              <span style={{ color: teamTextColor(home.c) }}>{home.n}</span>
            </div>
          </div>
          <div className="game-detail__badges">
            {paperDeck && <StatusBadge tone="accent">{paperDeck.kicker}</StatusBadge>}
            {box.tie && <StatusBadge tone="muted">引分</StatusBadge>}
            {box.extraInnings && (
              <StatusBadge tone="accent">延長{box.innings.length}回</StatusBadge>
            )}
            {box.walkoff && <StatusBadge tone="warning">サヨナラ</StatusBadge>}
            {box.shutoutTeam && (
              <StatusBadge tone="accent">{TINFO[box.shutoutTeam].ab}完封</StatusBadge>
            )}
          </div>
        </div>
        {box.headline && <div className="game-detail__headline">{box.headline}</div>}
        {paperDeck && <PaperDeck deck={paperDeck} />}
        <div className="prose-park-banner">
          <ColorTag /> {parkFlavor}
        </div>
        <div className="game-detail__section">
          <Linescore
            homeAbbreviation={home.ab}
            awayAbbreviation={away.ab}
            innings={box.innings}
            homeScore={box.homeScore}
            awayScore={box.awayScore}
            homeHits={box.homeHits}
            awayHits={box.awayHits}
            homeErrors={box.homeErrors}
            awayErrors={box.awayErrors}
          />
        </div>
        <div className="game-detail__section">
          <DecisionsRow decisions={box.decisions} />
        </div>
      </Card>

      {fullBox && (hero || managerQuotes) && (
        <div className="prose-postgame-grid">
          {hero && (
            <Card ariaLabel="ヒーローインタビュー">
              <SectionTitle>お立ち台・ヒーローインタビュー</SectionTitle>
              <ColorTag />
              <div className="prose-quote-card">
                <div className="prose-quote-card__header">
                  <span
                    className="prose-quote-card__badge"
                    style={{ color: teamTextColor(TINFO[hero.teamKey].c) }}
                  >
                    {TINFO[hero.teamKey].ab}・{hero.roleBadge}
                  </span>
                  <strong>{hero.heroName}</strong>
                  <span className="prose-quote-card__meta">{hero.statSummary}</span>
                </div>
                <blockquote className="prose-quote-card__text">{hero.quote}</blockquote>
              </div>
            </Card>
          )}
          {managerQuotes && (
            <Card ariaLabel="両監督の試合後談話">
              <SectionTitle>両監督の試合後コメント</SectionTitle>
              <ColorTag />
              <div className="prose-manager-quotes">
                <div className="prose-quote-card prose-quote-card--compact">
                  <div className="prose-quote-card__header">
                    <strong style={{ color: teamTextColor(TINFO[managerQuotes.winnerTeamKey].c) }}>
                      {TINFO[managerQuotes.winnerTeamKey].ab}監督
                    </strong>
                  </div>
                  <blockquote className="prose-quote-card__text">
                    {managerQuotes.winnerQuote}
                  </blockquote>
                </div>
                <div className="prose-quote-card prose-quote-card--compact">
                  <div className="prose-quote-card__header">
                    <strong style={{ color: teamTextColor(TINFO[managerQuotes.loserTeamKey].c) }}>
                      {TINFO[managerQuotes.loserTeamKey].ab}監督
                    </strong>
                  </div>
                  <blockquote className="prose-quote-card__text">
                    {managerQuotes.loserQuote}
                  </blockquote>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {!fullBox ? (
        <Card>
          <EmptyState>
            この試合の打者・投手別の詳細ログは保存対象外です（自チームの試合、または注目試合のみ詳細を保存しています）。
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="game-detail__table-grid">
            <BatterTable
              title={`${away.n} 打者成績`}
              lines={fullBox.batterLines.filter((line) => line.teamKey === box.awayKey)}
              onSelectPlayer={onSelectPlayer}
            />
            <BatterTable
              title={`${home.n} 打者成績`}
              lines={fullBox.batterLines.filter((line) => line.teamKey === box.homeKey)}
              onSelectPlayer={onSelectPlayer}
            />
          </div>
          <div className="game-detail__table-grid">
            <PitcherTable
              title={`${away.n} 投手成績`}
              lines={fullBox.pitcherLines.filter((line) => line.teamKey === box.awayKey)}
              onSelectPlayer={onSelectPlayer}
            />
            <PitcherTable
              title={`${home.n} 投手成績`}
              lines={fullBox.pitcherLines.filter((line) => line.teamKey === box.homeKey)}
              onSelectPlayer={onSelectPlayer}
            />
          </div>
          {fullBox.notableEvents.length > 0 && (
            <Card ariaLabel="注目記録">
              <SectionTitle>試合のポイント</SectionTitle>
              <div className="game-detail__events">
                {fullBox.notableEvents.map((event, index) => (
                  <div key={`${event.type}-${index}`} className="game-detail__event">
                    {event.description}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
