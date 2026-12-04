import { useMemo } from 'react';

import { buildCareerArcPoints, type Player, type PlayerSeasonRecord } from '../../engine';
import { describeCareerArcCommentary } from '../../presentation/prose';
import { Card, EmptyState, SectionTitle } from '../ui';

export function CareerDualChart({
  player,
  records,
}: {
  player: Player;
  records: readonly PlayerSeasonRecord[];
}) {
  const points = useMemo(() => buildCareerArcPoints(records, player.isP), [records, player.isP]);
  const commentary = useMemo(() => describeCareerArcCommentary(player, points), [player, points]);

  if (!points.length) {
    return (
      <Card className="detail-card detail-card--wide" ariaLabel="年齢別能力・WAR推移グラフ">
        <SectionTitle>年齢別キャリア成長曲線（OVR × WAR）</SectionTitle>
        <EmptyState>{commentary}</EmptyState>
      </Card>
    );
  }

  const width = 560;
  const height = 210;
  const padLeft = 36;
  const padRight = 38;
  const padTop = 26;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const ovrs = points.map((p) => p.ovr);
  const minOvr = Math.max(20, Math.min(...ovrs) - 6);
  const maxOvr = Math.min(130, Math.max(...ovrs) + 6);
  const ovrRange = Math.max(8, maxOvr - minOvr);

  const wars = points.map((p) => p.war);
  const minWar = Math.min(0, ...wars);
  const maxWar = Math.max(3, ...wars) + 0.6;
  const warRange = Math.max(1, maxWar - minWar);

  const zeroWarY = padTop + ((maxWar - 0) / warRange) * plotH;
  const stepX = points.length === 1 ? 0 : plotW / points.length;
  const barWidth = Math.min(28, Math.max(8, (plotW / Math.max(1, points.length)) * 0.54));

  const coords = points.map((pt, idx) => {
    const cx = points.length === 1 ? padLeft + plotW / 2 : padLeft + stepX * idx + stepX / 2;
    const ovrY = padTop + ((maxOvr - pt.ovr) / ovrRange) * plotH;
    const warY = padTop + ((maxWar - pt.war) / warRange) * plotH;
    return { ...pt, cx, ovrY, warY };
  });

  const labelStep = coords.length > 12 ? 2 : 1;

  return (
    <Card className="detail-card detail-card--wide" ariaLabel="年齢別能力・WAR推移グラフ">
      <div className="career-dual__head">
        <SectionTitle>年齢別キャリア成長曲線（OVR × WAR）</SectionTitle>
        <div className="career-dual__legend" aria-hidden="true">
          <span className="career-dual__legend-item career-dual__legend-item--ovr">● 能力OVR</span>
          <span className="career-dual__legend-item career-dual__legend-item--war">■ 年度WAR</span>
          <span className="career-dual__legend-item career-dual__legend-item--peak">
            ★ キャリアハイ
          </span>
        </div>
      </div>

      <svg
        className="career-dual-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${player.name}の年齢別OVRとWARの2軸推移グラフ（全${points.length}シーズン）`}
      >
        <line
          className="career-dual-svg__baseline"
          x1={padLeft}
          y1={zeroWarY}
          x2={width - padRight}
          y2={zeroWarY}
        />
        <text className="career-dual-svg__axis-label" x={6} y={padTop + 6}>
          OVR {Math.round(maxOvr)}
        </text>
        <text className="career-dual-svg__axis-label" x={6} y={height - padBottom}>
          {Math.round(minOvr)}
        </text>
        <text
          className="career-dual-svg__axis-label career-dual-svg__axis-label--right"
          x={width - 4}
          y={padTop + 6}
        >
          WAR {maxWar.toFixed(1)}
        </text>
        <text
          className="career-dual-svg__axis-label career-dual-svg__axis-label--right"
          x={width - 4}
          y={zeroWarY + 3}
        >
          0.0
        </text>

        {/* WAR Bars */}
        {coords.map((pt) => {
          const top = Math.min(pt.warY, zeroWarY);
          const h = Math.max(2, Math.abs(zeroWarY - pt.warY));
          return (
            <g key={`bar-${pt.year}`}>
              <rect
                x={pt.cx - barWidth / 2}
                y={top}
                width={barWidth}
                height={h}
                rx={2}
                className={`career-dual-svg__bar${pt.isPeakWar ? ' career-dual-svg__bar--peak' : pt.war < 0 ? ' career-dual-svg__bar--neg' : ''}`}
              >
                <title>
                  {pt.year}年（{pt.age}歳・{pt.teamAbbreviation}） OVR {pt.ovr} / WAR{' '}
                  {pt.war.toFixed(1)} / {pt.headlineStat}
                </title>
              </rect>
              {pt.isPeakWar && (
                <text className="career-dual-svg__peak-star" x={pt.cx} y={Math.max(12, top - 5)}>
                  ★{pt.war.toFixed(1)}
                </text>
              )}
            </g>
          );
        })}

        {/* OVR Line */}
        {coords.length > 1 && (
          <polyline
            className="career-dual-svg__line"
            points={coords.map((pt) => `${pt.cx},${pt.ovrY}`).join(' ')}
          />
        )}

        {/* OVR Dots & Age X-axis labels */}
        {coords.map((pt, idx) => (
          <g key={`pt-${pt.year}`}>
            <circle
              className={`career-dual-svg__dot${pt.isPeakOvr ? ' career-dual-svg__dot--peak' : ''}`}
              cx={pt.cx}
              cy={pt.ovrY}
              r={pt.isPeakOvr ? 5 : 3.8}
            />
            {(idx % labelStep === 0 || idx === coords.length - 1) && (
              <>
                <text className="career-dual-svg__ovr-val" x={pt.cx} y={Math.max(12, pt.ovrY - 7)}>
                  {pt.ovr}
                </text>
                <text className="career-dual-svg__age" x={pt.cx} y={height - 16}>
                  {pt.age}歳
                </text>
                <text className="career-dual-svg__year" x={pt.cx} y={height - 4}>
                  &apos;{String(pt.year).slice(-2)}
                </text>
              </>
            )}
          </g>
        ))}
      </svg>

      <p className="prose-career-arc">{commentary}</p>
    </Card>
  );
}
