import { useState, type CSSProperties } from 'react';

import { TINFO } from '../../../data';
import type { DraftPick, Player, TeamKey } from '../../../engine';
import {
  DRAFT_ROUNDS,
  roundBoard,
  signedProspect,
  type FirstRoundBid,
} from '../../../state/draftBoard';
import { roleLabel } from '../../../state/offseasonView';
import { SegmentedControl } from '../../ui';

/** 指名一覧: every club's pick, one round at a time. */
export function DraftBoard({
  picks,
  order,
  bids,
  currentRound,
  playerTeam,
  onSelectPlayer,
}: {
  picks: readonly DraftPick[];
  order: readonly TeamKey[];
  bids: readonly FirstRoundBid[];
  /** The round shown until the user picks another. */
  currentRound: number;
  playerTeam: TeamKey;
  onSelectPlayer(player: Player): void;
}) {
  const [chosenRound, setChosenRound] = useState<number | null>(null);
  const round = chosenRound ?? currentRound;
  const entries = roundBoard(round, picks, order, bids);
  const made = entries.filter((entry) => entry.pick).length;
  return (
    <div className="draft-board">
      <SegmentedControl
        ariaLabel="表示する巡目"
        value={String(round)}
        onChange={(value) => setChosenRound(Number(value))}
        options={Array.from({ length: DRAFT_ROUNDS }, (_, index) => ({
          id: String(index + 1),
          label: `${index + 1}巡`,
          ariaLabel: `第${index + 1}巡の指名を表示`,
        }))}
      />
      <p className="draft-board__status">
        第{round}巡 {made}/{entries.length}球団が指名
        {round === 1 ? '（同時入札）' : '（指名順）'}
      </p>
      <ol className="draft-board__list" aria-label={`第${round}巡の指名`}>
        {entries.map((entry) => {
          const own = entry.teamKey === playerTeam;
          const info = TINFO[entry.teamKey];
          const contested = entry.bid && entry.bid.bidders.length > 1;
          return (
            <li
              key={entry.teamKey}
              className={`draft-board__entry${own ? ' draft-board__entry--own' : ''}`}
              style={{ '--team-color': info.c } as CSSProperties}
            >
              <span className="draft-board__club">{info.ab}</span>
              {entry.pick ? (
                <span className="draft-board__pick">
                  <button
                    type="button"
                    className="roster-player-button"
                    onClick={() => onSelectPlayer(signedProspect(entry.pick!))}
                    aria-label={`${info.ab}の第${round}巡、${entry.pick.name}の詳細を表示`}
                  >
                    {entry.pick.name}
                  </button>
                  <span className="draft-board__meta">
                    {[entry.pick.draftOrigin, roleLabel(entry.pick)].filter(Boolean).join('・')}
                  </span>
                  {entry.bid && entry.bid.wave > 1 && (
                    <span className="draft-board__tag">外れ1位</span>
                  )}
                  {contested && (
                    <span className="draft-board__tag draft-board__tag--lottery">
                      {entry.bid!.bidders.length}球団競合
                    </span>
                  )}
                </span>
              ) : entry.lost ? (
                <span className="draft-board__pending">
                  抽選で外れ（{entry.lost.prospectName}）・再入札
                </span>
              ) : (
                <span className="draft-board__pending">指名前</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
