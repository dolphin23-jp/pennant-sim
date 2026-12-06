import { useMemo, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import { formatManYen } from '../../engine';
import { buildAutoAdvanceEraChronicle } from '../../presentation/prose';
import { buildNarrativeFeed } from '../../narrative/generate';
import type { NarrativeArticle } from '../../narrative/types';
import {
  AUTO_ADVANCE_LOW_TRUST,
  type AutoAdvanceBusiness,
  type AutoAdvanceYear,
} from '../../state/autoAdvanceReport';
import { useGameState } from '../../state/gameState';
import { useOpenNewspaper } from '../newspaper/newspaperContext';
import { Button } from '../ui';
import { ModalShell } from './ModalShell';

/** The 号外 of a year the club won its league or the Japan Series. */
function useExtras(years: readonly AutoAdvanceYear[]): Map<number, NarrativeArticle[]> {
  const game = useGameState();
  const { championHistory, narrativeEvents, playerTeam } = game;
  return useMemo(() => {
    const extras = new Map<number, NarrativeArticle[]>();
    if (!playerTeam) return extras;
    for (const year of years) {
      if (!year.pennant && !year.japanSeries) continue;
      const feed = buildNarrativeFeed(
        {
          gameBoxScores: {},
          achievementHistory: [],
          // Only the club's own title: a lost Japan Series is not its 号外.
          championHistory: championHistory.filter(
            (record) => record.year === year.year && record.champion === playerTeam,
          ),
          awardHistory: [],
          narrativeEvents,
        },
        {
          kinds: ['championship', 'pennantClinch'],
          teamKey: playerTeam,
          year: year.year,
          limit: 4,
        },
      );
      if (feed.articles.length) extras.set(year.year, feed.articles);
    }
    return extras;
  }, [years, championHistory, narrativeEvents, playerTeam]);
}

const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);

/** 8b: the year's business numbers: trust, next season's payroll against the budget, the
 * mid-term plan and the 主力 with their ages (and who can leave next winter). */
function BusinessLines({ business }: { business: AutoAdvanceBusiness }) {
  const { trustBefore, trustAfter, payroll, budget, payrollRank, midTerm, core, coreAge } =
    business;
  const room = budget - payroll;
  return (
    <div className="auto-report__business" aria-label="経営の数字">
      <div className="auto-report__prospects-title">経営</div>
      <dl className="auto-report__lines">
        <div className="auto-report__line">
          <dt>オーナー信頼度</dt>
          <dd className={trustAfter < AUTO_ADVANCE_LOW_TRUST ? 'auto-report__warn' : undefined}>
            {trustBefore == null
              ? trustAfter
              : `${trustBefore} → ${trustAfter}（${signed(trustAfter - trustBefore)}）`}
          </dd>
        </div>
        <div className="auto-report__line">
          <dt>来季の年俸総額</dt>
          <dd>
            {formatManYen(payroll)}／予算 {formatManYen(budget)}
            <span className={room < 0 ? 'auto-report__warn' : undefined}>
              {room < 0 ? `（${formatManYen(-room)}の超過）` : `（残り${formatManYen(room)}）`}
            </span>
            {payrollRank ? `・今季の総額はリーグ${payrollRank}位` : ''}
          </dd>
        </div>
        {midTerm && (
          <div className="auto-report__line">
            <dt>中期計画</dt>
            <dd>{midTerm}</dd>
          </div>
        )}
        {core.length > 0 && (
          <div className="auto-report__line">
            <dt>主力（平均{coreAge}歳）</dt>
            <dd>
              {core.map((player, index) => (
                <span key={player.playerId}>
                  {index > 0 ? '、' : ''}
                  {player.name}（{player.age}歳・OVR {player.ovr}
                  {player.expiring ? (
                    <strong className="auto-report__warn">・来オフ契約満了</strong>
                  ) : null}
                  ）
                </span>
              ))}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function YearRow({
  year,
  extras,
  onOpenExtra,
}: {
  year: AutoAdvanceYear;
  extras: NarrativeArticle[];
  onOpenExtra(article: NarrativeArticle): void;
}) {
  const info = TINFO[year.team];
  const record = year.record;
  return (
    <section
      className={`auto-report__year${year.japanSeries ? ' auto-report__year--champion' : ''}`}
      style={{ '--team-color': info.c } as CSSProperties}
      aria-label={`${year.year}年`}
    >
      <div className="auto-report__year-head">
        <h3 className="auto-report__year-title">{year.year}年</h3>
        <span className="auto-report__result">{year.result}</span>
        {record && (
          <span className="auto-report__record">
            {record.w}勝{record.l}敗{record.d ? `${record.d}分` : ''}
          </span>
        )}
        {year.grade && (
          <span className="auto-report__grade">
            監督評価 {year.grade.grade}（{year.grade.label}）
          </span>
        )}
      </div>
      <dl className="auto-report__lines">
        <div className="auto-report__line">
          <dt>最終順位</dt>
          <dd>
            <ol className="auto-report__order">
              {year.leagueOrder.map((teamKey, index) => (
                <li
                  key={teamKey}
                  className={teamKey === year.team ? 'auto-report__order-own' : undefined}
                >
                  {index + 1}
                  {TINFO[teamKey].ab}
                </li>
              ))}
            </ol>
          </dd>
        </div>
        {year.champion && year.champion !== year.team && (
          <div className="auto-report__line">
            <dt>日本一</dt>
            <dd>{TINFO[year.champion].n}</dd>
          </div>
        )}
        <div className="auto-report__line">
          <dt>タイトル・表彰</dt>
          <dd>{year.honors.length ? year.honors.join('、') : 'なし'}</dd>
        </div>
        {year.moves.map((move) => (
          <div key={move.label} className="auto-report__line">
            <dt>{move.label}</dt>
            <dd>{move.names.join('、')}</dd>
          </div>
        ))}
        {!year.moves.length && (
          <div className="auto-report__line">
            <dt>オフの動き</dt>
            <dd>目立った出入りなし</dd>
          </div>
        )}
      </dl>
      {year.business && <BusinessLines business={year.business} />}
      {year.watchedPlayers && year.watchedPlayers.length > 0 && (
        <div className="auto-report__prospects" aria-label="推し選手・注目若手の成長トラッカー">
          <div className="auto-report__prospects-title">注目若手・推し選手 成長トラッカー</div>
          <div className="auto-report__prospects-grid">
            {year.watchedPlayers.map((wp) => (
              <div key={wp.playerId} className="auto-prospect-card">
                <div className="auto-prospect-card__head">
                  {wp.isFavorite && <span aria-hidden="true">★</span>}
                  <strong>{wp.name}</strong>
                  <span className="auto-prospect-card__age">
                    （{wp.age}歳・{wp.isPitcher ? '投' : '野'}）
                  </span>
                  <span
                    className={`auto-prospect-card__ovr${wp.deltaOvr > 0 ? ' auto-prospect-card__ovr--up' : ''}`}
                  >
                    OVR {wp.ovrBefore}→{wp.ovrAfter}
                    {wp.deltaOvr !== 0 ? `（${wp.deltaOvr > 0 ? '+' : ''}${wp.deltaOvr}）` : ''}
                  </span>
                </div>
                <p className="auto-prospect-card__prose">{wp.prose}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      {extras.length > 0 && (
        <div className="auto-report__extras">
          {extras.map((article) => (
            <Button
              key={article.id}
              onClick={() => onOpenExtra(article)}
              color={info.c}
              ariaLabel={`号外を開く：${article.headline}`}
            >
              {article.kind === 'championship' ? '日本一の号外を開く' : '優勝の号外を開く'}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * What おまかせ進行 did, year by year, once it ends: where the club finished, how far
 * October went, the owner's grade, the club's titles and honors, and the winter's moves
 * (FA, foreign signings, trades, the first-round pick, retirements), with the 号外 of a
 * pennant or a Japan Series title one tap away.
 */
export function AutoAdvanceReport({
  years,
  onClose,
  suspended = false,
}: {
  years: AutoAdvanceYear[];
  onClose(): void;
  /** A 号外 opened from the report is on top: keys and focus are its own until it closes. */
  suspended?: boolean;
}) {
  const openNewspaper = useOpenNewspaper();
  const extras = useExtras(years);
  const first = years[0]!;
  const last = years.at(-1)!;
  const eraChronicle = useMemo(() => buildAutoAdvanceEraChronicle(years), [years]);
  return (
    // Only its 閉じる button closes it, not a press beside it; focus comes back to it after a 号外.
    <ModalShell
      onClose={onClose}
      backdropClassName="auto-report"
      className="auto-report__dialog"
      labelledBy="auto-report-title"
      closeOnBackdrop={false}
      refocusOnTop
      suspended={suspended}
    >
      <header className="auto-report__header">
        <h2 id="auto-report-title">おまかせ進行の結果</h2>
        <p className="auto-report__lead">
          {first.year === last.year ? `${first.year}年` : `${first.year}〜${last.year}年`}の
          {TINFO[first.team].n}
        </p>
        {last.stopReason && (
          <p className="auto-report__stop" role="note">
            {last.stopReason}。{last.year}年の終わりで、おまかせ進行を止めました。
          </p>
        )}
      </header>
      {/* The chronicle scrolls with the years: as a row of its own it took the dialog's
          stretchy row and was squeezed to nothing by a long run of years. */}
      <div className="auto-report__body">
        {eraChronicle && (
          <section className="prose-era-chronicle" aria-label="球団年代記総括">
            <strong>{eraChronicle.title}</strong>
            <p>{eraChronicle.body}</p>
          </section>
        )}
        {years.map((year) => (
          <YearRow
            key={year.year}
            year={year}
            extras={extras.get(year.year) ?? []}
            onOpenExtra={openNewspaper}
          />
        ))}
      </div>
      <footer className="auto-report__footer">
        <Button onClick={onClose}>閉じる</Button>
      </footer>
    </ModalShell>
  );
}
