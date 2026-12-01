import { useEffect, useMemo, useRef } from 'react';

import {
  calcOVR,
  displayOVR,
  displayOVRBreakdown,
  effectiveOVR,
  fieldingContextFromPlayer,
  fip,
  formatSignedRuns,
  formatWar,
  ops,
  playerCeilingOVR,
  playerWar,
  uzr,
  velocityKmhText,
} from '../../engine';
import type { AccumulatedStats, Player } from '../../engine';
import { useGameState } from '../../state/gameState';
import { Button, Card, EmptyState, SectionTitle } from '../ui';
import {
  AbilityRadarChart,
  type AbilityRadarItem,
  type AbilityRadarSeries,
} from './AbilityRadarChart';
import { useFocusTrap } from './useFocusTrap';

const RADAR_COLORS = ['var(--color-accent)', 'var(--color-warning)', 'var(--color-growth)'];

function abilityItems(player: Player): AbilityRadarItem[] {
  return player.isP
    ? [
        { label: '球速', value: player.p.vel, displayText: velocityKmhText(player.p.vel) },
        { label: '制球', value: player.p.ctrl },
        { label: 'スタミナ', value: player.p.stam },
        { label: 'ノビ', value: player.p.nobi },
        { label: '守備', value: player.p.fld },
      ]
    : [
        { label: '直球対応', value: player.p.cf },
        { label: '変化対応', value: player.p.cb },
        { label: '長打力', value: player.p.pw },
        { label: '選球眼', value: player.p.dc },
        { label: '走力', value: player.p.sp },
        { label: '守備力', value: player.p.df },
        { label: '肩力', value: player.p.arm },
      ];
}

interface CompareMetric {
  id: string;
  label: string;
  value(player: Player): number | null;
  format(value: number): string;
  highlight?: 'max' | 'min' | 'none';
}

const integerText = (value: number): string => String(Math.round(value));
const signedText = (value: number): string =>
  `${value >= 0 ? '+' : ''}${(Math.round(value * 10) / 10).toFixed(1)}`;
const decimalText = (value: number): string => value.toFixed(2);
const rateText = (value: number): string => value.toFixed(3).replace(/^0/, '');

function playerRawOVR(player: Player): number {
  return calcOVR(player);
}

function playerEffectiveOVR(player: Player): number {
  return player.isP ? calcOVR(player) : effectiveOVR(player, player._assignedPos ?? player.pos);
}

function playerSpecialAdjustment(player: Player): number {
  return displayOVRBreakdown(player, player._assignedPos ?? player.pos).specialAdjustment;
}

const basicMetrics: CompareMetric[] = [
  {
    id: 'age',
    label: '年齢',
    value: (player) => player.age,
    format: integerText,
    highlight: 'none',
  },
  { id: 'raw-ovr', label: '能力値OVR', value: playerRawOVR, format: integerText },
  { id: 'effective-ovr', label: '基本総合値', value: playerEffectiveOVR, format: integerText },
  {
    id: 'special-adjustment',
    label: '特殊能力補正',
    value: playerSpecialAdjustment,
    format: signedText,
  },
  {
    id: 'display-ovr',
    label: '特殊込み総合値',
    value: (player) => displayOVR(player, player._assignedPos ?? player.pos),
    format: integerText,
  },
  {
    id: 'ceiling-ovr',
    label: '潜在上限OVR',
    value: (player) => playerCeilingOVR(player),
    format: integerText,
  },
];

const batterAbilityMetrics: CompareMetric[] = [
  {
    id: 'cf',
    label: '直球対応',
    value: (player) => (player.isP ? null : (player.p.cf ?? null)),
    format: integerText,
  },
  {
    id: 'cb',
    label: '変化対応',
    value: (player) => (player.isP ? null : (player.p.cb ?? null)),
    format: integerText,
  },
  {
    id: 'pw',
    label: '長打力',
    value: (player) => (player.isP ? null : (player.p.pw ?? null)),
    format: integerText,
  },
  {
    id: 'dc',
    label: '選球眼',
    value: (player) => (player.isP ? null : (player.p.dc ?? null)),
    format: integerText,
  },
  {
    id: 'sp',
    label: '走力',
    value: (player) => (player.isP ? null : (player.p.sp ?? null)),
    format: integerText,
  },
  {
    id: 'df',
    label: '守備力',
    value: (player) => (player.isP ? null : (player.p.df ?? null)),
    format: integerText,
  },
  {
    id: 'arm',
    label: '肩力',
    value: (player) => (player.isP ? null : (player.p.arm ?? null)),
    format: integerText,
  },
  {
    id: 'bnt',
    label: 'バント',
    value: (player) => (player.isP ? null : (player.p.bnt ?? null)),
    format: integerText,
  },
];

const pitcherAbilityMetrics: CompareMetric[] = [
  {
    id: 'vel',
    label: '球速',
    value: (player) => (player.isP ? (player.p.vel ?? null) : null),
    format: velocityKmhText,
  },
  {
    id: 'ctrl',
    label: '制球',
    value: (player) => (player.isP ? (player.p.ctrl ?? null) : null),
    format: integerText,
  },
  {
    id: 'stam',
    label: 'スタミナ',
    value: (player) => (player.isP ? player.p.stam : null),
    format: integerText,
  },
  {
    id: 'nobi',
    label: 'ノビ',
    value: (player) => (player.isP ? (player.p.nobi ?? null) : null),
    format: integerText,
  },
  {
    id: 'fld',
    label: '守備',
    value: (player) => (player.isP ? (player.p.fld ?? null) : null),
    format: integerText,
  },
];

function currentMetrics(accumulated: AccumulatedStats): CompareMetric[] {
  return [
    {
      id: 'games',
      label: '今季試合',
      value: (player) => accumulated[player.id]?.g ?? null,
      format: integerText,
    },
    {
      id: 'war',
      label: '今季WAR',
      value: (player) => playerWar(accumulated[player.id], fieldingContextFromPlayer(player)),
      format: (value) => formatWar(value),
    },
    {
      id: 'average',
      label: '今季打率',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'bat' && stats.ab > 0 ? stats.h / stats.ab : null;
      },
      format: rateText,
    },
    {
      id: 'home-runs',
      label: '今季本塁打',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'bat' ? stats.hr : null;
      },
      format: integerText,
    },
    {
      id: 'rbi',
      label: '今季打点',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'bat' ? stats.rbi : null;
      },
      format: integerText,
    },
    {
      id: 'ops',
      label: '今季OPS',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'bat' ? ops(stats) : null;
      },
      format: rateText,
    },
    {
      id: 'uzr',
      label: '今季UZR',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'bat' ? uzr(stats, fieldingContextFromPlayer(player)) : null;
      },
      format: (value) => formatSignedRuns(value),
    },
    {
      id: 'era',
      label: '今季防御率',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'pit' && stats.ip3 > 0 ? (stats.er * 27) / stats.ip3 : null;
      },
      format: decimalText,
      highlight: 'min',
    },
    {
      id: 'fip',
      label: '今季FIP',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'pit' ? fip(stats) : null;
      },
      format: decimalText,
      highlight: 'min',
    },
    {
      id: 'wins',
      label: '今季勝利',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'pit' ? stats.w : null;
      },
      format: integerText,
    },
    {
      id: 'strikeouts',
      label: '今季奪三振',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'pit' ? stats.k : null;
      },
      format: integerText,
    },
    {
      id: 'saves',
      label: '今季セーブ',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'pit' ? stats.sv : null;
      },
      format: integerText,
    },
    {
      id: 'holds',
      label: '今季ホールド',
      value: (player) => {
        const stats = accumulated[player.id];
        return stats?.type === 'pit' ? stats.hld : null;
      },
      format: integerText,
    },
  ];
}

function MetricRows({ metrics, players }: { metrics: CompareMetric[]; players: Player[] }) {
  return (
    <>
      {metrics.map((metric) => {
        const values = players.map(metric.value);
        const available = values.filter((value): value is number => value !== null);
        const mode = metric.highlight ?? 'max';
        const hasSpread =
          available.length >= 2 && Math.min(...available) !== Math.max(...available);
        const best =
          mode === 'none' || !hasSpread
            ? null
            : mode === 'min'
              ? Math.min(...available)
              : Math.max(...available);
        return (
          <tr key={metric.id}>
            <th scope="row" className="compare-table__label">
              {metric.label}
            </th>
            {values.map((value, index) => (
              <td
                key={players[index]?.id ?? `${metric.id}-${index}`}
                className={`compare-table__value${value !== null && best !== null && value === best ? ' metric-highlight' : ''}`}
              >
                {value === null ? '-' : metric.format(value)}
              </td>
            ))}
          </tr>
        );
      })}
    </>
  );
}

export function PlayerCompareModal({
  players,
  accumulated,
  onSelect,
  onClose,
}: {
  players: Player[];
  accumulated: AccumulatedStats;
  onSelect(player: Player): void;
  onClose(): void;
}) {
  const game = useGameState();
  const dialogRef = useRef<HTMLDivElement>(null);
  const yielding = game.selectedPlayer !== null;
  const metrics = useMemo(() => currentMetrics(accumulated), [accumulated]);
  const hasBatter = players.some((player) => !player.isP);
  const hasPitcher = players.some((player) => player.isP);
  // A radar mixing batter and pitcher axes wouldn't mean anything, so the
  // overlay only renders when every selected player is the same kind.
  const radarSeries: AbilityRadarSeries[] =
    players.length >= 2 && !(hasBatter && hasPitcher)
      ? players.map((player, index) => ({
          label: player.name,
          color: RADAR_COLORS[index % RADAR_COLORS.length] as string,
          items: abilityItems(player),
        }))
      : [];

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    if (yielding) return;
    window.requestAnimationFrame(() => dialogRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, yielding]);

  useFocusTrap(dialogRef, !yielding);

  return (
    <div
      className="player-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <div
        className="player-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="player-compare-title"
        tabIndex={-1}
      >
        <header className="player-modal__header">
          <div>
            <h1 className="player-modal__title" id="player-compare-title">
              選手比較
            </h1>
            <div className="player-modal__meta">基本総合値と特殊込み総合値を分けて比較します。</div>
          </div>
          <Button onClick={onClose} color="var(--color-surface-muted)" ariaLabel="選手比較を閉じる">
            閉じる
          </Button>
        </header>
        <div className="player-modal__body">
          {players.length < 2 ? (
            <EmptyState>比較する選手を2人以上選択してください。</EmptyState>
          ) : (
            <>
              {radarSeries.length > 0 && (
                <Card className="detail-card compare-radar" ariaLabel="能力比較レーダー">
                  <SectionTitle>能力の比較</SectionTitle>
                  <AbilityRadarChart series={radarSeries} />
                </Card>
              )}
              <div className="table-scroll">
                <table className="data-table compare-table" aria-label="選手能力と今季成績の比較">
                  <thead>
                    <tr>
                      <th scope="col" className="compare-table__label">
                        項目
                      </th>
                      {players.map((player) => (
                        <th scope="col" key={player.id} className="compare-table__player">
                          <button
                            type="button"
                            className="roster-player-button"
                            aria-label={`${player.name}の詳細を表示`}
                            onClick={() => onSelect(player)}
                          >
                            {player.name}
                          </button>
                          <div className="compare-table__role">
                            {player.isP ? player.role : (player._assignedPos ?? player.pos)}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th colSpan={players.length + 1} className="compare-table__section">
                        <SectionTitle>基本情報</SectionTitle>
                      </th>
                    </tr>
                    <MetricRows metrics={basicMetrics} players={players} />
                    {hasBatter && (
                      <>
                        <tr>
                          <th colSpan={players.length + 1} className="compare-table__section">
                            <SectionTitle>打者能力</SectionTitle>
                          </th>
                        </tr>
                        <MetricRows metrics={batterAbilityMetrics} players={players} />
                      </>
                    )}
                    {hasPitcher && (
                      <>
                        <tr>
                          <th colSpan={players.length + 1} className="compare-table__section">
                            <SectionTitle>投手能力</SectionTitle>
                          </th>
                        </tr>
                        <MetricRows metrics={pitcherAbilityMetrics} players={players} />
                      </>
                    )}
                    <tr>
                      <th colSpan={players.length + 1} className="compare-table__section">
                        <SectionTitle>今季成績</SectionTitle>
                      </th>
                    </tr>
                    <MetricRows metrics={metrics} players={players} />
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
