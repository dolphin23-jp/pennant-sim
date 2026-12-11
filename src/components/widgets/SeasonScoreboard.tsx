import { useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import { deriveTeamForm, leagueRace, magicLit } from '../../engine';
import { useGameState } from '../../state/gameState';
import { useSpoilerFreeSeason } from '../live/useSpoilerFreeSeason';
import { useOpenGlossary } from '../glossaryContext';
import { useOpenSettings } from '../settingsSheetContext';
import { BackToTitleButton, Button, NewGameButton } from '../ui';
import { HeaderMenu } from './HeaderMenu';
import { StreakIcon } from './StreakIcon';
import { TeamCrest } from './TeamCrest';
import { canWrite } from '../../state/tabLock';

/**
 * The season screen's header as a ballpark scoreboard: the club and season on the left,
 * the numbers that matter today lit up on the right, and the save and exit actions tucked
 * into a menu so they no longer compete with the game itself.
 */
export function SeasonScoreboard() {
  const game = useGameState();
  const [saveStatus, setSaveStatus] = useState('');
  const openSettings = useOpenSettings();
  const openGlossary = useOpenGlossary();
  // While the live viewer replays the game just played, the board shows the day before it.
  const { schedule, standings } = useSpoilerFreeSeason();

  if (!game.teams || !game.playerTeam) return null;
  const team = TINFO[game.playerTeam];
  const record = standings[game.playerTeam];
  const form = deriveTeamForm(schedule, game.playerTeam);
  const race = leagueRace(schedule, game.playerTeam)[game.playerTeam];
  const remaining = schedule.filter(
    (scheduled) =>
      !scheduled.played &&
      (scheduled.homeKey === game.playerTeam || scheduled.awayKey === game.playerTeam),
  ).length;
  const pct = record.pct === undefined ? '.---' : record.pct.toFixed(3).replace(/^0/, '');
  const streakTone = form.streak.includes('連勝')
    ? 'season-board__value--hot'
    : form.streak.includes('連敗')
      ? 'season-board__value--cold'
      : '';

  const handleSave = async () => {
    if (!canWrite(game.writeAccess)) {
      setSaveStatus('このタブでは保存できません');
      window.setTimeout(() => setSaveStatus(''), 2400);
      return;
    }
    const success = await game.saveCurrent();
    setSaveStatus(success ? '保存しました' : '保存に失敗しました');
    window.setTimeout(() => setSaveStatus(''), 1800);
  };

  // Before the club's first game there is no rank or gap to show, only the opener ahead.
  const opened = record.w + record.l + record.d > 0;
  // The streak cell burns (or rains) from three in a row: `streak` puts its icon beside it.
  const cells: Array<{ label: string; value: string; className?: string; streak?: boolean }> = [
    {
      label: '順位',
      value: !opened ? '開幕前' : record.rank ? `${record.rank}位` : '-',
      className: 'season-board__value--rank',
    },
    { label: '勝敗', value: `${record.w}-${record.l}-${record.d}` },
    { label: '勝率', value: opened ? pct : '.---' },
    !opened
      ? { label: '差', value: '―' }
      : race?.clinchedPennant
        ? { label: '優勝', value: '決定', className: 'season-board__value--rank' }
        : magicLit(race)
          ? { label: 'マジック', value: `M${race.magic}`, className: 'season-board__value--magic' }
          : { label: '差', value: record.gb && record.gb !== '-' ? record.gb : '首位' },
    { label: '連続', value: form.streak, className: streakTone, streak: true },
    { label: '残り', value: `${remaining}` },
  ];

  return (
    <header
      className="season-board"
      aria-labelledby="season-screen-title"
      style={{ '--season-board-color': team.c } as CSSProperties}
    >
      <div className="season-board__identity">
        <TeamCrest teamKey={game.playerTeam} size={38} />
        <div>
          <div className="season-board__team">{team.n}</div>
          <h1 id="season-screen-title" className="season-board__title">
            {game.season.year}年シーズン
          </h1>
        </div>
      </div>
      <dl className="season-board__stats" aria-label="現在の成績">
        {cells.map((cell) => (
          <div key={cell.label} className="season-board__cell">
            <dt>{cell.label}</dt>
            <dd className={`season-board__value ${cell.className ?? ''}`.trim()}>
              {cell.streak && <StreakIcon streak={cell.value} />}
              {/* Keyed by the value, so a changed figure flips in (art-direction.css). */}
              <span key={String(cell.value)} className="season-board__flip">
                {cell.value}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="season-board__actions">
        <span className="season-board__status" role="status" aria-live="polite">
          {saveStatus}
        </span>
        <Button
          onClick={() => void handleSave()}
          color="var(--color-surface-muted)"
          ariaLabel="現在のゲームを保存"
        >
          保存
        </Button>
        <HeaderMenu>
          <Button onClick={openSettings} color="var(--color-surface-muted)" ariaLabel="設定を開く">
            設定
          </Button>
          <Button
            onClick={() => openGlossary()}
            color="var(--color-surface-muted)"
            ariaLabel="用語集を開く"
          >
            用語集
          </Button>
          <NewGameButton onStartNewGame={game.startNewGame} />
          <BackToTitleButton
            onGoToTitle={() => game.setScreen('welcome')}
            atRisk={game.progressAtRisk}
          />
        </HeaderMenu>
      </div>
    </header>
  );
}
