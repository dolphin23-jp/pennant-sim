import { useSyncExternalStore } from 'react';

import { readJsonPreference, writePreference } from '../state/preferenceStore';
import type { NarrativeConnection } from './service';
const KEY = 'pennant-narrative-connection-v1';
let token = '';
export function loadNarrativeConnection(): NarrativeConnection {
  const saved = (readJsonPreference(KEY) ?? {}) as { enabled?: unknown; url?: unknown };
  return {
    enabled: saved.enabled === true,
    url: typeof saved.url === 'string' ? saved.url : '',
    token,
  };
}
let current: NarrativeConnection | null = null;
const listeners = new Set<() => void>();

export function saveNarrativeConnection(value: NarrativeConnection): void {
  token = value.token;
  // Only public connection preferences persist. Credentials never enter a save or bundle.
  writePreference(KEY, JSON.stringify({ enabled: value.enabled, url: value.url }));
  current = { ...value };
  for (const listener of listeners) listener();
}

/** The connection as applied (8a: set in 設定 → 詳細設定, used by the news screen). */
export function useNarrativeConnection(): NarrativeConnection {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (current ??= loadNarrativeConnection()),
    () => (current ??= loadNarrativeConnection()),
  );
}
