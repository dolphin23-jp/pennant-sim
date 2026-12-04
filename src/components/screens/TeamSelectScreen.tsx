import { useState, type CSSProperties } from 'react';

import { CENTRAL, PACIFIC, TINFO } from '../../data';
import {
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  DIFFICULTY_RULES,
  type Difficulty,
  type TeamKey,
} from '../../engine';
import { useGameState } from '../../state/gameState';
import {
  BackToTitleButton,
  Button,
  Card,
  PageShell,
  SectionTitle,
  SegmentedControl,
  teamTextColor,
} from '../ui';
import { TeamCrest } from '../widgets/TeamCrest';

const STRENGTH_MIN = 55;
const STRENGTH_MAX = 85;

/** Where the club starts among all twelve, as a line a manager would say at the first
 * press conference. */
function outlook(teamKey: TeamKey): { label: string; tone: string } {
  const ranked = (Object.keys(TINFO) as TeamKey[]).sort(
    (first, second) => TINFO[second].bd - TINFO[first].bd,
  );
  const place = ranked.indexOf(teamKey);
  if (place < 2) return { label: '優勝候補', tone: 'favorite' };
  if (place < 6) return { label: 'Aクラス争い', tone: 'contender' };
  if (place < 10) return { label: '上位進出を狙う', tone: 'middle' };
  return { label: '下剋上に挑む', tone: 'underdog' };
}

function StrengthMeter({ value }: { value: number }) {
  const percentage = Math.min(
    100,
    Math.max(0, ((value - STRENGTH_MIN) / (STRENGTH_MAX - STRENGTH_MIN)) * 100),
  );
  return (
    <div className="team-choice__strength">
      <div className="team-choice__strength-row">
        <span>初期地力</span>
        <strong>{value}</strong>
      </div>
      <div
        role="meter"
        aria-label={`初期地力 ${value}`}
        aria-valuemin={STRENGTH_MIN}
        aria-valuemax={STRENGTH_MAX}
        aria-valuenow={value}
        className="team-choice__meter"
      >
        <div className="team-choice__meter-fill" style={{ width: `${percentage}%` }} />
      </div>
    </div>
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

function LeagueChoices({
  title,
  teams,
  difficulty,
}: {
  title: string;
  teams: readonly TeamKey[];
  difficulty: Difficulty;
}) {
  const { chooseTeam } = useGameState();
  return (
    <section className="team-select__league" aria-label={`${title}の球団選択`}>
      <SectionTitle>{title}</SectionTitle>
      <div className="team-select__grid">
        {teams.map((teamKey) => {
          const team = TINFO[teamKey];
          const prospect = outlook(teamKey);
          return (
            <section
              key={teamKey}
              className="card team-choice"
              style={{ '--team-choice-color': team.c } as CSSProperties}
              aria-label={team.n}
            >
              <div className="team-choice__head">
                <TeamCrest teamKey={teamKey} size={42} className="team-choice__crest" />
                <div className="team-choice__names">
                  <div className="team-choice__abbr" style={{ color: teamTextColor(team.c) }}>
                    {team.ab}
                  </div>
                  <div className="team-choice__name">{team.n}</div>
                </div>
                <span className={`team-choice__outlook team-choice__outlook--${prospect.tone}`}>
                  {prospect.label}
                </span>
              </div>
              <StrengthMeter value={team.bd} />
              <Button
                onClick={() => chooseTeam(teamKey, difficulty)}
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

export function TeamSelectScreen() {
  const game = useGameState();
  const [difficulty, setDifficulty] = useState<Difficulty>(DEFAULT_DIFFICULTY);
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
      <LeagueChoices title="セ・リーグ" teams={CENTRAL} difficulty={difficulty} />
      <LeagueChoices title="パ・リーグ" teams={PACIFIC} difficulty={difficulty} />
    </PageShell>
  );
}
