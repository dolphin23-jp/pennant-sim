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
export function saveNarrativeConnection(value: NarrativeConnection): void {
  token = value.token;
  // Only public connection preferences persist. Credentials never enter a save or bundle.
  writePreference(KEY, JSON.stringify({ enabled: value.enabled, url: value.url }));
}
