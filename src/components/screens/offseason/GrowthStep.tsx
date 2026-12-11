import { useCallback, useEffect, useMemo, useState } from 'react';

import { sound } from '../../../audio/sound';
import {
  availableSkillLabOptions,
  eligibleApprentices,
  eligibleMentors,
  MAX_MENTORSHIP_PAIRS_PER_OFFSEASON,
  MAX_SKILL_LAB_USES_PER_OFFSEASON,
  MENTORSHIP_LIMITS,
  previewMentorshipPair,
  SKILL_LAB_LIMITS,
  skillLabBlock,
  skillLabSessions,
  suggestJerseyInheritance,
  type Player,
  type RetiredJerseyRecord,
  type Team,
} from '../../../engine';
import {
  buildContractRenewalNote,
  describeCoachTrainingComment,
  describeJerseyInheritancePress,
} from '../../../presentation/prose';
import type { MentorshipSessionLog, SkillLabSessionLog } from '../../../state/offseasonProgress';
import { useSettings } from '../../../state/settings';
import { uiPlayerOverall, signedNumber } from '../../../state/offseasonView';
import type { Notice } from '../../../state/storage';
import { Button, Card, EmptyState, SectionTitle } from '../../ui';
import { AwakeningBurst } from '../../widgets/AwakeningBurst';

type LabFilter = 'all' | 'pitcher' | 'fielder' | 'young' | 'first';

const LAB_FILTERS: ReadonlyArray<{ id: LabFilter; label: string }> = [
  { id: 'all', label: 'すべて' },
  { id: 'pitcher', label: '投手' },
  { id: 'fielder', label: '野手' },
  { id: 'young', label: '25歳以下' },
  { id: 'first', label: '一軍' },
];

function labFilterMatches(player: Player, filter: LabFilter): boolean {
  if (filter === 'pitcher') return player.isP;
  if (filter === 'fielder') return !player.isP;
  if (filter === 'young') return player.age <= 25;
  if (filter === 'first') return player.activeRoster !== false;
  return true;
}

function NoticeList({
  notices,
  players,
  previous,
  onSelectPlayer,
  variant,
  year,
}: {
  notices: Notice[];
  players: Map<string, Player>;
  previous?: Map<string, Player>;
  onSelectPlayer(player: Player): void;
  variant?: 'awakening';
  /** The season the renewals follow; it seeds the presser's wording. */
  year: number;
}) {
  return (
    <div className="offseason-notices">
      {notices.map((notice) => {
        const player = notice.playerId ? players.get(notice.playerId) : null;
        const before = notice.playerId ? previous?.get(notice.playerId) : undefined;
        const ovrNow = player ? uiPlayerOverall(player) : null;
        const ovrBefore = before ? uiPlayerOverall(before) : null;
        const delta = ovrNow !== null && ovrBefore !== null ? ovrNow - ovrBefore : null;
        const coachComment =
          variant !== 'awakening' && player
            ? describeCoachTrainingComment(player.trainPolicy ?? 'balanced', delta ?? 0, player.isP)
            : null;
        const renewalPresser =
          variant !== 'awakening' && player && before?.salary && player.salary
            ? buildContractRenewalNote(player, before.salary, player.salary, year)
            : null;
        const tone =
          variant === 'awakening'
            ? ' offseason-notice--awakening'
            : notice.tone === 'warn'
              ? ' offseason-notice--warn'
              : '';
        return (
          <article key={notice.id} className={`offseason-notice${tone}`}>
            <div className="offseason-notice__head">
              {variant === 'awakening' && (
                <span className="awakening-badge" aria-hidden="true">
                  ⚡ 覚醒
                </span>
              )}
              {player ? (
                <button
                  type="button"
                  className="roster-player-button"
                  aria-label={`${notice.title}。${player.name}の詳細を表示`}
                  onClick={() => onSelectPlayer(player)}
                >
                  {notice.title}
                </button>
              ) : (
                <strong>{notice.title}</strong>
              )}
              {ovrNow !== null && ovrBefore !== null && delta !== null && delta !== 0 && (
                <span
                  className={`offseason-ovr-jump${delta > 0 ? ' offseason-ovr-jump--up' : ' offseason-ovr-jump--down'}`}
                >
                  OVR {ovrBefore} → <strong>{ovrNow}</strong>（{signedNumber(delta)}）
                </span>
              )}
            </div>
            <div className="offseason-notice__body">
              {/* The OVR change is in the head already; the body goes on from there. */}
              {ovrNow !== null && ovrBefore !== null && delta !== null && delta !== 0
                ? notice.body.replace(/^OVR \d+ → \d+（[+-]?\d+）。?/, '')
                : notice.body}
            </div>
            {coachComment && <div className="prose-coach-comment">{coachComment}</div>}
            {renewalPresser && (
              <div className="prose-mini-quote">
                <strong>{renewalPresser.badge}</strong>
                <span>{renewalPresser.quote}</span>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

/** 成長: the winter's big rating changes, awakenings, mentorship, skill lab & jersey inheritance. */
export function GrowthStep({
  growth,
  awakenings,
  players,
  previous,
  year = 2026,
  team,
  retiredNumbers = [],
  mentorshipLogs = [],
  skillLabLogs = [],
  coachingNotes = [],
  onApplyMentorship,
  onApplySkillLab,
  onAcceptJerseyInheritance,
  onSelectPlayer,
  onNext,
  accent,
}: {
  growth: Notice[];
  awakenings: Notice[];
  players: Map<string, Player>;
  previous?: Map<string, Player>;
  year?: number;
  team?: Team;
  retiredNumbers?: readonly RetiredJerseyRecord[];
  mentorshipLogs?: readonly MentorshipSessionLog[];
  skillLabLogs?: readonly SkillLabSessionLog[];
  coachingNotes?: readonly string[];
  onApplyMentorship?(mentorId: string, apprenticeId: string): void;
  onApplySkillLab?(playerId: string, optionId: string): void;
  onAcceptJerseyInheritance?(playerId: string, newNumber: number): void;
  onSelectPlayer(player: Player): void;
  onNext(): void;
  accent: string;
}) {
  useEffect(() => {
    if (awakenings.length > 0) {
      sound.play('chime');
    }
  }, [awakenings.length]);
  // The winter's awakenings open with lightning, once, as the step is first shown.
  const { reduceEffects } = useSettings();
  const [burstOpen, setBurstOpen] = useState(() => awakenings.length > 0);
  const closeBurst = useCallback(() => setBurstOpen(false), []);
  const awakenedNames = useMemo(
    () =>
      awakenings
        .map((notice) => (notice.playerId ? players.get(notice.playerId)?.name : undefined))
        .filter((name): name is string => Boolean(name)),
    [awakenings, players],
  );

  // #2 Mentorship state
  const mentors = useMemo(() => (team ? eligibleMentors(team) : []), [team]);
  const [selectedMentorId, setSelectedMentorId] = useState<string>('');
  const activeMentor = useMemo(
    () => mentors.find((m) => m.id === selectedMentorId) ?? mentors[0] ?? null,
    [mentors, selectedMentorId],
  );
  const usedApprenticeIds = useMemo(
    () => new Set(mentorshipLogs.map((l) => l.apprenticeId)),
    [mentorshipLogs],
  );
  const apprentices = useMemo(
    () =>
      team && activeMentor
        ? eligibleApprentices(team, activeMentor, year).filter((p) => !usedApprenticeIds.has(p.id))
        : [],
    [team, activeMentor, usedApprenticeIds, year],
  );
  const [selectedApprenticeId, setSelectedApprenticeId] = useState<string>('');
  const activeApprentice = useMemo(
    () => apprentices.find((a) => a.id === selectedApprenticeId) ?? apprentices[0] ?? null,
    [apprentices, selectedApprenticeId],
  );
  const mentorPreview = useMemo(
    () =>
      activeMentor && activeApprentice
        ? previewMentorshipPair(activeMentor, activeApprentice)
        : null,
    [activeMentor, activeApprentice],
  );

  // #3 Skill Lab state
  const usedSkillLabIds = useMemo(
    () => new Set(skillLabLogs.map((l) => l.playerId)),
    [skillLabLogs],
  );
  // 8b: the whole squad (up to about 60) was one long list; it can be narrowed.
  const [labFilter, setLabFilter] = useState<LabFilter>('all');
  const labCandidates = useMemo(
    () =>
      team
        ? [...team.fielders, ...team.pitchers]
            .filter(
              (p) =>
                !usedSkillLabIds.has(p.id) &&
                !skillLabBlock(p, year) &&
                labFilterMatches(p, labFilter),
            )
            .sort((a, b) => uiPlayerOverall(b) - uiPlayerOverall(a))
        : [],
    [team, usedSkillLabIds, year, labFilter],
  );
  const [selectedLabPlayerId, setSelectedLabPlayerId] = useState<string>('');
  const activeLabPlayer = useMemo(
    () => labCandidates.find((p) => p.id === selectedLabPlayerId) ?? labCandidates[0] ?? null,
    [labCandidates, selectedLabPlayerId],
  );
  const labOptions = useMemo(
    () => (activeLabPlayer ? availableSkillLabOptions(activeLabPlayer) : []),
    [activeLabPlayer],
  );
  const [selectedLabOptionId, setSelectedLabOptionId] = useState<string>('');
  const activeLabOption = useMemo(
    () => labOptions.find((o) => o.id === selectedLabOptionId) ?? labOptions[0] ?? null,
    [labOptions, selectedLabOptionId],
  );

  // #9 Jersey Inheritance suggestions
  const jerseySuggestions = useMemo(
    () => (team ? suggestJerseyInheritance(team, retiredNumbers, 3) : []),
    [team, retiredNumbers],
  );

  return (
    <div className="offseason-step">
      <Card>
        <div className="offseason-scene-banner offseason-scene-banner--camp">
          <p className="offseason-scene-banner__eyebrow">OFFSEASON WORKOUT &amp; SPRING CAMP</p>
          <SectionTitle>主な成長</SectionTitle>
          <p className="offseason-step__note">
            OVRが3以上変動した選手を最大10名表示します。この内容は翌季の通知にも保存されます。
          </p>
        </div>
        {coachingNotes.length > 0 && (
          <div className="offseason-coaching-notes" aria-label="コーチ陣の冬季特別指導成果">
            {coachingNotes.map((note, idx) => (
              <div key={idx} className="prose-coach-comment">
                ⚾ {note}
              </div>
            ))}
          </div>
        )}
        {growth.length ? (
          <NoticeList
            notices={growth}
            players={players}
            previous={previous}
            onSelectPlayer={onSelectPlayer}
            year={year}
          />
        ) : (
          <EmptyState>大きな能力変動はありません。</EmptyState>
        )}
      </Card>

      {burstOpen && !reduceEffects && awakenedNames.length > 0 && (
        <AwakeningBurst names={awakenedNames} onDone={closeBurst} />
      )}
      <Card className={awakenings.length ? 'awakening-card' : undefined}>
        <SectionTitle>覚醒イベント</SectionTitle>
        {awakenings.length ? (
          <NoticeList
            notices={awakenings}
            players={players}
            previous={previous}
            onSelectPlayer={onSelectPlayer}
            variant="awakening"
            year={year}
          />
        ) : (
          <EmptyState>覚醒イベントはありません。</EmptyState>
        )}
      </Card>

      {team && onApplyMentorship && (
        <Card ariaLabel="ベテラン×若手の師弟自主トレ">
          <SectionTitle>
            自主トレ師弟システム（残り
            {Math.max(0, MAX_MENTORSHIP_PAIRS_PER_OFFSEASON - mentorshipLogs.length)} /{' '}
            {MAX_MENTORSHIP_PAIRS_PER_OFFSEASON}組）
          </SectionTitle>
          <p className="offseason-step__note">
            {MENTORSHIP_LIMITS.mentorMinimumAge}歳以上・OVR{MENTORSHIP_LIMITS.mentorMinimumOvr}
            以上の主力ベテランに{MENTORSHIP_LIMITS.apprenticeMaximumAge}
            歳以下の若手を同行させ、得意能力の引き上げや特殊能力の伝授を狙えます。弟子は1オフに1回までです。
          </p>
          {mentorshipLogs.length < MAX_MENTORSHIP_PAIRS_PER_OFFSEASON &&
          activeMentor &&
          activeApprentice ? (
            <div className="offseason-lab-panel">
              <div className="offseason-lab-controls">
                <label className="ui-field">
                  師匠（30歳以上ベテラン）
                  <select
                    aria-label="自主トレの師匠を選択"
                    className="ui-select"
                    value={activeMentor.id}
                    onChange={(e) => setSelectedMentorId(e.target.value)}
                  >
                    {mentors.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}（{m.age}歳・{m.isP ? '投手' : m.pos}・OVR {uiPlayerOverall(m)}）
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ui-field">
                  弟子入りする若手（25歳以下）
                  <select
                    aria-label="自主トレに同行する若手を選択"
                    className="ui-select"
                    value={activeApprentice.id}
                    onChange={(e) => setSelectedApprenticeId(e.target.value)}
                  >
                    {apprentices.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}（{a.age}歳・{a.isP ? '投手' : a.pos}・OVR {uiPlayerOverall(a)}）
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  color={accent}
                  onClick={() => onApplyMentorship(activeMentor.id, activeApprentice.id)}
                  ariaLabel={`${activeMentor.name}と${activeApprentice.name}で師弟自主トレを実施`}
                >
                  師弟自主トレを実施
                </Button>
              </div>
              {mentorPreview && (
                <div className="offseason-lab-preview">
                  <span>重点指導分野：{mentorPreview.strengths.join('・')}</span>
                  {mentorPreview.transferableSpecialName && (
                    <span> ／ 特殊伝授候補：「{mentorPreview.transferableSpecialName}」</span>
                  )}
                </div>
              )}
            </div>
          ) : mentorshipLogs.length >= MAX_MENTORSHIP_PAIRS_PER_OFFSEASON ? (
            <p className="offseason-step__note">今オフの師弟自主トレ枠を使い切りました。</p>
          ) : (
            <EmptyState>条件を満たす師匠（30歳以上）または若手（25歳以下）がいません。</EmptyState>
          )}
          {mentorshipLogs.length > 0 && (
            <div className="dev-history-list">
              {mentorshipLogs.map((log, idx) => (
                <div
                  key={`${log.mentorId}-${log.apprenticeId}-${idx}`}
                  className="dev-history-item"
                >
                  <span className="dev-history-badge dev-history-badge--mentor">
                    {log.mentorName} × {log.apprenticeName}（{log.summary}）
                  </span>
                  <p>{log.prose}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {team && onApplySkillLab && (
        <Card ariaLabel="オフ特別改造・新球種チャレンジ">
          <SectionTitle>
            新球種習得 ＆ 打撃フォーム改造（残り
            {Math.max(0, MAX_SKILL_LAB_USES_PER_OFFSEASON - skillLabLogs.length)} /{' '}
            {MAX_SKILL_LAB_USES_PER_OFFSEASON}名）
          </SectionTitle>
          <p className="offseason-step__note">
            投手の持ち球追加・決め球研磨や、野手の長打型／アジャスト型／選球型へのスタイル改造を行えます。
            1人1オフ1回・通算{SKILL_LAB_LIMITS.careerSessions}
            回まで、同じ改造は1度きりです。
            {SKILL_LAB_LIMITS.potentialExpansionMaxAge + 1}
            歳以上は潜在能力を広げられず、潜在の範囲内で伸びます。
          </p>
          {skillLabLogs.length < MAX_SKILL_LAB_USES_PER_OFFSEASON && (
            <label className="ui-field offseason-lab-filter">
              絞り込み
              <select
                aria-label="特別改造の対象選手を絞り込む"
                className="ui-select"
                value={labFilter}
                onChange={(e) => setLabFilter(e.target.value as LabFilter)}
              >
                {LAB_FILTERS.map((filter) => (
                  <option key={filter.id} value={filter.id}>
                    {filter.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {skillLabLogs.length < MAX_SKILL_LAB_USES_PER_OFFSEASON && !labCandidates.length && (
            <EmptyState>この条件で改造できる選手はいません。</EmptyState>
          )}
          {skillLabLogs.length < MAX_SKILL_LAB_USES_PER_OFFSEASON &&
          activeLabPlayer &&
          activeLabOption ? (
            <div className="offseason-lab-panel">
              <div className="offseason-lab-controls">
                <label className="ui-field">
                  対象選手
                  <select
                    aria-label="特別改造を行う選手を選択"
                    className="ui-select"
                    value={activeLabPlayer.id}
                    onChange={(e) => setSelectedLabPlayerId(e.target.value)}
                  >
                    {labCandidates.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}（{p.age}歳・{p.isP ? '投手' : p.pos}・OVR {uiPlayerOverall(p)}
                        ・通算{skillLabSessions(p)}/{SKILL_LAB_LIMITS.careerSessions}回）
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ui-field">
                  特別メニュー
                  <select
                    aria-label="特別改造メニューを選択"
                    className="ui-select"
                    value={activeLabOption.id}
                    onChange={(e) => setSelectedLabOptionId(e.target.value)}
                  >
                    {labOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  color={accent}
                  onClick={() => onApplySkillLab(activeLabPlayer.id, activeLabOption.id)}
                  ariaLabel={`${activeLabPlayer.name}に${activeLabOption.label}を実施`}
                >
                  特別改造を実施
                </Button>
              </div>
              <div className="offseason-lab-preview">{activeLabOption.preview}</div>
            </div>
          ) : skillLabLogs.length >= MAX_SKILL_LAB_USES_PER_OFFSEASON ? (
            <p className="offseason-step__note">今オフの特別改造枠を使い切りました。</p>
          ) : null}
          {skillLabLogs.length > 0 && (
            <div className="dev-history-list">
              {skillLabLogs.map((log, idx) => (
                <div key={`${log.playerId}-${idx}`} className="dev-history-item">
                  <span className="dev-history-badge dev-history-badge--lab">
                    {log.playerName} — {log.label}（{log.summary}）
                  </span>
                  <p>{log.prose}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {team && onAcceptJerseyInheritance && jerseySuggestions.length > 0 && (
        <Card ariaLabel="エースナンバー・看板背番号の継承提案">
          <SectionTitle>看板背番号・エースナンバー継承提案</SectionTitle>
          <div className="jersey-inherit-list">
            {jerseySuggestions.map((s) => (
              <div key={s.player.id} className="jersey-inherit-item">
                <div className="jersey-inherit-item__main">
                  <div className="jersey-inherit-item__head">
                    <span className="career-high-badge">{s.badgeLabel}</span>
                    <button
                      type="button"
                      className="roster-player-button"
                      onClick={() => onSelectPlayer(s.player)}
                    >
                      {s.player.name}
                    </button>
                    <strong>
                      #{s.currentNumber} → #{s.suggestedNumber}
                    </strong>
                  </div>
                  <p className="jersey-inherit-item__prose">
                    {describeJerseyInheritancePress(s, year)}
                  </p>
                </div>
                <Button
                  color={accent}
                  onClick={() => onAcceptJerseyInheritance(s.player.id, s.suggestedNumber)}
                  ariaLabel={`${s.player.name}に背番号${s.suggestedNumber}を継承させる`}
                >
                  #{s.suggestedNumber}を託す
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="offseason-step__nav">
        <Button onClick={onNext} color={accent}>
          次へ：契約・引退
        </Button>
      </div>
    </div>
  );
}
