import { useEffect, useState, type CSSProperties, type PointerEvent } from 'react';

import { TINFO } from '../../data';
import { prepareForReload, useGameState } from '../../state/gameState';
import { useSettings } from '../../state/settings';
import {
  SAVE_SLOTS,
  getActiveSaveSlot,
  listSaveSlots,
  setActiveSaveSlot,
  type SaveSlot,
  type SaveSlotSummary,
} from '../../state/storage';
import { useConfirm } from '../ConfirmDialog';
import { Button } from '../ui';
import { SaveSlotControls } from '../widgets/SaveSlotControls';
import { TeamCrest } from '../widgets/TeamCrest';

/** Camera flashes in the stands of title-stands.webp: x %, y % of the picture, delay in s. */
const TITLE_FLASHES: readonly (readonly [number, number, number])[] = [
  [7, 52, 0.4],
  [16, 49, 3.1],
  [27, 51, 1.7],
  [38, 50, 5.2],
  [46, 54, 2.6],
  [57, 50, 4.4],
  [66, 52, 0.9],
  [76, 49, 3.8],
  [86, 51, 2.1],
  [93, 55, 5.8],
  [8, 72, 2.9],
  [91, 70, 4.9],
];

/**
 * The floodlight banks of title-stands.webp, found by their brightest lamps when the picture
 * was cut into layers (docs/asset-credits.md): left, top, right, bottom in % of the picture.
 * Each lights up in turn, left to right, as the title opens.
 */
const TITLE_LIGHTS: readonly (readonly [number, number, number, number])[] = [
  [0.0, 11.8, 4.9, 36.4],
  [12.3, 27.9, 22.6, 52.5],
  [21.1, 21.4, 25.2, 42.9],
  [21.1, 27.9, 31.4, 52.5],
  [29.9, 27.9, 40.2, 52.5],
  [32.4, 25.2, 38.0, 45.8],
  [61.9, 24.5, 67.6, 46.1],
  [59.7, 27.9, 70.1, 52.5],
  [68.6, 27.9, 79.0, 52.5],
  [74.9, 20.7, 78.8, 43.2],
  [77.5, 27.9, 87.9, 52.5],
  [95.0, 12.1, 100.0, 35.7],
];

/** The picture's layers drift against each other with the pointer: -1 to 1 on each axis. */
function trackParallax(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return;
  const { innerWidth, innerHeight } = window;
  if (!innerWidth || !innerHeight) return;
  const x = (event.clientX / innerWidth) * 2 - 1;
  const y = (event.clientY / innerHeight) * 2 - 1;
  event.currentTarget.style.setProperty('--title-px', x.toFixed(3));
  event.currentTarget.style.setProperty('--title-py', y.toFixed(3));
}

const updatedText = (time: number | null): string =>
  time
    ? new Date(time).toLocaleString('ja-JP', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

function SlotCard({
  slot,
  summary,
  active,
  onContinue,
  onStartNew,
}: {
  slot: SaveSlot;
  summary: SaveSlotSummary | undefined;
  active: boolean;
  onContinue(): void;
  onStartNew(): void;
}) {
  const teamKey = summary?.exists && summary.playerTeam ? summary.playerTeam : null;
  const team = teamKey ? TINFO[teamKey] : null;
  return (
    <article
      className={`title-slot${team ? ' title-slot--used' : ''}`}
      style={team ? ({ '--title-slot-color': team.c } as CSSProperties) : undefined}
      aria-label={`スロット${slot}`}
    >
      <header className="title-slot__header">
        <span className="title-slot__number">SLOT {slot}</span>
        {active && <span className="title-slot__active">前回のプレイ</span>}
      </header>
      {summary?.exists ? (
        <>
          <div className="title-slot__club">
            {teamKey && <TeamCrest teamKey={teamKey} size={34} className="title-slot__crest" />}
            <div className="title-slot__team">{team?.n ?? 'チーム未選択'}</div>
          </div>
          <div className="title-slot__meta">
            {summary.year ? `${summary.year}年シーズン` : ''}
            {summary.updatedAt ? ` ・ ${updatedText(summary.updatedAt)} 保存` : ''}
          </div>
          <div className="title-slot__actions">
            <Button
              onClick={onContinue}
              ariaLabel={`スロット${slot}のセーブを読み込んで続きから再開`}
            >
              続きから
            </Button>
            <Button
              onClick={onStartNew}
              color="var(--color-surface-muted)"
              ariaLabel={`スロット${slot}で新規ゲームを開始`}
            >
              新しく始める
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="title-slot__empty">空き</div>
          <div className="title-slot__meta">新しい球団の歴史を始められます</div>
          <div className="title-slot__actions">
            <Button onClick={onStartNew} ariaLabel={`スロット${slot}で新規ゲームを開始`}>
              新しく始める
            </Button>
          </div>
        </>
      )}
    </article>
  );
}

/**
 * The game's front door: a night ballpark, the scoreboard logo, and the three save slots
 * as cards, each showing whose history it holds. JSON export and import sit behind a
 * disclosure, since they are maintenance rather than play.
 */
export function TitleScreen() {
  const game = useGameState();
  const { skipConfirmations } = useSettings();
  const confirm = useConfirm();
  const [summaries, setSummaries] = useState<SaveSlotSummary[]>([]);
  const [activeSlot, setActive] = useState<SaveSlot | null>(null);
  // Reachable via "タイトルへ戻る" mid-game: the previous game is still live in memory,
  // so offer to jump straight back to it instead of only offering to reload from disk.
  const canResume = Boolean(game.teams && game.playerTeam);

  useEffect(() => {
    let live = true;
    void Promise.all([listSaveSlots(), getActiveSaveSlot()]).then(([slots, slot]) => {
      if (!live) return;
      setSummaries(slots);
      setActive(slot);
    });
    return () => {
      live = false;
    };
  }, []);

  const handleContinue = async (slot: SaveSlot) => {
    prepareForReload();
    await setActiveSaveSlot(slot);
    window.location.reload();
  };

  const handleStartNew = async (slot: SaveSlot) => {
    const exists = summaries.find((summary) => summary.slot === slot)?.exists;
    if (
      exists &&
      !skipConfirmations &&
      !(await confirm({
        title: `スロット${slot}で新しいゲームを始めますか？`,
        message: 'チームを選ぶと、このスロットの今のセーブは上書きされます。',
        confirmLabel: '新しいゲームへ',
        danger: true,
      }))
    )
      return;
    game.startNewGame(slot);
  };

  // Back to the screen the title was opened from (the postseason or offseason in progress
  // included), never to a step that was already finished.
  const handleResume = () => game.resumeFromTitle();

  const resumeTeam = canResume && game.playerTeam ? TINFO[game.playerTeam] : null;

  return (
    <main className="title-screen" aria-label="スタート画面" onPointerMove={trackParallax}>
      <div className="stadium-backdrop title-stage" aria-hidden="true">
        {/* One generated ballpark cut into layers (showpiece.css): the sky, the stands with
            the field, and the floodlights alone, which come on bank by bank. The layers
            drift apart with the pointer. */}
        <div className="title-stage__picture">
          <span className="title-stage__layer title-stage__layer--sky" />
          <div className="title-stage__near">
            <span className="title-stage__layer title-stage__layer--stands" />
            <span className="title-stage__lights">
              {TITLE_LIGHTS.map(([left, top, right, bottom], index) => (
                <i
                  key={index}
                  style={
                    {
                      '--light-clip': `inset(${top}% ${100 - right}% ${100 - bottom}% ${left}%)`,
                      '--delay': `${0.35 + index * 0.11}s`,
                    } as CSSProperties
                  }
                />
              ))}
            </span>
            {/* Camera flashes in the stands (art-direction.css). */}
            <span className="title-flashes">
              {TITLE_FLASHES.map(([x, y, delay], index) => (
                <i
                  key={index}
                  style={
                    {
                      '--x': `${x}%`,
                      '--y': `${y}%`,
                      '--delay': `${delay + 1.6}s`,
                    } as CSSProperties
                  }
                />
              ))}
            </span>
          </div>
        </div>
        {/* Two floodlight beams that sway (art-direction.css). */}
        <span className="title-beam title-beam--left" />
        <span className="title-beam title-beam--right" />
        <span className="title-stage__shade" />
      </div>
      <div className="title-screen__inner">
        <header className="title-board">
          <p className="title-board__eyebrow">NPB PENNANT SIMULATOR</p>
          <h1 className="title-board__logo">
            <span>PENNANT</span>
            <span className="title-board__logo-accent">SIM</span>
          </h1>
          <p className="title-board__tagline">12球団の歴史を、10年、50年と見届ける。</p>
        </header>

        {game.loadError && (
          <p role="alert" className="title-screen__error">
            {game.loadError}
          </p>
        )}

        {resumeTeam && (
          <div className="title-resume">
            <Button
              onClick={handleResume}
              color={resumeTeam.c}
              ariaLabel="タイトルへ戻る前のゲームを再開"
            >
              {resumeTeam.ab}の{game.season.year}年シーズンに戻る
            </Button>
          </div>
        )}

        <section className="title-slots" aria-label="セーブ枠">
          {SAVE_SLOTS.map((slot) => (
            <SlotCard
              key={slot}
              slot={slot}
              summary={summaries.find((summary) => summary.slot === slot)}
              active={
                slot === activeSlot && Boolean(summaries.find((s) => s.slot === slot)?.exists)
              }
              onContinue={() => void handleContinue(slot)}
              onStartNew={() => void handleStartNew(slot)}
            />
          ))}
        </section>

        <details className="title-manage">
          <summary>セーブの管理（JSONで書き出す・読み込む）</summary>
          <p className="title-manage__note">
            セーブはこのブラウザに保存されます。別の端末へ移すときや控えを取るときは、JSONで書き出してください。
          </p>
          <SaveSlotControls deferLoad />
        </details>
      </div>
    </main>
  );
}
