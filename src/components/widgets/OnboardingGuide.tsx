import { useEffect } from 'react';

import { GUIDE_STEPS, guideActions, useGuide, type GuideStep } from '../../state/onboarding';
import { useOpenGlossary } from '../glossaryContext';
import { Button, Card } from '../ui';
import { useInaugurationPhase } from './inauguration';

export type GuideTarget = 'lineup' | 'squad' | 'news';

const STEPS: Record<
  GuideStep,
  { title: string; text: string; action?: string; target?: GuideTarget | 'glossary' }
> = {
  game: {
    title: '次の試合を進める',
    text: '画面下のバーの「観戦する」で次の試合を1打席ずつ観戦し、「結果だけ」ですぐに結果を見ます。「1週」「○月末まで」「全試合」でまとめて進めることもできます（主力の故障などが起きると自動で止まります。止まる条件は設定で選べます）。',
  },
  lineup: {
    title: 'オーダーを決める',
    text: '「チーム」の野手編成でスタメンと打順を、投手編成で先発ローテーションと抑えを決めます。',
    action: '野手編成を開く',
    target: 'lineup',
  },
  squad: {
    title: '一軍・二軍を入れ替える',
    text: '「チーム」の一軍・二軍で出場選手登録を入れ替えます。登録から外した選手は10日間戻せないので、入れ替えは計画的に。',
    action: '一軍・二軍を開く',
    target: 'squad',
  },
  news: {
    title: 'ニュースを読む',
    text: '「記録」のニュースで、試合の記事や記録・移籍の話題を読めます。ホームの「今日のストーリー」は、その日いちばんの話題です。',
    action: 'ニュースを開く',
    target: 'news',
  },
  glossary: {
    title: '分からない言葉を調べる',
    text: '点線の下線が付いた言葉はタップすると説明が出ます。メニューの「用語集」では、WAR・潜在OVR・予算などをまとめて調べられます。',
    action: '用語集を開く',
    target: 'glossary',
  },
};

/**
 * はじめてのガイド: five steps on the home tab for a first season — play a game, set the
 * order, move players between the 一軍 and the farm, read the news, look up a word. Each
 * step opens its screen, and doing it ticks it too (a played game, opening the screen or the
 * glossary). Its progress is kept per save. Closed for good with ×. On a new game it waits
 * for the new manager's press conference (InaugurationCeremony) to close, then appears.
 */
export function OnboardingGuide({
  userHasPlayed,
  onOpen,
}: {
  /** The user's club has played a game: the first step is done. */
  userHasPlayed: boolean;
  onOpen(target: GuideTarget): void;
}) {
  const guide = useGuide();
  const openGlossary = useOpenGlossary();
  const inauguration = useInaugurationPhase();

  useEffect(() => {
    if (userHasPlayed) guideActions.complete('game');
  }, [userHasPlayed]);

  const remaining = GUIDE_STEPS.filter((step) => !guide.done.includes(step));
  // The press conference first: the guide never stands beside it.
  if (inauguration !== 'idle' || guide.dismissed || remaining.length === 0) return null;
  const next = remaining[0]!;

  return (
    <Card ariaLabel="はじめてのガイド" className="onboarding-guide">
      <div className="onboarding-guide__head">
        <h2 className="onboarding-guide__title">はじめてのガイド</h2>
        <span className="onboarding-guide__progress">
          {GUIDE_STEPS.length - remaining.length} / {GUIDE_STEPS.length}
        </span>
        <button
          type="button"
          className="onboarding-guide__close"
          onClick={() => guideActions.dismiss()}
          aria-label="ガイドを閉じる（用語集からもう一度表示できます）"
        >
          ×
        </button>
      </div>
      <ol className="onboarding-guide__steps">
        {GUIDE_STEPS.map((step) => {
          const info = STEPS[step];
          const done = guide.done.includes(step);
          const isNext = step === next;
          return (
            <li
              key={step}
              className={`onboarding-guide__step${done ? ' is-done' : ''}${isNext ? ' is-next' : ''}`}
              aria-current={isNext ? 'step' : undefined}
            >
              <span className="onboarding-guide__mark" aria-hidden="true">
                {done ? '✓' : ''}
              </span>
              <div className="onboarding-guide__body">
                <strong>
                  {info.title}
                  {done && <span className="visually-hidden">（済み）</span>}
                </strong>
                {isNext && <p>{info.text}</p>}
                {isNext && (
                  <div className="onboarding-guide__actions">
                    {info.target && info.action && (
                      <Button
                        onClick={() => {
                          guideActions.complete(step);
                          if (info.target === 'glossary') openGlossary();
                          else onOpen(info.target!);
                        }}
                      >
                        {info.action}
                      </Button>
                    )}
                    <Button
                      onClick={() => guideActions.complete(step)}
                      color="var(--color-surface-muted)"
                    >
                      {info.target ? 'あとで' : 'わかった'}
                    </Button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
