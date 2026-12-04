import { useState } from 'react';

import { TIRED_FATIGUE, type ManagerChoice, type ManagerMoment, type Player } from '../../engine';
import { averageText } from '../../engine/statsFormat';
import { FormMark } from './LiveLineupCard';
import { momentSituation } from './managerMoment';
import type { SeasonBefore } from './liveLineups';

type Hand = '右' | '左' | '両';

const batsOf = (player: Player | undefined): Hand | null => player?.hand?.bat ?? null;
const throwsOf = (player: Player | undefined): '右' | '左' | null => player?.hand?.th ?? null;

/** Whether the batter has the platoon edge on the pitcher (a switch hitter always does). */
function batterEdge(bats: Hand | null, throws: '右' | '左' | null): boolean | null {
  if (!bats || !throws) return null;
  return bats === '両' || bats !== throws;
}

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
  // `edge` is the batter's: the pitcher has it the other way round.
  const good = side === 'batter' ? edge : !edge;
  return (
    <span
      className={`live-decision__edge live-decision__edge--${good ? 'good' : 'bad'}`}
      title={good ? '左右の相性で有利' : '左右の相性で不利'}
    >
      {good ? '相性◎' : '相性△'}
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
  onDecide,
}: {
  moment: ManagerMoment;
  players?: ReadonlyMap<string, Player>;
  season: SeasonBefore | null;
  onDecide(choice: ManagerChoice): void;
}) {
  const [walk, setWalk] = useState(false);
  const batter = players?.get(moment.batterId);
  const pitcher = players?.get(moment.pitcherId);
  const bats = batsOf(batter);
  const throws = throwsOf(pitcher);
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
    <div className="live-decision" role="dialog" aria-labelledby="live-decision-title">
      <div className="live-decision__header">
        <h2 id="live-decision-title" className="live-decision__title">
          {batting ? '勝負所・攻撃' : '勝負所・守備'}
        </h2>
        <span className="live-decision__situation">{momentSituation(moment)}</span>
      </div>

      <div className="live-decision__matchup">
        <span className="live-decision__who">
          <span className="live-decision__role">打者</span>
          <strong>{moment.batterName}</strong>
          <FormMark form={forms[moment.batterId]} />
          {bats && <span className="live-decision__hand">{bats}打</span>}
          <span className="live-decision__line">{battingLine(season, moment.batterId)}</span>
        </span>
        <span className="live-decision__who">
          <span className="live-decision__role">投手</span>
          <strong>{moment.pitcherName}</strong>
          <FormMark form={forms[moment.pitcherId]} />
          {throws && <span className="live-decision__hand">{throws}投</span>}
          <span className="live-decision__line">この試合{moment.pitcherPitches}球</span>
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
