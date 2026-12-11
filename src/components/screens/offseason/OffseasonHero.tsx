import type { OffseasonPhase } from '../../../state/offseasonProgress';
import { useSettings } from '../../../state/settings';
import { BackToTitleButton, NewGameButton } from '../../ui';
import { HeaderMenu } from '../../widgets/HeaderMenu';
import { SeasonDrift } from '../../widgets/SeasonDrift';

export type { OffseasonPhase };

const OFFSEASON_STEPS: Array<{ id: OffseasonPhase; label: string }> = [
  { id: 'growth', label: '成長' },
  { id: 'retire', label: '契約・引退' },
  { id: 'fa', label: 'FA' },
  { id: 'foreign', label: '外国人' },
  { id: 'trade', label: 'トレード' },
  { id: 'draft', label: 'ドラフト' },
];

function OffseasonStepper({ phase }: { phase: OffseasonPhase }) {
  const currentIndex = OFFSEASON_STEPS.findIndex((step) => step.id === phase);
  return (
    <ol aria-label="オフシーズンの進行状況" className="offseason-stepper">
      {OFFSEASON_STEPS.map((step, index) => {
        const state =
          index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'upcoming';
        return (
          <li key={step.id} className="offseason-stepper__item">
            <span
              aria-current={state === 'current' ? 'step' : undefined}
              className={`offseason-stepper__step offseason-stepper__step--${state}`}
            >
              {state === 'done' ? (
                <span aria-hidden="true">✓</span>
              ) : (
                <span aria-hidden="true" className="offseason-stepper__dot" />
              )}
              {step.label}
            </span>
            {index < OFFSEASON_STEPS.length - 1 && (
              <span aria-hidden="true" className="offseason-stepper__arrow">
                →
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** The offseason scene header with its step tracker and メニュー. */
export function OffseasonHero({
  year,
  phase,
  onStartNewGame,
  onGoToTitle,
  atRisk = null,
}: {
  year: number;
  phase: OffseasonPhase;
  onStartNewGame(): void;
  onGoToTitle(): void;
  /** Why leaving for the title could lose progress now (asked first), or null. */
  atRisk?: string | null;
}) {
  const { reduceEffects } = useSettings();
  return (
    <header className="offseason-hero">
      {/* The step's own picture: a new key per step fades the next one in (art-direction.css). */}
      <div
        key={phase}
        className={`offseason-hero__art offseason-hero__art--${phase}`}
        aria-hidden="true"
      />
      {/* Snow over the winter's steps; the last leaves of autumn over the draft in October. */}
      {!reduceEffects && <SeasonDrift season={phase === 'draft' ? 'autumn' : 'snow'} />}
      <div className="offseason-hero__top">
        <div>
          <h1 className="offseason-hero__title">{year}年オフシーズン</h1>
          <p className="offseason-hero__lead">
            成長・契約と引退・FA・外国人・トレード・ドラフトの順に進めます。
          </p>
        </div>
        <HeaderMenu>
          <NewGameButton onStartNewGame={onStartNewGame} />
          <BackToTitleButton onGoToTitle={onGoToTitle} atRisk={atRisk} />
        </HeaderMenu>
      </div>
      <OffseasonStepper phase={phase} />
    </header>
  );
}
