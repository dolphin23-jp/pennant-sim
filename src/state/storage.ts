/**
 * The save system's public face. The implementation lives in ./save: the save's shapes and
 * keys (types), the browser stores (backends), reading older saves (migrate), the chunked
 * v4 world archive (root, archive, cleanup) and the slot operations the game calls (slots).
 * Everything the game, the tests and the scripts import comes from here.
 */
export {
  ACTIVE_SAVE_SLOT_KEY,
  LEGACY_MIGRATED_KEY,
  LEGACY_SAVE_KEY,
  SAVE_KEY,
  SAVE_SLOTS,
  SAVE_STORAGE_VERSION,
  createEmptyPitcherPlan,
  createEmptyRotations,
  quarantineSaveKey,
} from './save/types';
export type {
  AnnouncedPace,
  ChampionLineupEntry,
  ChampionRecord,
  GameSaveData,
  Notice,
  PitcherPlan,
  SaveSlot,
  SaveSlotSummary,
  SeasonState,
  StorageBackend,
} from './save/types';
export {
  createResilientStorageBackend,
  getActiveSaveSlot,
  requestPersistentBrowserStorage,
  setActiveSaveSlot,
} from './save/backends';
export { migrateSaveData } from './save/migrate';
export { RATINGS_REVISION } from './save/migrate/ratings';
export { migrateTeamsSpecialSchema } from './save/migrate/club';
export { withEstimatedRunsForGeneratedSeasons } from './save/migrate/history';
export { migrateRandomState } from './save/migrate/season';
export type { PersistOptions } from './save/archive';
export {
  classifySaveError,
  clearSaveSlot,
  downloadSaveData,
  downloadSaveSlot,
  exportSaveData,
  exportSaveFile,
  importSaveBytes,
  importSaveData,
  importSaveFileToSlot,
  importSaveToSlot,
  readSaveBytes,
  readSaveText,
  SAVE_IMPORT_FAILURE_MESSAGE,
  listSaveSlots,
  loadGame,
  loadGameFromSlot,
  migrateLegacySaveToSlotOne,
  saveGame,
  saveGameToSlot,
  storageUsage,
  trySaveGame,
  trySaveGameToSlot,
} from './save/slots';
export type {
  SaveFailureKind,
  SaveImportFailure,
  SaveImportOutcome,
  SaveOutcome,
  SaveReadResult,
} from './save/slots';
