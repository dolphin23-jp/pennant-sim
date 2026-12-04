import { averageText, fieldingContextFromPlayer } from '../../../engine';
import type { FarmPlayerLine, Player, PlayerStats } from '../../../engine';
import {
  describeFarmPlayerAppeal,
  describePlayerSplitsDiagnostic,
} from '../../../presentation/prose';
import { Card, SectionTitle } from '../../ui';
import { StatGrid } from './StatGrid';

/** 今季成績: the 一軍 line, the splits (対右・対左・得点圏) and the farm games. */
export function SeasonTab({
  player,
  current,
  farmLine,
  seasonYear,
}: {
  player: Player;
  /** The season's 一軍 totals. */
  current: PlayerStats | undefined;
  /** The season's farm games, for a player on a club's roster who has played some. */
  farmLine: FarmPlayerLine | null;
  seasonYear: number;
}) {
  const hasSplits = Boolean(current && (current.vsRAb ?? 0) + (current.vsLAb ?? 0) > 0);
  const splitsDiagnostic = current ? describePlayerSplitsDiagnostic(player, current) : null;
  return (
    <div className="detail-grid">
      <Card className="detail-card detail-card--wide" ariaLabel="今季成績">
        <SectionTitle>今季一軍成績</SectionTitle>
        <StatGrid stats={current} context={fieldingContextFromPlayer(player)} />
      </Card>
      {hasSplits && current && (
        <Card
          className="detail-card detail-card--wide"
          ariaLabel="今季スプリット成績（対左右・得点圏）"
        >
          <SectionTitle>状況別スプリット（対右・対左・得点圏）</SectionTitle>
          <div className="splits-grid">
            {current.type === 'bat' ? (
              <>
                <div className="split-box">
                  <span className="split-box__label">対右投手</span>
                  <strong className="split-box__rate">
                    {averageText(current.vsRH ?? 0, current.vsRAb ?? 0)}
                  </strong>
                  <span className="split-box__sub">
                    {current.vsRAb ?? 0}打数{current.vsRH ?? 0}安打・{current.vsRHr ?? 0}本
                  </span>
                </div>
                <div className="split-box">
                  <span className="split-box__label">対左投手</span>
                  <strong className="split-box__rate">
                    {averageText(current.vsLH ?? 0, current.vsLAb ?? 0)}
                  </strong>
                  <span className="split-box__sub">
                    {current.vsLAb ?? 0}打数{current.vsLH ?? 0}安打・{current.vsLHr ?? 0}本
                  </span>
                </div>
                <div className="split-box split-box--risp">
                  <span className="split-box__label">得点圏打率</span>
                  <strong className="split-box__rate">
                    {averageText(current.rispH ?? 0, current.rispAb ?? 0)}
                  </strong>
                  <span className="split-box__sub">
                    {current.rispAb ?? 0}打数{current.rispH ?? 0}安打・
                    {current.rispHr ?? 0}
                    本・{current.rispRbi ?? 0}打点
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="split-box">
                  <span className="split-box__label">対右打者被打率</span>
                  <strong className="split-box__rate">
                    {averageText(current.vsRH ?? 0, current.vsRAb ?? 0)}
                  </strong>
                  <span className="split-box__sub">
                    被{current.vsRAb ?? 0}打数{current.vsRH ?? 0}安打・被本
                    {current.vsRHr ?? 0}
                  </span>
                </div>
                <div className="split-box">
                  <span className="split-box__label">対左打者被打率</span>
                  <strong className="split-box__rate">
                    {averageText(current.vsLH ?? 0, current.vsLAb ?? 0)}
                  </strong>
                  <span className="split-box__sub">
                    被{current.vsLAb ?? 0}打数{current.vsLH ?? 0}安打・被本
                    {current.vsLHr ?? 0}
                  </span>
                </div>
                <div className="split-box split-box--risp">
                  <span className="split-box__label">得点圏被打率</span>
                  <strong className="split-box__rate">
                    {averageText(current.rispH ?? 0, current.rispAb ?? 0)}
                  </strong>
                  <span className="split-box__sub">
                    被{current.rispAb ?? 0}打数{current.rispH ?? 0}安打・被本
                    {current.rispHr ?? 0}
                  </span>
                </div>
              </>
            )}
          </div>
          {splitsDiagnostic && <p className="prose-splits-diag">{splitsDiagnostic}</p>}
        </Card>
      )}
      {farmLine && (
        <Card className="detail-card detail-card--wide" ariaLabel="今季二軍成績">
          <div className="farm-modal-card__head">
            <SectionTitle>今季二軍（ファーム）公式戦成績</SectionTitle>
            {farmLine.isHotAppeal && farmLine.appealLabel && (
              <span className="farm-appeal-chip">🔥 {farmLine.appealLabel}</span>
            )}
          </div>
          <dl className="stat-grid">
            <div>
              <dt>二軍出場</dt>
              <dd>{farmLine.g}試合</dd>
            </div>
            {farmLine.kind === 'bat' ? (
              <>
                <div>
                  <dt>打席</dt>
                  <dd>{farmLine.pa}</dd>
                </div>
                <div>
                  <dt>打率</dt>
                  <dd>{farmLine.avg.toFixed(3).replace(/^0/, '')}</dd>
                </div>
                <div>
                  <dt>本塁打</dt>
                  <dd>{farmLine.hr}</dd>
                </div>
                <div>
                  <dt>打点</dt>
                  <dd>{farmLine.rbi}</dd>
                </div>
                <div>
                  <dt>盗塁</dt>
                  <dd>{farmLine.sb}</dd>
                </div>
                <div>
                  <dt>OPS</dt>
                  <dd>{farmLine.ops.toFixed(3).replace(/^0/, '')}</dd>
                </div>
              </>
            ) : (
              <>
                <div>
                  <dt>投球回</dt>
                  <dd>{farmLine.ipDisplay}</dd>
                </div>
                <div>
                  <dt>勝敗S</dt>
                  <dd>
                    {farmLine.w}勝{farmLine.l}敗{farmLine.sv > 0 ? `${farmLine.sv}S` : ''}
                  </dd>
                </div>
                <div>
                  <dt>防御率</dt>
                  <dd>{farmLine.era.toFixed(2)}</dd>
                </div>
                <div>
                  <dt>奪三振</dt>
                  <dd>{farmLine.k}</dd>
                </div>
                <div>
                  <dt>与四球</dt>
                  <dd>{farmLine.bb}</dd>
                </div>
                <div>
                  <dt>WHIP</dt>
                  <dd>{farmLine.whip.toFixed(2)}</dd>
                </div>
              </>
            )}
          </dl>
          <p className="prose-farm-appeal">
            {describeFarmPlayerAppeal(player, farmLine, seasonYear)}
          </p>
        </Card>
      )}
    </div>
  );
}
