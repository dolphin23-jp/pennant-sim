import { useEffect, useState } from 'react';

/** The width below which tables give way to compact rows (player-tables.css). */
export const PHONE_TABLE_QUERY = '(max-width: 640px)';

/** Whether a media query matches, read at once on the first render so a list never draws
 * both its table and its cards. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.(query).matches),
  );
  useEffect(() => {
    const list = typeof window !== 'undefined' ? window.matchMedia?.(query) : undefined;
    if (!list) return;
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** How many rows a phone list shows at a time. */
export const PHONE_PAGE_SIZE = 30;

/**
 * The first `pageSize` rows, then more on request; a new `resetKey` (another filter or
 * sort) starts again from the first page.
 */
export function usePaged<T>(
  items: readonly T[],
  resetKey: string,
  pageSize = PHONE_PAGE_SIZE,
): { shown: readonly T[]; remaining: number; showMore(): void } {
  const [page, setPage] = useState({ key: resetKey, count: pageSize });
  const count = page.key === resetKey ? page.count : pageSize;
  return {
    shown: items.slice(0, count),
    remaining: Math.max(0, items.length - count),
    showMore: () => setPage({ key: resetKey, count: count + pageSize }),
  };
}
