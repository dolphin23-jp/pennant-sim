import { useEffect, useState, type ReactNode } from 'react';

import {
  NOTICE_KIND_LABEL,
  NOTICE_KIND_ORDER,
  useSettings,
  type Theme,
} from '../../state/settings';
import {
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  DIFFICULTY_RULES,
  type Difficulty,
} from '../../engine/difficulty';
import { Button, SectionTitle, SegmentedControl, Switch } from '../ui';
import {
  MANAGER_FREQUENCY_LABEL,
  describeManagerFrequency,
  type ManagerFrequency,
} from '../../engine/managerMode';
import { SOUND_PREVIEW, sound } from '../../audio/sound';
import { storageUsage } from '../../state/storage';
import { SKIP_STOP_KINDS, SKIP_STOP_LABEL } from '../../state/skipStops';
import { AiArticleSettings } from './AiArticleSettings';
import { SaveSlotControls } from './SaveSlotControls';
import { useConfirm } from '../ConfirmDialog';
import { useOpenGlossary } from '../glossaryContext';
import { ModalShell } from './ModalShell';

const MANAGER_FREQUENCIES: readonly ManagerFrequency[] = ['many', 'normal', 'few'];

const THEME_OPTIONS = [
  { id: 'dark' as Theme, label: 'ダーク' },
  { id: 'light' as Theme, label: 'ライト' },
];

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)}GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/** How much of the browser's storage the saves use, where the browser says. */
function StorageUsageLine() {
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => {
    let active = true;
    void storageUsage().then((value) => {
      if (active) setUsage(value);
    });
    return () => {
      active = false;
    };
  }, []);
  if (!usage || usage.quota <= 0) return null;
  const share = usage.usage / usage.quota;
  return (
    <div className="storage-usage">
      このサイトの保存領域：{formatBytes(usage.usage)}／上限 約{formatBytes(usage.quota)}（
      {(share * 100).toFixed(share < 0.01 ? 2 : 1)}%）
      <div
        className="storage-usage__bar"
        role="meter"
        aria-label="保存領域の使用率"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
      >
        <div
          className={`storage-usage__fill${share >= 0.8 ? ' storage-usage__fill--high' : ''}`}
          style={{ width: `${Math.min(100, Math.max(1, share * 100))}%` }}
        />
      </div>
    </div>
  );
}

/** One setting: the label and its description on the left, the control on the right. */
function SettingRow({
  label,
  description,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="settings-sheet__row">
      <div>
        <div className="settings-sheet__label">{label}</div>
        {description && <div className="settings-sheet__description">{description}</div>}
      </div>
      {children}
    </div>
  );
}

/**
 * 難易度. 7.3: a change in the middle of a season says what it costs (that season counts for
 * no difficulty) and when each rule switches, and asks first. Shown only with a game going,
 * inside the app's confirmation provider.
 */
function DifficultySetting({
  difficulty,
  onChange,
  describeChange,
  skipConfirmations,
}: {
  difficulty: Difficulty;
  onChange(difficulty: Difficulty): void;
  describeChange?(next: Difficulty): { title: string; message: string } | null;
  skipConfirmations: boolean;
}) {
  const confirm = useConfirm();
  const change = async (next: Difficulty) => {
    const cost = describeChange?.(next) ?? null;
    if (
      cost &&
      !skipConfirmations &&
      !(await confirm({ ...cost, confirmLabel: '変更する', cancelLabel: '変えない' }))
    )
      return;
    onChange(next);
  };
  return (
    <SettingRow label="難易度" description={DIFFICULTY_RULES[difficulty].summary}>
      <SegmentedControl
        options={DIFFICULTIES.map((id) => ({ id, label: DIFFICULTY_RULES[id].label }))}
        value={difficulty}
        onChange={(next) => void change(next)}
        ariaLabel="難易度"
      />
    </SettingRow>
  );
}

export function SettingsSheet({
  debugMode,
  onToggleDebugMode,
  hasActiveGame,
  difficulty,
  onChangeDifficulty,
  describeDifficultyChange,
  worldSeed,
  onSaveCurrent,
  unsavedProgress = null,
  onActiveSlotCleared,
  onClose,
}: {
  debugMode: boolean;
  onToggleDebugMode(): void;
  hasActiveGame: boolean;
  /** The career's 難易度; shown with a game going. */
  difficulty?: Difficulty;
  onChangeDifficulty?(difficulty: Difficulty): void;
  /** What a change to `next` costs now (in the middle of a season), asked before it is
   * made; null when it costs nothing (difficultyChangeConfirmation). */
  describeDifficultyChange?(next: Difficulty): { title: string; message: string } | null;
  /** The world's 乱数シード, shown with a game going (null on a save from before it). */
  worldSeed?: number | null;
  onSaveCurrent?: () => Promise<boolean>;
  /** What the game has not saved yet (progressAtRisk), or null when all is saved. */
  unsavedProgress?: string | null;
  onActiveSlotCleared(): void;
  onClose(): void;
}) {
  const openGlossary = useOpenGlossary();
  const {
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
  } = useSettings();

  return (
    <ModalShell
      onClose={onClose}
      backdropClassName="player-modal-backdrop"
      className="player-modal player-modal--narrow"
      labelledBy="settings-sheet-title"
    >
      <header className="player-modal__header">
        <div>
          <h1 className="player-modal__title" id="settings-sheet-title">
            設定
          </h1>
        </div>
        <Button onClick={onClose} color="var(--color-surface-muted)" ariaLabel="設定を閉じる">
          閉じる
        </Button>
      </header>
      <div className="player-modal__body">
        <section className="settings-sheet__section">
          <SectionTitle>ヘルプ</SectionTitle>
          <SettingRow
            label="用語集"
            description="WAR・潜在OVR・登録抹消・予算などの意味を調べられます。"
          >
            <Button
              onClick={() => {
                onClose();
                openGlossary();
              }}
              color="var(--color-surface-muted)"
            >
              用語集を開く
            </Button>
          </SettingRow>
        </section>
        <section className="settings-sheet__section">
          <SectionTitle>表示</SectionTitle>
          <SettingRow label="テーマ">
            <SegmentedControl
              options={THEME_OPTIONS}
              value={theme}
              onChange={setTheme}
              ariaLabel="テーマ"
            />
          </SettingRow>
        </section>

        {hasActiveGame && onChangeDifficulty && (
          <section className="settings-sheet__section">
            <SectionTitle>ゲーム</SectionTitle>
            <DifficultySetting
              difficulty={difficulty ?? DEFAULT_DIFFICULTY}
              onChange={onChangeDifficulty}
              describeChange={describeDifficultyChange}
              skipConfirmations={skipConfirmations}
            />
            {worldSeed != null && (
              <SettingRow
                label="乱数シード"
                description="新規ゲームでこの数字を入れると、同じ選手と同じ過去の歴史の世界で始められます。"
              >
                <span className="settings-sheet__seed">{worldSeed}</span>
              </SettingRow>
            )}
          </section>
        )}

        <section className="settings-sheet__section">
          <SectionTitle>サウンドと演出</SectionTitle>
          <SettingRow
            label="効果音"
            description="打球音・歓声・オルガン・サイレンなど。音声ファイルは使わず、ブラウザ内で合成します。"
          >
            <Switch
              checked={soundEnabled}
              onChange={(next) => {
                setSoundEnabled(next);
                if (next) {
                  sound.configure(true, volume);
                  sound.unlock();
                  sound.play('chime');
                }
              }}
              ariaLabel="効果音を鳴らす"
            />
          </SettingRow>
          {soundEnabled && (
            <div className="settings-sheet__row">
              <label htmlFor="settings-volume" className="settings-sheet__label">
                音量
              </label>
              <div className="settings-sheet__volume">
                <input
                  id="settings-volume"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(volume * 100)}
                  onChange={(event) => setVolume(Number(event.target.value) / 100)}
                />
                <Button
                  onClick={() => {
                    sound.unlock();
                    SOUND_PREVIEW.forEach((cue, index) =>
                      window.setTimeout(() => sound.play(cue), index * 700),
                    );
                  }}
                  color="var(--color-surface-muted)"
                >
                  試し聴き
                </Button>
              </div>
            </div>
          )}
          <SettingRow
            label="演出を控えめに"
            description="画面の揺れ・紙吹雪・タイトル画面や紙面のアニメーションを止めます。"
          >
            <Switch
              checked={reduceEffects}
              onChange={setReduceEffects}
              ariaLabel="演出を控えめにする"
            />
          </SettingRow>
          <SettingRow
            label="次の試合は観戦を基本にする"
            description="オンなら試合バーの「観戦する」、オフなら「結果だけ」が強調されます。最後に押した方がここに反映されます。観戦では結果を先に見せず、1打席ずつ再生します。スキップやおまかせ進行では開きません。"
          >
            <Switch
              checked={autoLiveWatch}
              onChange={setAutoLiveWatch}
              ariaLabel="次の試合をライブで観戦する"
            />
          </SettingRow>
          <SettingRow
            label="勝負所で采配する"
            description="観戦中、終盤の競った場面（得点圏や継投の判断どころ）で試合が止まり、代打・盗塁・バント・継投・申告敬遠を自分で指示できます。指示しなければ従来どおりAIの采配で進みます。"
          >
            <Switch
              checked={managerMode}
              onChange={setManagerMode}
              ariaLabel="観戦中の勝負所で采配する"
            />
          </SettingRow>
          {managerMode && (
            <SettingRow
              label="采配の頻度"
              description={`${describeManagerFrequency(managerFrequency)}で止まります。次に観戦する試合から反映されます。`}
            >
              <SegmentedControl
                options={MANAGER_FREQUENCIES.map((id) => ({
                  id,
                  label: MANAGER_FREQUENCY_LABEL[id],
                }))}
                value={managerFrequency}
                onChange={setManagerFrequency}
                ariaLabel="采配の頻度"
              />
            </SettingRow>
          )}
        </section>

        <section className="settings-sheet__section">
          <SectionTitle>操作</SectionTitle>
          <SettingRow
            label="確認ダイアログを省略"
            description="新しいゲームの開始やセーブ枠の切替・上書きの確認をスキップします。データを完全に削除する操作は対象外です。"
          >
            <Switch
              checked={skipConfirmations}
              onChange={setSkipConfirmations}
              ariaLabel="確認ダイアログを省略する"
            />
          </SettingRow>
        </section>

        <section className="settings-sheet__section">
          <SectionTitle>スキップの自動停止</SectionTitle>
          <div className="settings-sheet__description settings-sheet__lead">
            「1週」「月末まで」「全試合」で進めている途中に、選んだ出来事が起きた日の試合を終えたところで止まります。
          </div>
          <div className="settings-sheet__checks">
            {SKIP_STOP_KINDS.map((kind) => (
              <label key={kind} className="ui-check">
                <input
                  type="checkbox"
                  checked={skipStops[kind]}
                  onChange={(event) => setSkipStop(kind, event.target.checked)}
                  aria-label={`${SKIP_STOP_LABEL[kind]}で止める`}
                />
                {SKIP_STOP_LABEL[kind]}
              </label>
            ))}
          </div>
        </section>

        <section className="settings-sheet__section">
          <SectionTitle>お知らせの表示</SectionTitle>
          <div className="settings-sheet__description settings-sheet__lead">
            お知らせに表示する種類を選べます。
          </div>
          <div className="settings-sheet__checks">
            {NOTICE_KIND_ORDER.map((kind) => (
              <label key={kind} className="ui-check">
                <input
                  type="checkbox"
                  checked={!hiddenNoticeKinds.has(kind)}
                  onChange={() => toggleNoticeKind(kind)}
                  aria-label={`${NOTICE_KIND_LABEL[kind]}の通知を表示する`}
                />
                {NOTICE_KIND_LABEL[kind]}
              </label>
            ))}
          </div>
        </section>

        {/* 8a: what most players never need (the debug editor, a service of one's own for
            AI articles), folded away at the end. */}
        <section className="settings-sheet__section">
          <details className="disclosure settings-sheet__advanced">
            <summary>詳細設定（上級者向け）</summary>
            <SettingRow
              label="デバッグモード"
              description="選手エディット機能（デバッグ用）の表示切替です。試合結果には影響しません。"
            >
              <Switch checked={debugMode} onChange={onToggleDebugMode} ariaLabel="デバッグモード" />
            </SettingRow>
            <div className="settings-sheet__row settings-sheet__row--stacked">
              <div className="settings-sheet__label">AI記事</div>
              <AiArticleSettings />
            </div>
          </details>
        </section>

        {hasActiveGame && (
          <section className="settings-sheet__section">
            <SectionTitle>セーブデータ管理</SectionTitle>
            <SaveSlotControls
              beforeExport={onSaveCurrent}
              warnBeforeSwitch
              unsavedProgress={unsavedProgress}
              allowClear
              onActiveSlotCleared={onActiveSlotCleared}
            />
            <StorageUsageLine />
          </section>
        )}
      </div>
    </ModalShell>
  );
}
