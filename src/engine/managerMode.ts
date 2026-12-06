import { MANAGER_MODE_FREQUENCY } from '../data';
import type { BaseState, ManagerChoice, ManagerMoment, Side } from './types';

/**
 * 采配モード: the user calls the 勝負所 of a game the user's club plays, and the AI makes
 * every other call. A managed game is played from a fixed seed; each call is applied when
 * the game is played again from that seed, so everything before it stays as it was, and
 * おまかせ plays the game the AI would have played.
 */

/** The user's club in a managed game, and the calls made so far (the n-th answers the
 * n-th moment; a moment beyond them is left to the AI). */
export interface GameManager {
  side: Side;
  choices: readonly ManagerChoice[];
  /** How often the game stops (the user's setting; ふつう when left out). */
  frequency?: ManagerFrequency;
}

/** 多め / ふつう / 少なめ. */
export type ManagerFrequency = keyof typeof MANAGER_MODE_FREQUENCY;

export const MANAGER_FREQUENCY_LABEL: Record<ManagerFrequency, string> = {
  many: '多め',
  normal: 'ふつう',
  few: '少なめ',
};

/** The rule for when the game stops, at this frequency. */
export const managerRule = (frequency: ManagerFrequency = 'normal') =>
  MANAGER_MODE_FREQUENCY[frequency];

const leadText = (lead: number): string =>
  lead === 0 ? '同点' : lead > 0 ? `${lead}点リード` : `${-lead}点ビハインド`;

/** When a managed game stops at this frequency, for the settings and the first-time guide:
 * 「7回以降、同点〜2点ビハインドの攻撃と同点〜3点リードの守備（各回2度まで）」. */
export function describeManagerFrequency(frequency: ManagerFrequency = 'normal'): string {
  const rule = managerRule(frequency);
  const batting = `${leadText(rule.batting.maximumLead)}〜${leadText(rule.batting.minimumLead)}`;
  const fielding = `${leadText(rule.fielding.minimumLead)}〜${leadText(rule.fielding.maximumLead)}`;
  return `${rule.fromInning}回以降、${batting}の攻撃と${fielding}の守備（各回${rule.perHalfInning}度まで）`;
}

export const AUTO_CHOICE: ManagerChoice = { kind: 'auto' };

/** The play-by-play's reason for a move the user made. */
export const MANAGER_REASON = {
  pinchHit: '監督の采配',
  steal: '監督の采配：盗塁のサイン',
  bunt: '監督の采配：送りバント',
  swingAway: '監督の采配：打たせる',
  hold: '監督の采配：自重',
  relieve: '監督の采配：継投',
  intentionalWalk: '監督の采配：申告敬遠',
} as const;

const scoringPosition = (bases: BaseState): boolean => Boolean(bases[1] || bases[2]);

/** Whether the user's club at bat has reached a 勝負所: late, tied or a little behind, a
 * runner in scoring position or on first with nobody out. `inning` counts from 0. */
export function isBattingMoment(
  situation: {
    inning: number;
    lead: number;
    outs: number;
    bases: BaseState;
  },
  frequency: ManagerFrequency = 'normal',
): boolean {
  const rule = managerRule(frequency);
  return (
    situation.inning + 1 >= rule.fromInning &&
    situation.lead >= rule.batting.minimumLead &&
    situation.lead <= rule.batting.maximumLead &&
    (scoringPosition(situation.bases) || (Boolean(situation.bases[0]) && situation.outs === 0))
  );
}

/** Whether the user's club in the field has reached a 勝負所: late, tied or a little
 * ahead, and the AI would change pitchers or a runner is in scoring position with fewer
 * than two out. */
export function isFieldingMoment(
  situation: {
    inning: number;
    lead: number;
    outs: number;
    bases: BaseState;
    aiChange: boolean;
  },
  frequency: ManagerFrequency = 'normal',
): boolean {
  const rule = managerRule(frequency);
  return (
    situation.inning + 1 >= rule.fromInning &&
    situation.lead >= rule.fielding.minimumLead &&
    situation.lead <= rule.fielding.maximumLead &&
    (situation.aiChange || (scoringPosition(situation.bases) && situation.outs < 2))
  );
}

/** The call for the next moment: the user's, or 'auto'. */
export function choiceFor(manager: GameManager, index: number): ManagerChoice {
  return manager.choices[index] ?? AUTO_CHOICE;
}

/** Whether two calls are the same. */
export function sameChoice(first: ManagerChoice, second: ManagerChoice): boolean {
  return JSON.stringify(first) === JSON.stringify(second);
}

/** The calls to play a game again with, once the call at `index` is made: those before it
 * kept, those after it dropped (the game from there on is a different one). */
export function choicesWith(
  choices: readonly ManagerChoice[],
  index: number,
  choice: ManagerChoice,
): ManagerChoice[] {
  const next = choices.slice(0, index);
  while (next.length < index) next.push(AUTO_CHOICE);
  next.push(choice);
  return next;
}

/** The moments of a managed game, by where they come in the play-by-play. */
export function momentKey(moment: Pick<ManagerMoment, 'inning' | 'isBot' | 'playIndex'>): string {
  return `${moment.inning}:${moment.isBot ? 1 : 0}:${moment.playIndex}`;
}
