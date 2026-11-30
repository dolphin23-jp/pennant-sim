import { developmentAgeCoefficient } from '../engine/growth';
import { TRAIN_POLICY_LABEL, TRAINING_FOCUS_LABEL, trainPolicyFocus } from '../engine/training';
import type { GrowthLogEntry, Player, Team, TeamKey } from '../engine/types';
import type { Notice } from './storage';

interface PolicyResult {
  label: string;
  /** Sum of the focus abilities' changes this offseason. */
  gain: number;
  /** "長打力 +3" / "直球対応 +2・変化球対応 +1". */
  text: string;
  declining: boolean;
}

function latestAnnualGrowth(player: Player): GrowthLogEntry | undefined {
  return [...(player.growthLog ?? [])]
    .reverse()
    .find((entry) => entry.type !== 'awakening' && Array.isArray(entry.changes));
}

/** How this offseason's growth went for the abilities his 練習方針 focused on. */
export function trainingPolicyResult(player: Player): PolicyResult | null {
  const entry = latestAnnualGrowth(player);
  if (!entry?.policy) return null;
  const changes = entry.changes ?? [];
  const parts = trainPolicyFocus(entry.policy).map((parameter) => {
    const diff = changes.find((change) => change.param === parameter)?.diff ?? 0;
    return { label: TRAINING_FOCUS_LABEL[parameter] ?? String(parameter), diff };
  });
  return {
    label: TRAIN_POLICY_LABEL[entry.policy],
    gain: parts.reduce((total, part) => total + part.diff, 0),
    text: parts
      .map(
        (part) =>
          `${part.label} ${part.diff > 0 ? '+' : part.diff < 0 ? '−' : '±'}${Math.abs(part.diff)}`,
      )
      .join('・'),
    // Growth ran a year younger than he is now.
    declining: developmentAgeCoefficient(player.age - 1, player.mat) < 0,
  };
}

/** "。練習方針「長打力」：長打力 +3", appended to his growth notice; empty without a focus. */
export function trainingPolicyNote(player: Player): string {
  const result = trainingPolicyResult(player);
  if (!result) return '';
  return `。練習方針「${result.label}」：${result.text}${result.declining ? '（衰えの時期のため効果なし）' : ''}`;
}

const SUMMARY_LIMIT = 8;

/** One notice listing every own player who trained to a focus this offseason. */
export function createTrainingPolicyNotices(
  grownTeam: Team,
  playerTeam: TeamKey,
  year: number,
): Notice[] {
  const results = [...grownTeam.fielders, ...grownTeam.pitchers]
    .map((player) => ({ player, result: trainingPolicyResult(player) }))
    .filter((entry): entry is { player: Player; result: PolicyResult } => entry.result !== null)
    .sort((first, second) => second.result.gain - first.result.gain);
  if (!results.length) return [];
  const listed = results
    .slice(0, SUMMARY_LIMIT)
    .map(
      ({ player, result }) =>
        `${player.name}（${result.label}）${result.text}${result.declining ? '（衰えの時期）' : ''}`,
    );
  const rest = results.length - SUMMARY_LIMIT;
  return [
    {
      id: `training-policy:${year}:${playerTeam}`,
      kind: 'growth',
      title: `練習方針の成果（${results.length}人）`,
      body: `${listed.join(' / ')}${rest > 0 ? ` ほか${rest}人` : ''}`,
      tone: 'info',
      date: `${year}年オフシーズン`,
      teamKey: playerTeam,
    },
  ];
}
