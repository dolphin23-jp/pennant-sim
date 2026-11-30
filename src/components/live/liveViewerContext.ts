import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from 'react';

/** Opens the live viewer on one of the user's recent games (null closes it). Games whose
 * play-by-play is no longer kept cannot be watched. */
export const OpenLiveViewerContext = createContext<(gameId: string | null) => void>(() => {});

export const useOpenLiveViewer = () => useContext(OpenLiveViewerContext);

/** The game the live viewer is showing, or null while it is closed. Screens behind it keep
 * that game's result to themselves until the viewer closes. */
export const LiveGameIdContext = createContext<string | null>(null);

export const useLiveGameId = () => useContext(LiveGameIdContext);

/** Plays the user's next game as 観戦する ('watch') or 結果だけ ('result') do. */
export type PlayNextGame = (mode: 'watch' | 'result') => void;

// The season screen's game bar lends its next-game action to the live viewer, which sits
// outside the screens (App renders it): one bar is mounted at a time.
let playNextGame: PlayNextGame | null = null;
const listeners = new Set<() => void>();

function setPlayNextGame(next: PlayNextGame | null) {
  playNextGame = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The game bar's next-game action for the viewer's end panel; null when no bar is shown
 * (the postseason, the offseason). */
export const useLiveNextGame = (): PlayNextGame | null =>
  useSyncExternalStore(
    subscribe,
    () => playNextGame,
    () => null,
  );

/** Lends `play` to the live viewer's 次の試合へ while the calling component is mounted. */
export function useProvideLiveNextGame(play: PlayNextGame): void {
  const latest = useRef(play);
  useEffect(() => {
    latest.current = play;
  });
  useEffect(() => {
    const handler: PlayNextGame = (mode) => latest.current(mode);
    setPlayNextGame(handler);
    return () => {
      if (playNextGame === handler) setPlayNextGame(null);
    };
  }, []);
}
