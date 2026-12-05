import { useEffect, useRef, useState } from 'react';

import { TIRED_FATIGUE, type ManagerChoice, type ManagerMoment, type Player } from '../../engine';
import { averageText } from '../../engine/statsFormat';
import {
  batterEdge,
  batterSplitText,
  battingSide,
  edgeText,
  pitcherSplitText,
  recentOutingsText,
  type Bats,
  type RecentOuting,
  type Throws,
} from './decisionLines';
import { FormMark } from './LiveLineupCard';
import { momentSituation } from './managerMoment';
import type { SeasonBefore } from './liveLineups';

const batsOf = (player: Player | undefined): Bats | null => player?.hand?.bat ?? null;
const throwsOf = (player: Player | undefined): Throws | null => player?.hand?.th ?? null;

function battingLine(season: SeasonBefore | null, id: string): string {
  const sofar = season?.batting(id);
  if (!sofar || sofar.ab <= 0) return '今季打数なし';
  return `打率${averageText(sofar.h, sofar.ab)} ${sofar.hr}本`;
}

function pitchingLine(season: SeasonBefore | null, id: string): string {
  const sofar = season?.pitching(id);
  if (!sofar || sofar.g <= 0) return '今季未登板';
  const era = sofar.ip3 > 0 ? ((sofar.er * 27) / sofar.ip3).toFixed(2) : '-.--';
  return `防${era} ${sofar.g}登板`;
}

function EdgeTag({ edge, side }: { edge: boolean | null; side: 'batter' | 'pitcher' }) {
  if (edge === null) return null;
  const { good, text } = edgeText(edge, side);
  return (
    <span className={`live-decision__edge live-decision__edge--${good ? 'good' : 'bad'}`}>
      {text}
    </span>
  );
}

/** A line beside a name that may be missing (no season line, no hand). */
function Line({
  text,
  className = 'live-decision__line',
}: {
  text: string | null;
  className?: string;
}) {
  return text ? <span className={className}>{text}</span> : null;
}

function RecentTag({ outings }: { outings: readonly RecentOuting[] }) {
  const { text, busy } = recentOutingsText(outings);
  return (
    <span
      className={
        busy ? 'live-decision__recent live-decision__recent--busy' : 'live-decision__recent'
      }
    >
      {text}
    </span>
  );
}

function FatigueTag({ fatigue }: { fatigue: number | undefined }) {
  if (fatigue === undefined) return null;
  const tired = fatigue >= TIRED_FATIGUE;
  return (
    <span
      className={`live-decision__fatigue${tired ? ' live-decision__fatigue--tired' : ''}`}
      title={`疲労 ${fatigue}（0〜100。${TIRED_FATIGUE}以上は疲れ気味）`}
    >
      疲労{fatigue}
    </span>
  );
}

const AiTag = () => <span className="live-decision__ai">AI推奨</span>;

/**
 * 采配モード: the game has stopped at a 勝負所 of the user's club. At bat the user may let
 * the batter hit, send up a pinch hitter, or call a steal or a bunt; in the field keep the
 * pitcher, bring in a reliever, and walk the batter. おまかせ leaves it to the AI, as
 * the game would have gone anyway.
 */
export function LiveDecisionPanel({
  moment,
  players,
  season,
  versus = null,
  recentOutings,
  onDecide,
}: {
  moment: ManagerMoment;
  players?: ReadonlyMap<string, Player>;
  season: SeasonBefore | null;
  /** This season's meetings of the batter and the pitcher (「今季 5打数2安打」), if known. */
  versus?: string | null;
  /** A reliever's outings in the days before the game. */
  recentOutings?(pitcherId: string): readonly RecentOuting[];
  onDecide(choice: ManagerChoice): void;
}) {
  const [walk, setWalk] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  // The replay has stopped for a call: the keyboard and the screen reader go to the panel
  // (the play button they were on waits until the call is made).
  useEffect(() => {
    panelRef.current?.focus();
  }, [moment]);
  const batter = players?.get(moment.batterId);
  const pitcher = players?.get(moment.pitcherId);
  const bats = batsOf(batter);
  const throws = throwsOf(pitcher);
  const side = battingSide(bats, throws);
  const forms = moment.forms ?? {};
  const batting = moment.side === 'batting';
  const aiPlan = batting
    ? moment.aiPinchHitterId
      ? `代打 ${players?.get(moment.aiPinchHitterId)?.name ?? ''}`
      : '状況に応じて'
    : moment.aiPitcherId
      ? `継投 ${players?.get(moment.aiPitcherId)?.name ?? ''}`
      : '続投';

  return (
    <div
      ref={panelRef}
      className="live-decision"
      role="dialog"
      aria-labelledby="live-decision-title"
      aria-describedby="live-decision-situation"
      tabIndex={-1}
    >
      <div className="live-decision__header">
        <h2 id="live-decision-title" className="live-decision__title">
          {batting ? '勝負所・攻撃' : '勝負所・守備'}
        </h2>
        <span id="live-decision-situation" className="live-decision__situation">
          {momentSituation(moment)}
        </span>
      </div>

      <div className="live-decision__matchup">
        <span className="live-decision__who">
          <span className="live-decision__role">打者</span>
          <strong>{moment.batterName}</strong>
          <FormMark form={forms[moment.batterId]} />
          {bats && <span className="live-decision__hand">{bats}打</span>}
          <span className="live-decision__line">{battingLine(season, moment.batterId)}</span>
          <Line text={batterSplitText(season?.batterLine(moment.batterId) ?? null, throws)} />
          <Line text={versus} className="live-decision__line live-decision__versus" />
        </span>
        <span className="live-decision__who">
          <span className="live-decision__role">投手</span>
          <strong>{moment.pitcherName}</strong>
          <FormMark form={forms[moment.pitcherId]} />
          {throws && <span className="live-decision__hand">{throws}投</span>}
          <span className="live-decision__line">この試合{moment.pitcherPitches}球</span>
          <Line text={pitcherSplitText(season?.pitcherLine(moment.pitcherId) ?? null, side)} />
          <EdgeTag edge={batterEdge(bats, throws)} side={batting ? 'batter' : 'pitcher'} />
        </span>
      </div>

      <div className="live-decision__body">
        {batting ? (
          <>
            <div className="live-decision__actions">
              <button
                type="button"
                className="live__button"
                onClick={() => onDecide({ kind: 'swingAway' })}
              >
                打たせる
              </button>
              {moment.canSteal && (
                <button
                  type="button"
                  className="live__button"
                  onClick={() => onDecide({ kind: 'steal' })}
                >
                  盗塁
                </button>
              )}
              {moment.canBunt && (
                <button
                  type="button"
                  className="live__button"
                  onClick={() => onDecide({ kind: 'bunt' })}
                >
                  送りバント
                </button>
              )}
            </div>
            <h3 className="live-decision__list-title">代打</h3>
            {moment.pinchHitterIds?.length ? (
              <ul className="live-decision__list">
                {moment.pinchHitterIds.map((id) => {
                  const candidate = players?.get(id);
                  const candidateBats = batsOf(candidate);
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="live-decision__candidate"
                        onClick={() => onDecide({ kind: 'pinchHit', playerId: id })}
                      >
                        <strong>{candidate?.name ?? id}</strong>
                        <FormMark form={forms[id]} />
                        {candidateBats && (
                          <span className="live-decision__hand">{candidateBats}打</span>
                        )}
                        <span className="live-decision__line">{battingLine(season, id)}</span>
                        <Line text={batterSplitText(season?.batterLine(id) ?? null, throws)} />
                        <EdgeTag edge={batterEdge(candidateBats, throws)} side="batter" />
                        {moment.aiPinchHitterId === id && <AiTag />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="live-decision__empty">代打に出せる選手がいません</p>
            )}
          </>
        ) : (
          <>
            <label className="live-decision__walk">
              <input
                type="checkbox"
                checked={walk}
                onChange={(event) => setWalk(event.target.checked)}
              />
              この打者を申告敬遠する
              {moment.bases[0] && moment.bases[1] && moment.bases[2] && (
                <span className="live-decision__warn">（押し出しで1点）</span>
              )}
            </label>
            <div className="live-decision__actions">
              <button
                type="button"
                className="live__button"
                onClick={() => onDecide({ kind: 'pitch', pitcherId: null, walk })}
              >
                続投
                {moment.aiPitcherId === null && <AiTag />}
              </button>
            </div>
            <h3 className="live-decision__list-title">継投</h3>
            {moment.relieverIds?.length ? (
              <ul className="live-decision__list">
                {moment.relieverIds.map((id) => {
                  const reliever = players?.get(id);
                  const relieverThrows = throwsOf(reliever);
                  // The batter's side against this reliever (a switch hitter turns round).
                  const facing = battingSide(bats, relieverThrows);
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="live-decision__candidate"
                        onClick={() => onDecide({ kind: 'pitch', pitcherId: id, walk })}
                      >
                        <strong>{reliever?.name ?? id}</strong>
                        <FormMark form={forms[id]} />
                        {relieverThrows && (
                          <span className="live-decision__hand">{relieverThrows}投</span>
                        )}
                        <span className="live-decision__line">{pitchingLine(season, id)}</span>
                        <FatigueTag fatigue={moment.fatigue?.[id]} />
                        {recentOutings && <RecentTag outings={recentOutings(id)} />}
                        <Line text={pitcherSplitText(season?.pitcherLine(id) ?? null, facing)} />
                        <EdgeTag edge={batterEdge(bats, relieverThrows)} side="pitcher" />
                        {moment.aiPitcherId === id && <AiTag />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="live-decision__empty">登板できる投手がいません</p>
            )}
          </>
        )}
      </div>

      <div className="live-decision__footer">
        <span className="live-decision__ai-plan">AIの予定：{aiPlan}</span>
        <button
          type="button"
          className="live__button live__button--primary"
          onClick={() => onDecide({ kind: 'auto' })}
        >
          おまかせ
        </button>
      </div>
    </div>
  );
}
