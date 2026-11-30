import { useState } from 'react';

import { normalizedTrainPolicy, TRAIN_POLICY_LABEL, trainPoliciesFor } from '../../engine';
import type { Player, Team, TrainPolicyId } from '../../engine';
import { Button, Card, SectionTitle, SegmentedControl } from '../ui';

/** Young players are the ones a training focus still has years to shape. */
const YOUNG_AGE = 25;

const optionsFor = (isPitcher: boolean) =>
  trainPoliciesFor(isPitcher).map((id) => ({ id, label: TRAIN_POLICY_LABEL[id] }));

function policySummary(players: Player[]): string {
  const counts = new Map<TrainPolicyId, number>();
  for (const player of players) {
    const policy = normalizedTrainPolicy(player.trainPolicy, player.isP);
    counts.set(policy, (counts.get(policy) ?? 0) + 1);
  }
  return [...counts].map(([policy, count]) => `${TRAIN_POLICY_LABEL[policy]}${count}人`).join('・');
}

/** 練習方針 for every own player aged 25 or under, 一軍 and 二軍 alike, in one step. */
export function TrainingPolicyBulkCard({
  team,
  onApply,
}: {
  team: Team;
  onApply(team: Team): void;
}) {
  const [fielderPolicy, setFielderPolicy] = useState<TrainPolicyId>('balanced');
  const [pitcherPolicy, setPitcherPolicy] = useState<TrainPolicyId>('balanced');
  const [message, setMessage] = useState<string | null>(null);
  const youngFielders = team.fielders.filter((player) => player.age <= YOUNG_AGE);
  const youngPitchers = team.pitchers.filter((player) => player.age <= YOUNG_AGE);

  const apply = () => {
    const assign = (policy: TrainPolicyId) => (player: Player) =>
      player.age <= YOUNG_AGE && player.trainPolicy !== policy
        ? { ...player, trainPolicy: policy }
        : player;
    onApply({
      ...team,
      fielders: team.fielders.map(assign(fielderPolicy)),
      pitchers: team.pitchers.map(assign(pitcherPolicy)),
    });
    setMessage(
      `野手${youngFielders.length}人を「${TRAIN_POLICY_LABEL[fielderPolicy]}」、投手${youngPitchers.length}人を「${TRAIN_POLICY_LABEL[pitcherPolicy]}」にしました。`,
    );
  };

  return (
    <Card className="training-bulk" ariaLabel="若手の練習方針の一括設定">
      <SectionTitle>若手の練習方針</SectionTitle>
      <p className="training-bulk__lead">
        {YOUNG_AGE}
        歳以下の選手（一軍・二軍とも）の練習方針をまとめて設定します。一人ずつの設定は、選手詳細の「成長の記録」から変えられます。
      </p>
      <div className="training-bulk__row">
        <div className="training-bulk__label">
          <span>野手</span>
          <small>
            {youngFielders.length}人
            {youngFielders.length ? `（現在 ${policySummary(youngFielders)}）` : ''}
          </small>
        </div>
        <SegmentedControl<TrainPolicyId>
          options={optionsFor(false)}
          value={fielderPolicy}
          onChange={setFielderPolicy}
          ariaLabel="若手野手の練習方針"
        />
      </div>
      <div className="training-bulk__row">
        <div className="training-bulk__label">
          <span>投手</span>
          <small>
            {youngPitchers.length}人
            {youngPitchers.length ? `（現在 ${policySummary(youngPitchers)}）` : ''}
          </small>
        </div>
        <SegmentedControl<TrainPolicyId>
          options={optionsFor(true)}
          value={pitcherPolicy}
          onChange={setPitcherPolicy}
          ariaLabel="若手投手の練習方針"
        />
      </div>
      <div className="training-bulk__actions">
        <Button
          onClick={apply}
          disabled={!youngFielders.length && !youngPitchers.length}
          ariaLabel="25歳以下の選手の練習方針を一括設定"
        >
          一括設定
        </Button>
        {message && (
          <span className="training-bulk__message" role="status">
            {message}
          </span>
        )}
      </div>
    </Card>
  );
}
