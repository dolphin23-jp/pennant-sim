import { createContext } from 'react';

import type { GameBoxScore } from '../../../engine';

/** Opens a postseason game's box score from any series card. */
export const OpenGameContext = createContext<(box: GameBoxScore) => void>(() => undefined);
