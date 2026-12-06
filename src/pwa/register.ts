/**
 * 7.3 オフライン: register the build's service worker (sw.js, written by the Vite config),
 * so the game opens again without a network once it has been opened online. Only a built
 * game has one; the dev server serves its files fresh.
 */
export function registerOfflineWorker(): void {
  if (!import.meta.env.PROD || typeof navigator === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .catch(() => {
        // Offline play is a convenience: a refusal (a private window, a blocked origin)
        // leaves the game as it was.
      });
  };
  // After the page has loaded, so the worker's downloads never compete with the game's.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
