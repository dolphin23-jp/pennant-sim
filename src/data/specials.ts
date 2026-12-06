import type { SpecialAbility } from '../engine/types';
const defineSpecial = (
  id: string,
  n: string,
  c: string,
  p: number,
  tierMax = 5,
  rarity: 'normal' | 'gold' = 'normal',
): SpecialAbility => ({ id, n, c, p, tierMax, rarity });
export const PS = [
  defineSpecial('nobi', 'ノビ○', '#4CAF50', 0.12),
  defineSpecial('heavy', '重い球', '#78909C', 0.1),
  defineSpecial('kire', 'キレ○', '#29B6F6', 0.1),
  defineSpecial('po', 'ピンチ◎', '#66BB6A', 0.08),
  defineSpecial('px', 'ピンチ×', '#EF5350', 0.08),
  defineSpecial('low', '低め○', '#26A69A', 0.09),
  defineSpecial('cnr', 'コーナー○', '#7E57C2', 0.08),
  defineSpecial('ldo', '先頭打者○', '#66BB6A', 0.07),
  defineSpecial('ldx', '先頭打者×', '#EF5350', 0.07),
  defineSpecial('gb', 'ゴロ打たせ○', '#8D6E63', 0.09),
  defineSpecial('kk', '奪三振', '#29B6F6', 0.08),
  defineSpecial('tough', '疲れにくい', '#66BB6A', 0.07),
  defineSpecial('kk_gold', 'ドクターK', '#FFD54F', 0.02, 1, 'gold'),
  defineSpecial('kire_gold', '怪童', '#FFD54F', 0.015, 1, 'gold'),
  defineSpecial('heavy_gold', '怪物球威', '#FFD54F', 0.015, 1, 'gold'),
  defineSpecial('cnr_gold', '精密機械', '#FFD54F', 0.015, 1, 'gold'),
  defineSpecial('po_gold', '魂のエース', '#FFD54F', 0.012, 1, 'gold'),
];
export const BS = [
  defineSpecial('avg', 'アベレージ', '#4CAF50', 0.1),
  defineSpecial('spray', '広角打法', '#4CAF50', 0.09),
  defineSpecial('co', 'チャンス◎', '#66BB6A', 0.09),
  defineSpecial('cx', 'チャンス×', '#EF5350', 0.08),
  defineSpecial('eye', '選球眼○', '#42A5F5', 0.09),
  defineSpecial('pull', 'プルヒッター', '#FF7043', 0.08),
  defineSpecial('run', '走塁センス', '#FF9800', 0.08),
  defineSpecial('sb', '盗塁○', '#FF9800', 0.07),
  defineSpecial('bnt', 'バント○', '#90A4AE', 0.08),
  defineSpecial('oppo', '流し打ち', '#AB47BC', 0.07),
  defineSpecial('fbo', '初球○', '#66BB6A', 0.08),
  defineSpecial('fbx', '初球×', '#EF5350', 0.07),
  defineSpecial('slugger_gold', 'アーチスト', '#FFD54F', 0.06, 1, 'gold'),
  defineSpecial('avg_gold', '安打製造機', '#FFD54F', 0.015, 1, 'gold'),
  defineSpecial('spray_gold', '芸術的流し打ち', '#FFD54F', 0.015, 1, 'gold'),
  defineSpecial('eye_gold', '選球の達人', '#FFD54F', 0.015, 1, 'gold'),
  defineSpecial('sb_gold', '電光石火', '#FFD54F', 0.015, 1, 'gold'),
];
export const CS2 = [
  defineSpecial('iron', '鉄人', '#9E9E9E', 0.06),
  defineSpecial('win', '勝負強さ', '#FF9800', 0.08),
  defineSpecial('ace', '対エース○', '#FFD700', 0.06),
];
export const CATCH_SP = [
  defineSpecial('ld_art', '配球の妙', '#CE93D8', 0.06),
  defineSpecial('strong_arm', '強肩', '#78909C', 0.1),
];
export const ALL_SPECIALS = [...PS, ...BS, ...CS2, ...CATCH_SP];
export const SPECIAL_INDEX = Object.fromEntries(ALL_SPECIALS.map((s) => [s.id, s])) as Record<
  string,
  SpecialAbility
>;

export const SPECIAL_DESCRIPTIONS: Record<string, string> = {
  nobi: '球威で空振りを奪いやすくなり、奪三振率が上がります。',
  heavy: '打球をゴロにしやすくし、外野まで運ばれる本塁打を抑えます。',
  kire: '変化球の切れで空振りを奪いやすくなります。',
  po: '得点圏に走者を背負った場面で奪三振率が上がります。',
  px: '得点圏に走者を背負った場面で奪三振率が下がります。',
  low: '低めへ集めてゴロを打たせやすくします。',
  cnr: 'コーナーへ投げ分け、与四球を減らします。',
  ldo: '各イニングの先頭打者に対して奪三振率が上がります。',
  ldx: '各イニングの先頭打者に対して奪三振率が下がります。',
  gb: 'ゴロを打たせる割合が大きく上がります。',
  kk: '決め球で空振りを奪いやすくなり、奪三振率が上がります。',
  tough: '登板中のスタミナ消耗が緩やかになります。',
  kk_gold: '圧倒的な決め球で奪三振率を大きく上げます。',
  kire_gold: '鋭い変化球で奪三振率を大きく上げます。',
  heavy_gold: '非常に重い球で本塁打を大きく抑えます。',
  cnr_gold: '抜群の制球で与四球を大きく減らします。',
  po_gold: '得点圏に走者を背負った場面で奪三振率を大きく上げます。',
  avg: 'インプレーの打球が安打になる確率を上げます。',
  spray: 'センター方向を中心に打ち分け、安打確率を上げます。',
  co: '得点圏に走者がいる場面で三振しにくくなります。',
  cx: '得点圏に走者がいる場面で三振しやすくなります。',
  eye: '四球を選びやすくなります。',
  pull: '引っ張り方向とフライの割合が増え、長打を狙いやすくなります。',
  run: '走者として追加の塁を狙いやすくなります。',
  sb: '一塁走者のとき盗塁を仕掛ける頻度が上がります。',
  bnt: '犠打を試みる頻度と成功率が上がります。',
  oppo: '流し方向の打球が増え、ゴロで安打を狙いやすくなります。',
  fbo: '早いカウントで打球にしやすく、四球は少なくなります。',
  fbx: '早いカウントで打球にしにくく、四球は増えます。',
  slugger_gold: 'パワーが高いほど、本塁打になる確率をさらに引き上げます。',
  avg_gold: 'インプレーの打球が安打になる確率を大きく上げます。',
  spray_gold: '広角への打ち分けで安打確率を大きく上げます。',
  eye_gold: '卓越した選球眼で四球を大きく増やします。',
  sb_gold: '盗塁の成功率を大きく上げます。',
  iron: '登板の間の疲労回復を速め、連投や間隔の短い登板でも疲れが残りにくくなります。',
  win: '得点圏に走者がいる場面で安打確率を上げます。',
  ace: '能力の高い投手を相手にしたとき不利を軽減します。',
  ld_art: '捕手として投手を導き、三振・四球・本塁打の抑制を助けます。',
  strong_arm: '捕手・野手の送球力を高め、盗塁阻止や走者進塁の抑止に役立ちます。',
};

/**
 * 8c: 鉄人, 勝負強さ and 対エース○ come to pitchers and position players alike, but each works
 * on one side only: 鉄人 on a pitcher's recovery between outings, the other two at the plate,
 * where no pitcher stands (every game uses the DH). The other side reads what it does not do.
 */
const SPECIAL_DESCRIPTIONS_FOR_PITCHERS: Readonly<Record<string, string>> = {
  win: '打者としての能力（得点圏での安打確率が上がる）です。投手が打席に立つことはないため、投球には効果がありません。',
  ace: '打者としての能力（好投手を相手にした不利を軽減する）です。投手が打席に立つことはないため、投球には効果がありません。',
};
const SPECIAL_DESCRIPTIONS_FOR_FIELDERS: Readonly<Record<string, string>> = {
  iron: '投手としての能力（登板の間の疲労回復が速まる）です。野手の疲労の回復には効果がありません。',
};

/** A special ability's explanation for this player: a pitcher's or a position player's. */
export function specialDescription(id: string, isPitcher: boolean): string {
  return (
    (isPitcher ? SPECIAL_DESCRIPTIONS_FOR_PITCHERS : SPECIAL_DESCRIPTIONS_FOR_FIELDERS)[id] ??
    SPECIAL_DESCRIPTIONS[id] ??
    '試合中の能力判定へ補正を加えます。'
  );
}
