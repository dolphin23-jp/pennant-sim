/**
 * The frame a player's card wears (docs/asset-credits.md): bronze, silver, gold, and a
 * holographic legend frame for the very best. Read from the OVR the card shows, so the
 * frame and the lamp beside it never disagree. A fresh league has about one player in ten
 * at 70 or more, one in twelve at 80 or more, and only its handful of stars at 100 or more.
 */
export type CardRarity = 'bronze' | 'silver' | 'gold' | 'legend';

export const CARD_RARITY_FLOOR: Readonly<Record<Exclude<CardRarity, 'bronze'>, number>> = {
  silver: 70,
  gold: 80,
  legend: 100,
};

export const CARD_RARITY_LABEL: Readonly<Record<CardRarity, string>> = {
  bronze: 'BRONZE',
  silver: 'SILVER',
  gold: 'GOLD',
  legend: 'LEGEND',
};

export function cardRarity(ovr: number): CardRarity {
  if (ovr >= CARD_RARITY_FLOOR.legend) return 'legend';
  if (ovr >= CARD_RARITY_FLOOR.gold) return 'gold';
  if (ovr >= CARD_RARITY_FLOOR.silver) return 'silver';
  return 'bronze';
}

/** What the badge's tooltip says the frame means. */
export function cardRarityNote(rarity: CardRarity): string {
  switch (rarity) {
    case 'legend':
      return `レジェンド：OVR ${CARD_RARITY_FLOOR.legend}以上`;
    case 'gold':
      return `ゴールド：OVR ${CARD_RARITY_FLOOR.gold}以上`;
    case 'silver':
      return `シルバー：OVR ${CARD_RARITY_FLOOR.silver}以上`;
    default:
      return `ブロンズ：OVR ${CARD_RARITY_FLOOR.silver}未満`;
  }
}
