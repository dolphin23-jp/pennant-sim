import { useMemo, useState } from 'react';

import type { TeamKey } from '../../../engine';
import { useGameState } from '../../../state/gameState';
import { Card, SectionTitle, SegmentedControl } from '../../ui';
import { nextGameDate } from '../../widgets/playerLines';
import { RosterTable } from '../../widgets/RosterTable';
import { TeamSwitcher } from '../../widgets/TeamSwitcher';

type RosterScope = 'club' | 'all';

const SCOPE_OPTIONS: Array<{ id: RosterScope; label: string; ariaLabel: string }> = [
  { id: 'club', label: '球団別', ariaLabel: '球団別の選手名簿を表示' },
  {
    id: 'all',
    label: '全球団横断（12球団）',
    ariaLabel: '12球団すべての選手を横断検索・比較',
  },
];

export function RosterTab() {
  const game = useGameState();
  const [scope, setScope] = useState<RosterScope>('club');

  const mergedAccumulated = useMemo(
    () => ({ ...game.leagueAccumulated, ...game.accumulated }),
    [game.leagueAccumulated, game.accumulated],
  );

  if (!game.teams || !game.playerTeam) return null;

  const viewedKey = game.viewTeam ?? game.playerTeam;
  const viewedTeam = game.teams[viewedKey];

  return (
    <>
      <Card ariaLabel="選手名簿の表示範囲" className="roster-mode-card">
        <div className="roster-mode-card__row">
          <div>
            <SectionTitle>名簿モード</SectionTitle>
            <p className="roster-mode-card__lead">
              球団別の詳細な状態確認と、12球団すべての選手を横断した能力・潜在OVR・WAR比較を切り替えられます。
            </p>
          </div>
          <SegmentedControl<RosterScope>
            ariaLabel="名簿の対象範囲"
            value={scope}
            onChange={setScope}
            options={SCOPE_OPTIONS}
          />
        </div>
      </Card>

      {scope === 'club' ? (
        <>
          <TeamSwitcher
            title="選手名簿"
            cardAriaLabel="表示する球団を選択"
            selectAriaLabel="ロスターを表示する球団"
            value={viewedKey}
            teamKeys={Object.keys(game.teams) as TeamKey[]}
            onChange={game.setViewTeam}
          />
          <RosterTable
            team={viewedTeam}
            accumulated={viewedKey === game.playerTeam ? game.accumulated : game.leagueAccumulated}
            restDate={nextGameDate(game.season.schedule, viewedKey)}
            onSelect={game.selectPlayer}
          />
        </>
      ) : (
        <RosterTable
          teams={game.teams}
          playerTeam={game.playerTeam}
          accumulated={mergedAccumulated}
          onSelect={game.selectPlayer}
        />
      )}
    </>
  );
}
