import {
  developmentAgeCoefficient,
  normalizedTrainPolicy,
  TRAIN_POLICY_LABEL,
  TRAINING_FOCUS_LABEL,
  trainPoliciesFor,
  trainPolicyFocus,
} from '../../engine';
import type { Player, TrainPolicyId } from '../../engine';
import { useGameState } from '../../state/gameState';
import { trainingPolicyResult } from '../../state/trainingNotices';
import { SegmentedControl } from '../ui';

function focusText(policy: TrainPolicyId): string {
  return trainPolicyFocus(policy)
    .map((parameter) => TRAINING_FOCUS_LABEL[parameter] ?? String(parameter))
    .join('・');
}

/** 練習方針 for one of the user's own players, shown under 成長の記録. */
export function TrainingPolicyControls({
  player,
  onUpdatePlayer,
}: {
  player: Player;
  onUpdatePlayer(player: Player): void;
}) {
  const game = useGameState();
  // The offseason screen works on its own copy of the rosters until it completes, so a
  // change made there would be lost; the policy is set during the season instead.
  const editable = game.screen !== 'offseason';
  const current = normalizedTrainPolicy(player.trainPolicy, player.isP);
  const declining = developmentAgeCoefficient(player.age, player.mat) < 0;
  const last = trainingPolicyResult(player);
  const options = trainPoliciesFor(player.isP).map((id) => ({
    id,
    label: TRAIN_POLICY_LABEL[id],
    ariaLabel: `練習方針を「${TRAIN_POLICY_LABEL[id]}」にする`,
  }));

  return (
    <div className="training-policy" aria-label={`${player.name}の練習方針`}>
      <div className="training-policy__head">
        <h3 className="training-policy__title">練習方針</h3>
        <span className="training-policy__focus">
          {current === 'balanced' ? '全体を均等に伸ばす' : `重点：${focusText(current)}`}
        </span>
      </div>
      {editable ? (
        <SegmentedControl
          options={options}
          value={current}
          onChange={(policy) => {
            if (policy !== current) onUpdatePlayer({ ...player, trainPolicy: policy });
          }}
          ariaLabel="練習方針"
        />
      ) : (
        <p className="training-policy__locked">
          現在は「{TRAIN_POLICY_LABEL[current]}」。オフシーズン中は変更できません。
        </p>
      )}
      <p className="training-policy__note">
        オフの成長で、重点能力の伸びが+30%、その他の能力の伸びが−10%になります。衰えが始まった選手や、潜在能力の上限に届いた能力には効果がありません。
      </p>
      {declining && current !== 'balanced' && (
        <p className="training-policy__warn">
          衰えの時期に入っているため、次のオフは方針の効果がありません。
        </p>
      )}
      {last && (
        <p className="training-policy__last">
          前回のオフ（{last.label}）：{last.text}
          {last.declining ? '（衰えの時期のため効果なし）' : ''}
        </p>
      )}
    </div>
  );
}
