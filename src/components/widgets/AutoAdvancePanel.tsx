import { ADVANCE_STOP_KINDS, ADVANCE_STOP_LABEL } from '../../state/advanceStops';
import { useSettings } from '../../state/settings';
import { useConfirm } from '../ConfirmDialog';
import { useAdvanceProgress, useGameState, useSkipProgress } from '../../state/gameState';
import type { AdvanceProgress } from '../../state/gameState';
import { Button, Card, SectionTitle } from '../ui';

const YEAR_OPTIONS = [1, 5, 10] as const;

const PHASES: Array<{ id: NonNullable<AdvanceProgress['phase']>; label: string }> = [
  { id: 'season', label: 'レギュラーシーズン' },
  { id: 'postseason', label: 'ポストシーズン' },
  { id: 'offseason', label: 'オフシーズン' },
];

/** The run in progress: the year and its part, years done, and a way to stop. */
function AutoAdvanceProgress({
  progress,
  onCancel,
}: {
  progress: AdvanceProgress;
  onCancel(): void;
}) {
  const current = PHASES.findIndex((phase) => phase.id === progress.phase);
  // Three parts per year, so the bar moves while a year is played.
  const value = progress.done * PHASES.length + Math.max(0, current);
  const part =
    current < 0
      ? null
      : progress.phase === 'season' && progress.month
        ? `${progress.month}月（${PHASES[current]!.label}）`
        : PHASES[current]!.label;
  return (
    <div className="auto-advance__progress">
      <span role="status" aria-live="polite" className="auto-advance__status">
        <span className="auto-advance__spinner" aria-hidden="true" />
        {progress.saving
          ? '進めた内容を保存しています…'
          : progress.year && part
            ? `${progress.year}年 ${part}を進めています…`
            : '準備しています…'}
        （{progress.done}/{progress.total}年完了）
      </span>
      <progress
        className="auto-advance__bar"
        value={value}
        max={progress.total * PHASES.length}
        aria-hidden="true"
      />
      <ol className="auto-advance__steps" aria-label="この年の進行">
        {PHASES.map((phase, index) => (
          <li
            key={phase.id}
            className={`auto-advance__step${index < current ? ' auto-advance__step--done' : index === current ? ' auto-advance__step--current' : ''}`}
          >
            {phase.label}
          </li>
        ))}
      </ol>
      <div className="auto-advance__actions">
        <Button onClick={onCancel} color="var(--color-surface-muted)">
          この年で止める
        </Button>
      </div>
    </div>
  );
}

/**
 * Hands whole years to the CPU: the rest of the season, the postseason and an offseason in
 * which the user's club is managed like the others. For players who mostly watch the
 * league's history unfold rather than manage every step. Each year is played in three
 * parts with the progress painted between them; the result report opens when it is done.
 * `onFinished` runs once the requested years are done (or stopped), e.g. to open the review.
 */
export function AutoAdvancePanel({ onFinished }: { onFinished?(): void } = {}) {
  const game = useGameState();
  const { skipConfirmations, advanceStops, setAdvanceStop } = useSettings();
  const progress = useAdvanceProgress();
  const skipProgress = useSkipProgress();

  const confirm = useConfirm();

  const start = async (years: number) => {
    if (
      !skipConfirmations &&
      !(await confirm({
        title: `${years}年分をおまかせで進めますか？`,
        message: `自球団のオフシーズン（引退・FA・外国人・ドラフト・戦力整理）もCPUが行います。自球団の選手がトレードに出されることはありません。${
          game.autoFrontOffice
            ? '施設の強化と空いたコーチ枠も、CPU球団と同じ判断でフロントが行います。'
            : '施設とコーチは今のまま動かしません。'
        }`,
        confirmLabel: `${years}年進める`,
      }))
    )
      return;
    void game.advanceYears(years, advanceStops).then(() => onFinished?.());
  };

  return (
    <Card ariaLabel="おまかせ進行">
      <SectionTitle>おまかせ進行</SectionTitle>
      <p className="auto-advance__lead">
        レギュラーシーズン・ポストシーズン・オフシーズンをまとめて進めます。終わると、その間の順位や補強をまとめて表示します。
      </p>
      <label className="auto-advance__switch">
        <input
          type="checkbox"
          checked={game.autoFrontOffice}
          disabled={progress !== null}
          onChange={(event) => game.setAutoFrontOffice(event.target.checked)}
        />
        施設とコーチもフロントに任せる（CPU球団と同じ判断で施設を強化し、空いたコーチ枠を埋めます）
      </label>
      <fieldset className="auto-advance__stops" disabled={progress !== null}>
        <legend>途中で止める条件（年の終わりに確かめます）</legend>
        {ADVANCE_STOP_KINDS.map((kind) => (
          <label key={kind} className="auto-advance__switch">
            <input
              type="checkbox"
              checked={advanceStops[kind]}
              onChange={(event) => setAdvanceStop(kind, event.target.checked)}
            />
            {ADVANCE_STOP_LABEL[kind]}
          </label>
        ))}
      </fieldset>
      {progress ? (
        <AutoAdvanceProgress progress={progress} onCancel={game.cancelAdvance} />
      ) : (
        <nav aria-label="おまかせ進行" className="auto-advance__actions">
          {YEAR_OPTIONS.map((years) => (
            <Button
              key={years}
              onClick={() => void start(years)}
              disabled={skipProgress !== null || game.readOnly}
              color="var(--color-surface-muted)"
              ariaLabel={`${years}年分をおまかせで進める`}
            >
              {years}年進める
            </Button>
          ))}
        </nav>
      )}
    </Card>
  );
}
