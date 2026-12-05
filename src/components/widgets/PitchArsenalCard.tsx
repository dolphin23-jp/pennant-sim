import { useId } from 'react';
import type { Player } from '../../engine';
import { Card, EmptyState, SectionTitle, TermTooltip } from '../ui';
import {
  BREAK_LEVEL_MAX,
  describePitchArsenal,
  type PitchArsenal,
  type PitchArsenalEntry,
} from './pitchArsenal';

const CHART_SIZE = 132;
const CHART_CENTER = CHART_SIZE / 2;
const ARROW_MIN = 18;
const ARROW_MAX = 56;

function arrowEnd(entry: PitchArsenalEntry) {
  const length =
    ARROW_MIN + ((ARROW_MAX - ARROW_MIN) * (entry.breakLevel - 1)) / (BREAK_LEVEL_MAX - 1);
  const radians = (entry.angle * Math.PI) / 180;
  return {
    x: CHART_CENTER + Math.cos(radians) * length,
    y: CHART_CENTER + Math.sin(radians) * length,
  };
}

/** The classic break chart: one arrow per breaking ball, longer for more break. */
function BreakChart({ arsenal }: { arsenal: PitchArsenal }) {
  const markerId = useId().replace(/:/g, '');
  const breaking = arsenal.entries.filter((entry) => !entry.isFastball);
  const label = breaking.length
    ? `変化球の方向（捕手目線）：${breaking.map((entry) => `${entry.type} 変化量${entry.breakLevel}`).join('、')}`
    : '変化球なし';
  return (
    <svg
      className="pitch-chart"
      viewBox={`0 0 ${CHART_SIZE} ${CHART_SIZE}`}
      role="img"
      aria-label={label}
    >
      <defs>
        {(['plain', 'out'] as const).map((tone) => (
          <marker
            key={tone}
            id={`${markerId}-${tone}`}
            viewBox="0 0 8 8"
            refX="6"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path
              d="M0,0 L8,4 L0,8 z"
              className={`pitch-chart__head${tone === 'out' ? ' pitch-chart__head--out' : ''}`}
            />
          </marker>
        ))}
      </defs>
      <circle className="pitch-chart__ring" cx={CHART_CENTER} cy={CHART_CENTER} r={ARROW_MAX} />
      <circle
        className="pitch-chart__ring"
        cx={CHART_CENTER}
        cy={CHART_CENTER}
        r={(ARROW_MIN + ARROW_MAX) / 2}
      />
      <line
        className="pitch-chart__axis"
        x1={CHART_CENTER - ARROW_MAX}
        y1={CHART_CENTER}
        x2={CHART_CENTER + ARROW_MAX}
        y2={CHART_CENTER}
      />
      <line
        className="pitch-chart__axis"
        x1={CHART_CENTER}
        y1={CHART_CENTER - ARROW_MAX}
        x2={CHART_CENTER}
        y2={CHART_CENTER + ARROW_MAX}
      />
      {breaking.map((entry) => {
        const end = arrowEnd(entry);
        return (
          <line
            key={entry.type}
            className={`pitch-chart__arrow${entry.isOutPitch ? ' pitch-chart__arrow--out' : ''}`}
            x1={CHART_CENTER}
            y1={CHART_CENTER}
            x2={end.x}
            y2={end.y}
            markerEnd={`url(#${markerId}-${entry.isOutPitch ? 'out' : 'plain'})`}
          />
        );
      })}
      <circle className="pitch-chart__ball" cx={CHART_CENTER} cy={CHART_CENTER} r={5} />
    </svg>
  );
}

function BreakPips({ level }: { level: number }) {
  return (
    <span className="pitch-row__pips" aria-hidden="true">
      {Array.from({ length: BREAK_LEVEL_MAX }, (_, index) => (
        <span
          key={index}
          className={`pitch-row__pip${index < level ? ' pitch-row__pip--on' : ''}`}
        />
      ))}
    </span>
  );
}

function PitchRow({
  entry,
  fastballKmh,
}: {
  entry: PitchArsenalEntry;
  fastballKmh: number | null;
}) {
  const summary = entry.isFastball
    ? `直球${fastballKmh != null ? ` 最速${fastballKmh}km/h` : ''}、ノビ${entry.sharpness}（${entry.sharpnessGrade}）、制球${entry.command}（${entry.commandGrade}）`
    : `${entry.type}${entry.isOutPitch ? '（決め球）' : ''}、変化量${entry.breakLevel}、キレ${entry.sharpness}（${entry.sharpnessGrade}）、制球${entry.command}（${entry.commandGrade}）`;
  return (
    <li className={`pitch-row${entry.isOutPitch ? ' pitch-row--out' : ''}`} aria-label={summary}>
      <span className="pitch-row__name">
        {entry.type}
        {entry.isOutPitch && <span className="pitch-row__badge">決め球</span>}
      </span>
      <span className="pitch-row__break">
        {entry.isFastball ? (
          <span className="pitch-row__speed">
            {fastballKmh != null ? `${fastballKmh}km/h` : '—'}
          </span>
        ) : (
          <>
            <BreakPips level={entry.breakLevel} />
            <strong>{entry.breakLevel}</strong>
          </>
        )}
      </span>
      <span className="pitch-row__grade">
        <span>{entry.isFastball ? 'ノビ' : 'キレ'}</span>
        <strong className={`pitch-grade pitch-grade--${entry.sharpnessGrade.toLowerCase()}`}>
          {entry.sharpnessGrade}
        </strong>
        <small>{entry.sharpness}</small>
      </span>
      <span className="pitch-row__grade">
        <span>制球</span>
        <strong className={`pitch-grade pitch-grade--${entry.commandGrade.toLowerCase()}`}>
          {entry.commandGrade}
        </strong>
        <small>{entry.command}</small>
      </span>
    </li>
  );
}

/** The pitcher's repertoire: a break chart and one row per pitch. */
export function PitchArsenalCard({ player }: { player: Player }) {
  const arsenal = describePitchArsenal(player);
  return (
    <Card className="detail-card detail-card--wide" ariaLabel="球種">
      <SectionTitle>
        <TermTooltip
          term="球種"
          description="持ち球の一覧です。変化量は1〜7、キレと制球はS〜Gの評価と数値です。変化球はキレと変化量の両方が奪三振力に効き、よく投げる球ほど強く効きます（キレと変化量を合わせて最も良い変化球が決め球です）。持ち球が多いほど直球の割合が下がり、打者の対変化球の力が試されます。各球の制球は、よく投げる球ほど四球の出しにくさに効きます。直球は球速とノビで評価します。図は捕手側から見た変化の方向で、左投手は左右が反転します。"
        />
      </SectionTitle>
      {arsenal.entries.length ? (
        <div className="pitch-arsenal">
          <figure className="pitch-arsenal__chart">
            <BreakChart arsenal={arsenal} />
            <figcaption>{arsenal.throwsLeft ? '左投' : '右投'}・捕手目線</figcaption>
          </figure>
          <ul className="pitch-arsenal__list">
            {arsenal.entries.map((entry) => (
              <PitchRow key={entry.type} entry={entry} fastballKmh={arsenal.fastballKmh} />
            ))}
          </ul>
          <p className="pitch-arsenal__note">
            変化量は1〜7、キレ・制球はS〜G（数値は能力値）。決め球は、キレと変化量を合わせて最も良い変化球です。
          </p>
        </div>
      ) : (
        <EmptyState>登録されている球種がありません。</EmptyState>
      )}
    </Card>
  );
}
