import { useMemo, useState, type CSSProperties } from 'react';

import { BALLPARKS, CENTRAL, PACIFIC, TINFO } from '../../data';
import {
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  DIFFICULTY_RULES,
  MID_TERM_LABEL,
  displayOVR,
  effectiveBudget,
  formatManYen,
  midTermGoalFor,
  seasonExpectation,
  teamPayroll,
  teamStrength,
  type Difficulty,
  type TeamKey,
  type Teams,
} from '../../engine';
import { useGameState, type WorldBuildStatus } from '../../state/gameState';
import type { WorldBuildStage } from '../../state/openingWorld';
import { roomText } from '../../state/offseasonView';
import {
  BackToTitleButton,
  Button,
  Card,
  PageShell,
  SectionTitle,
  SegmentedControl,
  teamTextColor,
} from '../ui';
import { ballparkImageSrc } from '../ballparkImages';
import { requestInauguration } from '../widgets/inauguration';
import { TeamCrest } from '../widgets/TeamCrest';

/** The meter's ends, in teamStrength points (the average OVR of the lineup and staff):
 * the clubs of a generated world fall within about 62-77. */
const STRENGTH_MIN = 58;
const STRENGTH_MAX = 80;

/** Where the club starts, as a line a manager would say at the first press conference:
 * its strength's place in its league, the same place the owner's goal is set from
 * (seasonExpectation), so the badge and the goal never disagree. */
function outlook(strengthRank: number): { label: string; tone: string } {
  if (strengthRank <= 1) return { label: '優勝候補', tone: 'favorite' };
  if (strengthRank <= 3) return { label: 'Aクラス争い', tone: 'contender' };
  if (strengthRank <= 5) return { label: '上位進出を狙う', tone: 'middle' };
  return { label: '下剋上に挑む', tone: 'underdog' };
}

/** The club's strength in the world the game opens on (null while it is being built). */
function StrengthMeter({ value }: { value: number | null }) {
  const percentage =
    value == null
      ? 0
      : Math.min(100, Math.max(0, ((value - STRENGTH_MIN) / (STRENGTH_MAX - STRENGTH_MIN)) * 100));
  return (
    <div className="team-choice__strength">
      <div className="team-choice__strength-row">
        <span>開幕時の戦力</span>
        <strong>{value ?? '―'}</strong>
      </div>
      <div
        role="meter"
        aria-label={value == null ? '開幕時の戦力（準備中）' : `開幕時の戦力 ${value}`}
        aria-valuemin={STRENGTH_MIN}
        aria-valuemax={STRENGTH_MAX}
        aria-valuenow={value ?? STRENGTH_MIN}
        className="team-choice__meter"
      >
        <div className="team-choice__meter-fill" style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

/** What a manager would want to know before taking the job: the three best players, the
 * money (payroll against the budget), the home park, and the owner's first goals. Read from
 * the world the game will really open on. */
function ClubFacts({
  teamKey,
  teams,
  difficulty,
}: {
  teamKey: TeamKey;
  teams: Teams | null;
  difficulty: Difficulty;
}) {
  const park = BALLPARKS[teamKey];
  if (!teams) {
    return (
      <p className="team-choice__facts-loading" role="status">
        戦力と財務を準備しています…
      </p>
    );
  }
  const team = teams[teamKey];
  const stars = [...team.fielders, ...team.pitchers]
    .map((player) => ({ player, ovr: displayOVR(player) }))
    .sort((first, second) => second.ovr - first.ovr)
    .slice(0, 3);
  const payroll = teamPayroll(team);
  const budget = effectiveBudget(team);
  const room = budget - payroll;
  const goal = seasonExpectation(teams, teamKey, 2026, difficulty);
  const plan = midTermGoalFor(teams, teamKey, 2026);
  return (
    <dl className="team-choice__facts">
      <div>
        <dt>主力</dt>
        <dd>
          {stars.map(({ player, ovr }) => (
            <span key={player.id} className="team-choice__star">
              {player.name}
              <small>
                {player.isP ? player.role : player.pos} {ovr}
              </small>
            </span>
          ))}
        </dd>
      </div>
      <div>
        <dt>財務</dt>
        <dd>
          年俸総額 {formatManYen(payroll)}／予算 {formatManYen(budget)}
          <span className={`team-choice__room${room < 0 ? ' team-choice__room--over' : ''}`}>
            {roomText(room)}
          </span>
          {room < 0 && (
            <small className="team-choice__note">
              予算を超えているため、最初のオフはFAや外国人の補強が難しくなります。
            </small>
          )}
        </dd>
      </div>
      <div>
        <dt>本拠地</dt>
        <dd>
          {park.name}
          <small>{park.surfaceLabel}</small>
        </dd>
      </div>
      <div>
        <dt>オーナーの目標</dt>
        <dd>
          今季 {goal.label}（戦力はリーグ{goal.strengthRank}位）
          <small>中期計画：{MID_TERM_LABEL[plan.kind]}</small>
        </dd>
      </div>
    </dl>
  );
}

/** 難易度: picked before the club, kept for the whole career (changeable in the settings). */
function DifficultyPicker({
  value,
  onChange,
}: {
  value: Difficulty;
  onChange(value: Difficulty): void;
}) {
  const rules = DIFFICULTY_RULES[value];
  return (
    <Card ariaLabel="難易度の選択" className="team-select__difficulty">
      <div className="team-select__difficulty-head">
        <SectionTitle>難易度</SectionTitle>
        <SegmentedControl
          ariaLabel="難易度"
          value={value}
          onChange={onChange}
          options={DIFFICULTIES.map((id) => ({ id, label: DIFFICULTY_RULES[id].label }))}
        />
      </div>
      <p className="team-select__difficulty-summary">{rules.summary}</p>
      <ul className="team-select__difficulty-points">
        {rules.points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <p className="team-select__difficulty-note">難易度はあとから設定画面で変えられます。</p>
    </Card>
  );
}

/** 乱数シード: the number the world is made from. The same seed makes the same players and
 * the same twenty years of history, so a world can be shared or played again. */
function SeedSettings({ seed, onReseed }: { seed: number | null; onReseed(seed: number): void }) {
  const [draft, setDraft] = useState('');
  const parsed = /^\d{1,10}$/.test(draft.trim()) ? Number(draft.trim()) : null;
  const valid = parsed !== null && parsed <= 0xffffffff;
  return (
    <Card ariaLabel="乱数シード" className="team-select__seed">
      <div className="team-select__seed-head">
        <SectionTitle>乱数シード</SectionTitle>
        <span className="team-select__seed-value">
          この世界のシード：<strong>{seed ?? '―'}</strong>
        </span>
      </div>
      <p className="team-select__difficulty-note">
        同じシードで始めると、同じ選手と同じ過去20年の歴史の世界になります。シードは設定画面でも確かめられます。
      </p>
      <form
        className="team-select__seed-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) onReseed(parsed);
        }}
      >
        <label className="team-select__seed-input">
          <span className="visually-hidden">シードの数字</span>
          <input
            className="ui-input"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="0〜4294967295"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-invalid={draft !== '' && !valid}
          />
        </label>
        <Button onClick={() => valid && onReseed(parsed)} disabled={!valid}>
          このシードで作る
        </Button>
        <Button
          color="var(--color-surface-muted)"
          onClick={() => onReseed(Math.floor(Math.random() * 4294967296))}
        >
          別の世界にする
        </Button>
      </form>
    </Card>
  );
}

function LeagueChoices({
  title,
  teams,
  difficulty,
  world,
}: {
  title: string;
  teams: readonly TeamKey[];
  difficulty: Difficulty;
  /** The opening rosters, once built (null while they are). */
  world: Teams | null;
}) {
  const { chooseTeam, worldId } = useGameState();
  return (
    <section className="team-select__league" aria-label={`${title}の球団選択`}>
      <SectionTitle>{title}</SectionTitle>
      <div className="team-select__grid">
        {teams.map((teamKey) => {
          const team = TINFO[teamKey];
          const rank = world ? seasonExpectation(world, teamKey, 2026).strengthRank : null;
          const prospect = rank == null ? null : outlook(rank);
          return (
            <section
              key={teamKey}
              className="card team-choice"
              style={{ '--team-choice-color': team.c } as CSSProperties}
              aria-label={team.n}
            >
              <img
                className="team-choice__park"
                src={ballparkImageSrc(teamKey)}
                alt=""
                loading="lazy"
                decoding="async"
              />
              <div className="team-choice__head">
                <TeamCrest teamKey={teamKey} size={42} className="team-choice__crest" />
                <div className="team-choice__names">
                  <div className="team-choice__abbr" style={{ color: teamTextColor(team.c) }}>
                    {team.ab}
                  </div>
                  <div className="team-choice__name">{team.n}</div>
                </div>
                {prospect && (
                  <span className={`team-choice__outlook team-choice__outlook--${prospect.tone}`}>
                    {prospect.label}
                  </span>
                )}
              </div>
              <StrengthMeter value={world ? teamStrength(world[teamKey]) : null} />
              <ClubFacts teamKey={teamKey} teams={world} difficulty={difficulty} />
              <Button
                onClick={() => {
                  // The new manager is introduced once the season screen is up (K1).
                  requestInauguration(worldId, teamKey);
                  chooseTeam(teamKey, difficulty);
                }}
                disabled={!world}
                color={team.c}
                ariaLabel={`${team.n}で新規ゲームを開始（難易度 ${DIFFICULTY_RULES[difficulty].label}）`}
              >
                この球団で開始
              </Button>
            </section>
          );
        })}
      </div>
    </section>
  );
}

const WORLD_STAGES: Record<WorldBuildStage, { step: number; text: string }> = {
  settling: { step: 1, text: '12球団の選手をそろえています' },
  history: { step: 2, text: '過去20年の歴史を作っています' },
};

/** While the world is being made (in a worker: the page keeps drawing), or if it failed. */
function WorldProgress({ status, onRetry }: { status: WorldBuildStatus; onRetry(): void }) {
  if (status.kind === 'failed')
    return (
      <div className="team-select__world team-select__world--failed" role="alert">
        <p>
          世界を作れませんでした。もう一度お試しください。
          <span className="team-select__world-detail">（{status.message}）</span>
        </p>
        <Button onClick={onRetry}>もう一度作る</Button>
      </div>
    );
  const { step, text } = WORLD_STAGES[status.stage];
  return (
    <div className="team-select__world" role="status">
      <span className="team-select__world-spinner" aria-hidden="true" />
      <p>
        <strong>
          新しい世界を作っています（{step}/2）：{text}
        </strong>
        <span className="team-select__world-detail">
          数秒かかります。できあがると、各球団の戦力と今季の見込みが表示され、球団を選べるようになります。
        </span>
      </p>
    </div>
  );
}

export function TeamSelectScreen() {
  const game = useGameState();
  const [difficulty, setDifficulty] = useState<Difficulty>(DEFAULT_DIFFICULTY);
  const { prepareOpeningWorld, worldSeed, worldBuild, teams } = game;
  // The opening rosters, once the world (made in a worker) has arrived.
  const world = useMemo(
    () => (!worldBuild && teams ? prepareOpeningWorld().openingTeams : null),
    [prepareOpeningWorld, worldBuild, teams],
  );
  return (
    <PageShell ariaLabel="球団選択画面">
      <header className="team-select__header">
        <div>
          <p className="team-select__eyebrow">NEW GAME</p>
          <h1 className="team-select__title">どの球団の歴史を見届けますか？</h1>
          <p className="team-select__lead">
            選んだ球団の監督として、新しいペナントレースが始まります。選手と日程は12球団すべて自動で作られます。
          </p>
        </div>
        <BackToTitleButton onGoToTitle={() => game.setScreen('welcome')} />
      </header>
      <DifficultyPicker value={difficulty} onChange={setDifficulty} />
      <SeedSettings seed={worldSeed} onReseed={game.reseedNewGame} />
      {worldBuild && (
        <WorldProgress
          status={worldBuild}
          onRetry={() => game.reseedNewGame(worldSeed ?? Math.floor(Math.random() * 4294967296))}
        />
      )}
      <LeagueChoices title="セ・リーグ" teams={CENTRAL} difficulty={difficulty} world={world} />
      <LeagueChoices title="パ・リーグ" teams={PACIFIC} difficulty={difficulty} world={world} />
    </PageShell>
  );
}
