/**
 * 8b: what stops おまかせ進行 once a year closes, chosen in its panel (and kept like the
 * skips' 自動で止まる条件). Each is judged on the state the year closed with.
 */
export type AdvanceStopKind = 'lowTrust' | 'coreFreeAgency';

export type AdvanceStopSettings = Record<AdvanceStopKind, boolean>;

export const ADVANCE_STOP_KINDS: readonly AdvanceStopKind[] = ['lowTrust', 'coreFreeAgency'];

/** Trust below this stops it (the owner warns of dismissal not far under it). */
export const AUTO_ADVANCE_LOW_TRUST = 40;

export const ADVANCE_STOP_LABEL: Record<AdvanceStopKind, string> = {
  lowTrust: `オーナーの信頼度が${AUTO_ADVANCE_LOW_TRUST}未満`,
  coreFreeAgency: '主力（総合上位5人）が来オフに契約満了',
};

/** Low trust stops by default (the job is at stake). A 主力 entering his last year comes
 * up every year or two, so that stop is the user's choice; the report marks him either way. */
export const DEFAULT_ADVANCE_STOPS: AdvanceStopSettings = {
  lowTrust: true,
  coreFreeAgency: false,
};
