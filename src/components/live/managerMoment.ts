import type { ManagerMoment } from '../../engine';

const OUTS_TEXT = ['無死', '一死', '二死'] as const;

/** 「一・二塁」, 「満塁」, 「走者なし」. */
export function basesText(bases: readonly [boolean, boolean, boolean]): string {
  const names = ['一', '二', '三'].filter((_, index) => bases[index]);
  if (names.length === 3) return '満塁';
  if (!names.length) return '走者なし';
  return `${names.join('・')}塁`;
}

/** 「1点リード」, 「同点」, 「2点ビハインド」, from the user's side. */
export function leadText(lead: number): string {
  if (lead === 0) return '同点';
  return lead > 0 ? `${lead}点リード` : `${-lead}点ビハインド`;
}

/** The situation in one line: 「8回裏 一死二塁 1点ビハインド」. */
export function momentSituation(moment: ManagerMoment): string {
  return `${moment.inning}回${moment.isBot ? '裏' : '表'} ${OUTS_TEXT[moment.outs] ?? ''}${basesText(moment.bases)} ${leadText(moment.lead)}`;
}
