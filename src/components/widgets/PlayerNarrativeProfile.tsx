import { useEffect, useMemo, useState } from 'react';

import { TINFO } from '../../data';
import { type Player, type TeamKey } from '../../engine';
import {
  buildContractRenewalNote,
  buildPlayerDirectoryBlurb,
  buildPlayerEpithet,
  buildSabermetricsDiagnostic,
  describeConversionStory,
} from '../../presentation/prose';
import { loadNarrativeConnection } from '../../narrative/connection';
import { buildPlayerNarrativeProfile } from '../../narrative/playerProfile';
import { narrativeArticleService } from '../../narrative/service';
import type { ArticleSnapshot, Quality } from '../../narrative/protocol';
import type { NarrativeArticle } from '../../narrative/types';
import { useGameState } from '../../state/gameState';
import { ArticleDateLine } from './ArticleDateLine';
import { Button, Card, EmptyState, SectionTitle } from '../ui';

function profileAsOfDate(year: number, schedule: Array<{ date: string; played: boolean }>): string {
  const valid = schedule
    .map((game) => game.date)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  const played = schedule
    .filter((game) => game.played && /^\d{4}-\d{2}-\d{2}$/.test(game.date))
    .map((game) => game.date)
    .sort();
  return played.at(-1) ?? valid[0] ?? `${year}-01-01`;
}

function activeTeamKey(player: Player): TeamKey | null {
  const key = String(player.tk);
  return Object.prototype.hasOwnProperty.call(TINFO, key) ? (key as TeamKey) : null;
}

export function PlayerNarrativeProfile({ player }: { player: Player }) {
  const game = useGameState();
  const [connection] = useState(loadNarrativeConnection);
  const [request, setRequest] = useState<{ quality: Quality; revision: number; force: boolean }>({
    quality: 'standard',
    revision: 0,
    force: false,
  });
  const [rendered, setRendered] = useState<NarrativeArticle | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const worldId = game.worldId;
  const recordNarrativeArticle = game.recordNarrativeArticle;
  const teamKey = activeTeamKey(player);
  const asOfDate = profileAsOfDate(game.season.year, game.season.schedule);

  const profile = useMemo(
    () =>
      teamKey
        ? buildPlayerNarrativeProfile({
            player,
            teamKey,
            seasonYear: game.season.year,
            asOfDate,
            yearlyStats: game.yearlyStats,
            championHistory: game.championHistory,
            currentSeason: game.leagueAccumulated[player.id],
          })
        : null,
    [
      player,
      teamKey,
      game.season.year,
      asOfDate,
      game.yearlyStats,
      game.championHistory,
      game.leagueAccumulated,
    ],
  );

  const stored = useMemo(
    () => (profile ? (game.narrativeArticles[String(profile.article.year)] ?? []) : []),
    [profile, game.narrativeArticles],
  );

  useEffect(() => {
    setRendered(profile?.article ?? null);
    setStatus('');
    setBusy(false);
    setRequest({ quality: 'standard', revision: 0, force: false });
  }, [profile]);

  useEffect(() => {
    if (!profile || !connection.enabled || profile.packet.story.depth === 'brief') return;
    let active = true;
    setBusy(true);
    const renderConnection = request.force ? connection : { ...connection, token: '' };
    void narrativeArticleService
      .render(
        profile.article,
        profile.packet,
        worldId,
        stored,
        renderConnection,
        request.quality,
        request.revision,
        request.force,
      )
      .then((result) => {
        if (!active) return;
        setRendered(result.article);
        setStatus(
          result.snapshot
            ? result.status === 'generated'
              ? 'AI選手名鑑'
              : '保存済みAI選手名鑑'
            : result.status === 'unavailable'
              ? '標準名鑑を表示中'
              : connection.token
                ? 'AI選手名鑑を作成できます'
                : 'AI利用トークン未設定',
        );
        if (result.snapshot) {
          recordNarrativeArticle(worldId, result.snapshot);
          if (request.force) setRequest((current) => ({ ...current, force: false }));
        }
        setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [profile, connection, worldId, stored, request, recordNarrativeArticle]);

  const currentStats = game.leagueAccumulated[player.id] ?? null;
  const honorsCount = useMemo(
    () =>
      game.honorHistory.filter((h) => h.playerId === player.id).length +
      game.awardHistory.filter((a) => a.playerId === player.id).length,
    [game.honorHistory, game.awardHistory, player.id],
  );
  const epithetInfo = useMemo(
    () => buildPlayerEpithet(player, currentStats, honorsCount, game.yearlyStats[player.id] ?? []),
    [player, currentStats, honorsCount, game.yearlyStats],
  );
  const directoryBlurb = useMemo(
    () =>
      buildPlayerDirectoryBlurb(
        player,
        currentStats,
        game.yearlyStats[player.id] ?? [],
        honorsCount,
      ),
    [player, currentStats, game.yearlyStats, honorsCount],
  );
  const saberDiag = useMemo(
    () => buildSabermetricsDiagnostic(player, currentStats),
    [player, currentStats],
  );
  const conversionStory = useMemo(() => describeConversionStory(player), [player]);
  const extensionNote = useMemo(
    () =>
      player.extension && player.salary
        ? buildContractRenewalNote(
            player,
            player.salary,
            player.extension.salary,
            player.extension.agreedYear,
          )
        : null,
    [player],
  );

  if (!profile || !rendered) {
    return <EmptyState>この選手の名鑑プロフィールは現在作成できません。</EmptyState>;
  }

  function regenerate(quality: Quality) {
    if (!profile) return;
    const articleId = profile.article.id;
    const revisions = stored
      .filter((snapshot: ArticleSnapshot) => snapshot.articleId === articleId)
      .map((snapshot) => snapshot.revision);
    const revision = revisions.length ? Math.max(...revisions) + 1 : 0;
    setRequest({ quality, revision, force: true });
  }

  return (
    <Card className="detail-card detail-card--wide" ariaLabel="選手の人物像">
      <SectionTitle>人物像・選手名鑑寸評</SectionTitle>
      <div className="prose-directory-box">
        <div className="prose-directory-box__badges">
          <span className="prose-epithet-badge">《{epithetInfo.epithet}》</span>
          {epithetInfo.isSleeperStar && <span className="prose-sleeper-badge">叩き上げ列伝</span>}
        </div>
        <p className="prose-directory-box__blurb">{directoryBlurb}</p>
        {saberDiag && (
          <div className="prose-saber-diag">
            <strong>セイバーメトリクス診断：</strong>
            {saberDiag}
          </div>
        )}
        {conversionStory && <p className="prose-conversion-note">{conversionStory}</p>}
        {extensionNote && (
          <div className="prose-mini-quote">
            <strong>契約更改・{extensionNote.badge}</strong>
            <span>{extensionNote.quote}</span>
          </div>
        )}
      </div>
      <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
        <ArticleDateLine article={rendered} />
        <h2 style={{ margin: 0, fontSize: 'var(--text-xl)' }}>{rendered.headline}</h2>
        {rendered.dek && (
          <div style={{ color: 'var(--color-text-muted)', fontWeight: 700 }}>{rendered.dek}</div>
        )}
        <div style={{ display: 'grid', gap: 7, fontSize: 'var(--text-md)', lineHeight: 1.8 }}>
          {rendered.segments.map((segment, index) => (
            <p
              key={`${rendered.id}:${index}`}
              style={{
                margin: 0,
                color:
                  segment.class === 'FACTUAL' ? 'var(--color-text)' : 'var(--color-text-muted)',
                borderLeft:
                  segment.class === 'ANALYTICAL' ? '2px solid var(--color-border)' : undefined,
                paddingLeft: segment.class === 'ANALYTICAL' ? 9 : undefined,
                fontStyle: segment.class === 'COLOR' ? 'italic' : undefined,
              }}
            >
              {segment.text}
            </p>
          ))}
        </div>
        <div style={{ color: 'var(--color-text-faint)', fontSize: 'var(--text-2xs)' }}>
          canonical facts → editorial analysis → narrative
        </div>
        {connection.enabled && profile.packet.story.depth !== 'brief' && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span role="status" style={{ fontSize: 'var(--text-xs)' }}>
              {busy ? '名鑑を準備中…' : status}
            </span>
            <Button
              onClick={() => regenerate('standard')}
              disabled={busy || !connection.token}
              color="var(--color-surface-muted)"
              ariaLabel="AI選手名鑑を標準品質で書き直す"
            >
              {status.includes('AI選手名鑑') && !status.includes('作成')
                ? 'AIで書き直す'
                : 'AI名鑑を作る'}
            </Button>
            <Button
              onClick={() => regenerate('premium')}
              disabled={busy || !connection.token}
              color="var(--color-surface-muted)"
              ariaLabel="AI選手名鑑を高品質で書く"
            >
              高品質で書く
            </Button>
          </div>
        )}
        {!connection.enabled && (
          <div style={{ color: 'var(--color-text-faint)', fontSize: 'var(--text-xs)' }}>
            AI記事が無効のため、canonical factsから作った標準名鑑を表示しています。
          </div>
        )}
      </div>
    </Card>
  );
}
