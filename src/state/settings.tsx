import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { sound } from '../audio/sound';
import type { ManagerFrequency } from '../engine/managerMode';
import {
  ADVANCE_STOP_KINDS,
  DEFAULT_ADVANCE_STOPS,
  type AdvanceStopKind,
  type AdvanceStopSettings,
} from './advanceStops';
import { readJsonPreference, readPreference, writePreference } from './preferenceStore';
import {
  DEFAULT_SKIP_STOPS,
  SKIP_STOP_KINDS,
  type SkipStopKind,
  type SkipStopSettings,
} from './skipStops';
import type { Notice } from './storage';

export type Theme = 'dark' | 'light';
export type NoticeKind = NonNullable<Notice['kind']>;

const THEME_KEY = 'pennant-sim-theme';
const SKIP_CONFIRMATIONS_KEY = 'pennant-sim:skipConfirmations';
const HIDDEN_NOTICE_KINDS_KEY = 'pennant-sim:hiddenNoticeKinds';
const SOUND_ENABLED_KEY = 'pennant-sim:soundEnabled';
const VOLUME_KEY = 'pennant-sim:volume';
const REDUCE_EFFECTS_KEY = 'pennant-sim:reduceEffects';
const AUTO_LIVE_WATCH_KEY = 'pennant-sim:autoLiveWatch';
const MANAGER_MODE_KEY = 'pennant-sim:managerMode';
const MANAGER_FREQUENCY_KEY = 'pennant-sim:managerFrequency';
const MANAGER_FREQUENCIES: readonly ManagerFrequency[] = ['many', 'normal', 'few'];
const SKIP_STOPS_KEY = 'pennant-sim:skipStops';
const ADVANCE_STOPS_KEY = 'pennant-sim:advanceStops';

export const NOTICE_KIND_ORDER: NoticeKind[] = [
  'race',
  'achievement',
  'awakening',
  'growth',
  'game',
  'system',
];
export const NOTICE_KIND_LABEL: Record<NoticeKind, string> = {
  race: 'ペナントレース',
  achievement: '記録・メモリアル',
  awakening: '覚醒',
  growth: '成長',
  game: '試合結果',
  system: 'チーム情報',
};

const isTheme = (value: string | null): value is Theme => value === 'dark' || value === 'light';

/** The system's wish, while the user has not chosen (a choice is stored, the default is not,
 * so a later change of the system's setting still shows on the next visit). */
function systemPrefers(query: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.matchMedia?.(query).matches);
  } catch {
    return false;
  }
}

const LIGHT_QUERY = '(prefers-color-scheme: light)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function storedTheme(): Theme | null {
  const saved = readPreference(THEME_KEY);
  return isTheme(saved) ? saved : null;
}

function storedFlag(key: string): boolean | null {
  const saved = readPreference(key);
  return saved === null ? null : saved === '1';
}

function initialManagerFrequency(): ManagerFrequency {
  const saved = readPreference(MANAGER_FREQUENCY_KEY);
  return MANAGER_FREQUENCIES.find((frequency) => frequency === saved) ?? 'normal';
}

/** 8a: the stop conditions as last chosen; a kind not stored yet (one added later) is on. */
function initialSkipStops(): SkipStopSettings {
  const parsed = readJsonPreference(SKIP_STOPS_KEY);
  const stored = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  return Object.fromEntries(
    SKIP_STOP_KINDS.map((kind) => [
      kind,
      typeof stored[kind] === 'boolean' ? stored[kind] : DEFAULT_SKIP_STOPS[kind],
    ]),
  ) as SkipStopSettings;
}

/** 8b: おまかせ進行's stop conditions as last chosen; one not stored yet is on. */
function initialAdvanceStops(): AdvanceStopSettings {
  const parsed = readJsonPreference(ADVANCE_STOPS_KEY);
  const stored = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  return Object.fromEntries(
    ADVANCE_STOP_KINDS.map((kind) => [
      kind,
      typeof stored[kind] === 'boolean' ? stored[kind] : DEFAULT_ADVANCE_STOPS[kind],
    ]),
  ) as AdvanceStopSettings;
}

function initialVolume(): number {
  const saved = readPreference(VOLUME_KEY);
  const value = Number(saved);
  return saved !== null && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.6;
}

function initialHiddenNoticeKinds(): Set<NoticeKind> {
  const parsed = readJsonPreference(HIDDEN_NOTICE_KINDS_KEY);
  if (!Array.isArray(parsed)) return new Set();
  return new Set(
    parsed.filter((kind): kind is NoticeKind => NOTICE_KIND_ORDER.includes(kind as NoticeKind)),
  );
}

/** A flag the user sets: stored when set, read back on the next visit. */
function useFlag(key: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState<boolean>(() => storedFlag(key) ?? fallback);
  const set = useCallback(
    (next: boolean) => {
      setValue(next);
      writePreference(key, next ? '1' : '0');
    },
    [key],
  );
  return [value, set];
}

/** Follows a system setting (dark mode, reduced motion) while `follow` holds. */
function useSystemSetting(query: string, follow: boolean, apply: (matches: boolean) => void) {
  useEffect(() => {
    if (!follow || typeof window === 'undefined') return;
    let list: MediaQueryList | undefined;
    try {
      list = window.matchMedia?.(query);
    } catch {
      return;
    }
    if (!list) return;
    const listener = (event: MediaQueryListEvent) => apply(event.matches);
    list.addEventListener?.('change', listener);
    return () => list?.removeEventListener?.('change', listener);
  }, [query, follow, apply]);
}

interface SettingsContextValue {
  theme: Theme;
  setTheme(theme: Theme): void;
  /** Skips the confirm() prompt before save-management actions (starting a new game,
   * switching/overwriting a save slot) - never applies to destructive, irreversible
   * actions like clearing a slot's data, which always confirm regardless. */
  skipConfirmations: boolean;
  setSkipConfirmations(value: boolean): void;
  hiddenNoticeKinds: Set<NoticeKind>;
  toggleNoticeKind(kind: NoticeKind): void;
  /** Ballpark sounds; off until the user turns them on. */
  soundEnabled: boolean;
  setSoundEnabled(value: boolean): void;
  volume: number;
  setVolume(value: number): void;
  /** No screen shake, confetti or animated transitions. */
  reduceEffects: boolean;
  setReduceEffects(value: boolean): void;
  /** Open the live viewer after each 次の試合. */
  autoLiveWatch: boolean;
  setAutoLiveWatch(value: boolean): void;
  /** 采配モード: a watched game of the user's stops at its 勝負所 for the user's call. */
  managerMode: boolean;
  setManagerMode(value: boolean): void;
  /** How often a managed game stops for a call: 多め／ふつう／少なめ. */
  managerFrequency: ManagerFrequency;
  setManagerFrequency(value: ManagerFrequency): void;
  /** 8a: 自動で止まる条件 of the week, month and season skips. */
  skipStops: SkipStopSettings;
  setSkipStop(kind: SkipStopKind, value: boolean): void;
  /** 8b: what stops おまかせ進行 once a year closes. */
  advanceStops: AdvanceStopSettings;
  setAdvanceStop(kind: AdvanceStopKind, value: boolean): void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

/**
 * Always mounted at the app root (not just while a settings UI is open), since the
 * theme effect below must apply document.documentElement.dataset.theme on every load
 * regardless of whether the user ever opens the settings sheet.
 */
export function SettingsProvider({ children }: { children: ReactNode }) {
  // The theme and 演出を控えめに follow the system until the user picks one.
  const [chosenTheme, setChosenTheme] = useState<Theme | null>(storedTheme);
  const [systemTheme, setSystemTheme] = useState<Theme>(() =>
    systemPrefers(LIGHT_QUERY) ? 'light' : 'dark',
  );
  const followSystemTheme = useCallback(
    (light: boolean) => setSystemTheme(light ? 'light' : 'dark'),
    [],
  );
  useSystemSetting(LIGHT_QUERY, chosenTheme === null, followSystemTheme);
  const theme = chosenTheme ?? systemTheme;
  const setTheme = useCallback((next: Theme) => {
    setChosenTheme(next);
    writePreference(THEME_KEY, next);
  }, []);

  const [chosenReduce, setChosenReduce] = useState<boolean | null>(() =>
    storedFlag(REDUCE_EFFECTS_KEY),
  );
  const [systemReduce, setSystemReduce] = useState<boolean>(() =>
    systemPrefers(REDUCED_MOTION_QUERY),
  );
  useSystemSetting(REDUCED_MOTION_QUERY, chosenReduce === null, setSystemReduce);
  const reduceEffects = chosenReduce ?? systemReduce;
  const setReduceEffects = useCallback((next: boolean) => {
    setChosenReduce(next);
    writePreference(REDUCE_EFFECTS_KEY, next ? '1' : '0');
  }, []);

  const [skipConfirmations, setSkipConfirmations] = useFlag(SKIP_CONFIRMATIONS_KEY, false);
  const [soundEnabled, setSoundEnabledFlag] = useFlag(SOUND_ENABLED_KEY, false);
  const [volume, setVolumeValue] = useState<number>(initialVolume);
  const [autoLiveWatch, setAutoLiveWatch] = useFlag(AUTO_LIVE_WATCH_KEY, false);
  const [managerMode, setManagerMode] = useFlag(MANAGER_MODE_KEY, true);
  const [managerFrequency, setManagerFrequencyValue] =
    useState<ManagerFrequency>(initialManagerFrequency);
  const [hiddenNoticeKinds, setHiddenNoticeKinds] =
    useState<Set<NoticeKind>>(initialHiddenNoticeKinds);
  const [skipStops, setSkipStops] = useState<SkipStopSettings>(initialSkipStops);
  const setSkipStop = useCallback((kind: SkipStopKind, value: boolean) => {
    setSkipStops((current) => {
      const next = { ...current, [kind]: value };
      writePreference(SKIP_STOPS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const [advanceStops, setAdvanceStops] = useState<AdvanceStopSettings>(initialAdvanceStops);
  const setAdvanceStop = useCallback((kind: AdvanceStopKind, value: boolean) => {
    setAdvanceStops((current) => {
      const next = { ...current, [kind]: value };
      writePreference(ADVANCE_STOPS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const setSoundEnabled = setSoundEnabledFlag;
  const setVolume = useCallback((next: number) => {
    setVolumeValue(next);
    writePreference(VOLUME_KEY, String(next));
  }, []);
  const setManagerFrequency = useCallback((next: ManagerFrequency) => {
    setManagerFrequencyValue(next);
    writePreference(MANAGER_FREQUENCY_KEY, next);
  }, []);

  useEffect(() => {
    sound.configure(soundEnabled, volume);
  }, [soundEnabled, volume]);

  useEffect(() => {
    // On the document so every stylesheet can calm its own animations (title art,
    // newspaper, result flash, hover lifts), not just the live viewer that reads the flag.
    document.documentElement.dataset.effects = reduceEffects ? 'reduced' : 'full';
  }, [reduceEffects]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggleNoticeKind = (kind: NoticeKind) => {
    setHiddenNoticeKinds((current) => {
      const next = new Set(current);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      writePreference(HIDDEN_NOTICE_KINDS_KEY, JSON.stringify([...next]));
      return next;
    });
  };

  return (
    <SettingsContext.Provider
      value={{
        theme,
        setTheme,
        skipConfirmations,
        setSkipConfirmations,
        hiddenNoticeKinds,
        toggleNoticeKind,
        soundEnabled,
        setSoundEnabled,
        volume,
        setVolume,
        reduceEffects,
        setReduceEffects,
        autoLiveWatch,
        setAutoLiveWatch,
        managerMode,
        setManagerMode,
        managerFrequency,
        setManagerFrequency,
        skipStops,
        setSkipStop,
        advanceStops,
        setAdvanceStop,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings must be used inside SettingsProvider');
  return value;
}
