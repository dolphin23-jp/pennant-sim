import { useEffect, useRef, useState } from 'react';

import { TINFO } from '../../data';
import { prepareForReload } from '../../state/gameState';
import { useSettings } from '../../state/settings';
import {
  SAVE_SLOTS,
  clearSaveSlot,
  downloadSaveSlot,
  getActiveSaveSlot,
  importSaveFileToSlot,
  listSaveSlots,
  SAVE_IMPORT_FAILURE_MESSAGE,
  setActiveSaveSlot,
  type SaveSlot,
  type SaveSlotSummary,
} from '../../state/storage';
import { Button } from '../ui';
import { useConfirm } from '../ConfirmDialog';

/** A saved slot in words: the club and the year (「巨人 2031年」). */
function slotContents(summary: SaveSlotSummary): string {
  const team = summary.playerTeam ? TINFO[summary.playerTeam].ab : '未選択';
  return `${team} ${summary.year ?? '-'}年`;
}

export function SaveSlotControls({
  beforeExport,
  warnBeforeSwitch = false,
  unsavedProgress = null,
  deferLoad = false,
  allowClear = false,
  onSlotChange,
  onActiveSlotCleared,
}: {
  beforeExport?: () => Promise<boolean>;
  warnBeforeSwitch?: boolean;
  /** What the game has not saved yet (the game's progressAtRisk), or null when everything is
   * saved: the switch warns of a loss only when there is one to lose (8c). */
  unsavedProgress?: string | null;
  /**
   * When true, picking a slot in the dropdown only targets it for the other actions
   * (JSON export/import, and the caller's own load/new-game buttons) - it does NOT
   * immediately reload into that slot's save. Without this, merely browsing slots on
   * the title screen silently resumed whatever game was saved there, so there was never
   * a chance to press "start new" before the old save had already loaded. Renders an
   * explicit "続きから読み込む" button instead.
   */
  deferLoad?: boolean;
  /** Renders a destructive "この枠を初期化" button that wipes the selected slot's data.
   * Always confirms regardless of any "skip confirmations" preference - unlike switching
   * or overwriting a slot, this can't be undone by picking a different slot afterward. */
  allowClear?: boolean;
  /** Fires whenever the targeted slot changes, so a parent (e.g. the title screen's
   * "start new game" button) knows which slot to act on. */
  onSlotChange?(slot: SaveSlot): void;
  /** Fires only when the slot just cleared was the *active* slot (the one actually
   * loaded), so a parent can reset its in-memory game state - otherwise the next
   * autosave would silently recreate the save that was just wiped. Clearing any other
   * slot needs no such reaction, since nothing in memory is backed by it. */
  onActiveSlotCleared?(): void;
}) {
  const { skipConfirmations } = useSettings();
  const confirm = useConfirm();
  const [activeSlot, setActiveSlot] = useState<SaveSlot>(1);
  const [selectedSlot, setSelectedSlot] = useState<SaveSlot>(1);
  const [summaries, setSummaries] = useState<SaveSlotSummary[]>([]);
  const [status, setStatus] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([getActiveSaveSlot(), listSaveSlots()]).then(([slot, slots]) => {
      if (!active) return;
      setActiveSlot(slot);
      setSelectedSlot(slot);
      onSlotChange?.(slot);
      setSummaries(slots);
    });
    return () => {
      active = false;
    };
    // Only run once on mount - `onSlotChange` is a fresh closure each render and
    // including it would re-fire this effect (and the callback) on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = async () => setSummaries(await listSaveSlots());
  const selectedSummary = summaries.find((summary) => summary.slot === selectedSlot);

  const handleSlotChange = async (slot: SaveSlot) => {
    if (!deferLoad) {
      const target = summaries.find((summary) => summary.slot === slot);
      const targetText = target?.exists
        ? `スロット${slot}（${slotContents(target)}）のセーブを読み込みます。`
        : `スロット${slot}は空きです。切り替えるとタイトル画面に戻り、このスロットで新しいゲームを始められます。`;
      if (
        warnBeforeSwitch &&
        slot !== activeSlot &&
        !skipConfirmations &&
        !(await confirm({
          title: `スロット${slot}へ切り替えますか？`,
          // 8c: the loss is named only when there is one; otherwise the current game is safe.
          message: unsavedProgress
            ? `${targetText}${unsavedProgress}`
            : `${targetText}いまのゲームは保存済みで、スロット${activeSlot}に残ります。`,
          confirmLabel: '切り替える',
          danger: Boolean(unsavedProgress),
        }))
      )
        return;
      prepareForReload();
      await setActiveSaveSlot(slot);
      setActiveSlot(slot);
      setSelectedSlot(slot);
      onSlotChange?.(slot);
      window.location.reload();
      return;
    }
    setSelectedSlot(slot);
    onSlotChange?.(slot);
  };

  const handleLoadSelected = async () => {
    prepareForReload();
    await setActiveSaveSlot(selectedSlot);
    window.location.reload();
  };

  const handleExport = async () => {
    if (beforeExport && !(await beforeExport())) {
      setStatus('保存に失敗したため書き出しを中止しました');
      return;
    }
    const success = await downloadSaveSlot(selectedSlot);
    setStatus(success ? `スロット${selectedSlot}を書き出しました` : '書き出せるセーブがありません');
    await refresh();
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    if (
      selectedSummary?.exists &&
      !skipConfirmations &&
      !(await confirm({
        title: `スロット${selectedSlot}を上書きしますか？`,
        message: `スロット${selectedSlot}のセーブをアップロードした内容で上書きします。`,
        confirmLabel: '上書きする',
        danger: true,
      }))
    )
      return;
    const outcome = await importSaveFileToSlot(file, selectedSlot);
    // 8c: say why a file was refused (not a save, damaged, from a newer version, or storage).
    setStatus(
      outcome.ok
        ? `スロット${selectedSlot}へ読み込みました`
        : SAVE_IMPORT_FAILURE_MESSAGE[outcome.reason],
    );
    if (outcome.ok) {
      prepareForReload();
      await setActiveSaveSlot(selectedSlot);
      window.location.reload();
    }
  };

  const handleClear = async () => {
    if (
      !(await confirm({
        title: `スロット${selectedSlot}を削除しますか？`,
        message: `スロット${selectedSlot}のセーブデータを完全に削除します。この操作は元に戻せません。`,
        confirmLabel: '削除する',
        danger: true,
      }))
    )
      return;
    const wasActiveSlot = selectedSlot === activeSlot;
    const success = await clearSaveSlot(selectedSlot);
    setStatus(success ? `スロット${selectedSlot}を初期化しました` : '初期化に失敗しました');
    if (success) {
      if (wasActiveSlot) onActiveSlotCleared?.();
      await refresh();
    }
  };

  return (
    <div aria-label="セーブスロット操作" className="save-slot-controls">
      <label className="ui-field ui-field--inline">
        セーブ枠
        <select
          aria-label="使用するセーブスロット"
          className="ui-select"
          value={selectedSlot}
          onChange={(event) => void handleSlotChange(Number(event.target.value) as SaveSlot)}
        >
          {SAVE_SLOTS.map((slot) => {
            const summary = summaries.find((candidate) => candidate.slot === slot);
            return (
              <option key={slot} value={slot}>
                スロット{slot} — {summary?.exists ? slotContents(summary) : '空き'}
                {/* The slot the game autosaves to (and resumes from), not a load in progress;
                    an empty one is where the next game will be saved (8c). */}
                {slot === activeSlot ? (summary?.exists ? '（使用中）' : '（次の保存先）') : ''}
              </option>
            );
          })}
        </select>
      </label>
      {deferLoad && (
        <Button
          onClick={() => void handleLoadSelected()}
          disabled={!selectedSummary?.exists}
          color="var(--color-surface-muted)"
          ariaLabel={`スロット${selectedSlot}のセーブを読み込んで続きから再開`}
        >
          続きから読み込む
        </Button>
      )}
      <Button
        onClick={() => void handleExport()}
        disabled={!selectedSummary?.exists && !beforeExport}
        color="var(--color-surface-muted)"
        ariaLabel={`スロット${selectedSlot}をセーブファイル（.json.gz）として書き出す`}
      >
        ファイルに書き出す
      </Button>
      <Button
        onClick={() => fileInput.current?.click()}
        color="var(--color-surface-muted)"
        ariaLabel={`セーブファイル（.json.gz または .json）をスロット${selectedSlot}へ読み込む`}
      >
        ファイルから読み込む
      </Button>
      {allowClear && (
        <Button
          onClick={() => void handleClear()}
          disabled={!selectedSummary?.exists}
          color="var(--color-danger)"
          ariaLabel={`スロット${selectedSlot}のセーブデータを初期化`}
        >
          この枠を初期化
        </Button>
      )}
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json,application/gzip,.gz"
        hidden
        aria-label="読み込むセーブファイル"
        onChange={(event) => {
          void handleImport(event.target.files?.[0]);
          event.currentTarget.value = '';
        }}
      />
      <span className="inline-status" role="status" aria-live="polite">
        {status}
      </span>
    </div>
  );
}
