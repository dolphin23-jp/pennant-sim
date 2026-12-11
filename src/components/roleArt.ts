import roleCatcher from '../assets/role-catcher.webp';
import roleInfielder from '../assets/role-infielder.webp';
import roleOutfielder from '../assets/role-outfielder.webp';
import roleReliever from '../assets/role-reliever.webp';
import roleSlugger from '../assets/role-slugger.webp';
import roleStarter from '../assets/role-starter.webp';
import type { Player } from '../engine/types';

/** The six action pictures behind a player's card (docs/asset-credits.md). */
export type RoleArt = 'starter' | 'reliever' | 'catcher' | 'infielder' | 'outfielder' | 'slugger';

const ROLE_ART_IMAGES: Record<RoleArt, string> = {
  starter: roleStarter,
  reliever: roleReliever,
  catcher: roleCatcher,
  infielder: roleInfielder,
  outfielder: roleOutfielder,
  slugger: roleSlugger,
};

/**
 * Which picture a player's card opens on: a starter (or a pitcher with no role yet) on the
 * mound, a reliever or closer coming out of the bullpen, a catcher behind the plate, a middle infielder or third
 * baseman diving, an outfielder at the wall, and a first baseman (or a player with no
 * position yet) at the plate.
 */
export function roleArtFor(player: Pick<Player, 'isP' | 'role' | 'pos'>): RoleArt {
  if (player.isP) {
    return player.role === 'リリーフ' || player.role === 'クローザー' ? 'reliever' : 'starter';
  }
  switch (player.pos) {
    case '捕手':
      return 'catcher';
    case '二塁手':
    case '遊撃手':
    case '三塁手':
      return 'infielder';
    case '左翼手':
    case '中堅手':
    case '右翼手':
      return 'outfielder';
    default:
      return 'slugger';
  }
}

export function roleArtSrc(art: RoleArt): string {
  return ROLE_ART_IMAGES[art];
}
