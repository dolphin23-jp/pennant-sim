import { createContext } from 'react';

/** Opens a postseason game's box score (by game id) from any series card, in the same
 * game-detail modal as a regular-season game. */
export const OpenGameContext = createContext<(gameId: string) => void>(() => undefined);
