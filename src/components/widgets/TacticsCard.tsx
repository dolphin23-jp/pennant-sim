import { useMemo, useState } from 'react';

import {
  changedTactics,
  DEFAULT_TEAM_TACTICS,
  normalizeRosterPolicy,
  ROSTER_POLICY_CHOICES,
  ROSTER_POLICY_EXPLANATION,
  ROSTER_POLICY_LABEL,
  TACTIC_CATEGORY_LABEL,
  TACTIC_CHOICES,
  TACTIC_LABEL,
  type AccumulatedStats,
  type RosterPolicy,
  type TeamTactics,
} from '../../engine';
import { useGameState } from '../../state/gameState';
import { Card, SectionTitle, SegmentedControl } from '../ui';

/** What each choice trades away, one line under the picker. */
const TACTIC_EXPLANATION: { [K in keyof TeamTactics]: Record<TeamTactics[K], string> } = {
  steal: {
    aggressive: '足の遅い走者や強肩の捕手にも仕掛けます。盗塁は増えますが、盗塁死も増えます。',
    standard: '走力と相手バッテリーを見て、見込みのある走者を走らせます。',
    cautious: '成功しやすい走者に絞ります。盗塁死は減りますが、盗塁も減ります。',
  },
  bunt: {
    often: '打力のある打者にも送らせます。1点は取りやすくなりますが、大量点は減ります。',
    standard: '打力の低い打者や、終盤の接戦で送りバントをします。',
    rarely: '打てない打者に限って送らせます。大量点を狙えますが、1点は取りにくくなります。',
  },
  bullpen: {
    early: '先発を早めに降ろし、救援陣でつなぎます。救援投手の登板と疲労が増えます。',
    standard: '球数と失点を見て、先発を交代します。',
    starterLong: '先発に長いイニングを任せます。救援は休めますが、終盤に打たれやすくなります。',
  },
  closer: {
    saveOnly: '同点の9回以降は抑えを温存し、リードした場面に備えます。',
    tiedToo: '標準の起用です。9回以降は同点でも抑えを投入します。',
  },
  bench: {
    active:
      '7回以降の接戦で、代打・代走・守備固めを早めに出します。控えの出番は増えますが、終盤にベンチが手薄になります。',
    standard: '7回以降の接戦で、はっきり上回る控えがいれば代打・代走・守備固めを出します。',
    none: '先発メンバーで最後まで戦います（故障などで守れない場合を除く）。',
  },
};

type TacticsScope = 'offense' | 'pitching';

const SCOPE_KEYS: Record<TacticsScope, Array<keyof TeamTactics>> = {
  offense: ['steal', 'bunt', 'bench'],
  pitching: ['bullpen', 'closer'],
};

/** Shorter names for the dashboard's one-line summary. */
const SUMMARY_LABEL: Record<keyof TeamTactics, string> = {
  steal: '盗塁',
  bunt: 'バント',
  bullpen: '継投',
  closer: '抑え',
  bench: '控え',
};

const SCOPE_TITLE: Record<TacticsScope, string> = {
  offense: '作戦方針（攻撃）',
  pitching: '作戦方針（継投）',
};

interface Totals {
  sb: number;
  cs: number;
  sh: number;
  starts: number;
  relief: number;
}

function totalsOf(stats: AccumulatedStats): Totals {
  const totals: Totals = { sb: 0, cs: 0, sh: 0, starts: 0, relief: 0 };
  for (const line of Object.values(stats)) {
    if (line.type === 'bat') {
      totals.sb += line.sb;
      totals.cs += line.cs;
      totals.sh += line.bnt;
    } else {
      totals.starts += line.gs;
      totals.relief += line.g - line.gs;
    }
  }
  return totals;
}

/** This season's running game and bullpen use, the club's against the league's average. */
function seasonLine(
  scope: TacticsScope,
  own: Totals,
  league: Totals,
  clubs: number,
): string | null {
  if (!own.starts) return null;
  if (scope === 'offense') {
    const attempts = own.sb + own.cs;
    const rate = attempts ? `（成功率${Math.round((own.sb / attempts) * 100)}%）` : '';
    const average = (total: number) => Math.round(total / Math.max(1, clubs));
    return `今季 盗塁${own.sb}${rate}・犠打${own.sh} ／ リーグ平均 盗塁${average(league.sb)}・犠打${average(league.sh)}`;
  }
  const perGame = (totals: Totals) => (totals.relief / Math.max(1, totals.starts)).toFixed(1);
  return `今季 救援登板 1試合平均${perGame(own)}人 ／ リーグ平均${perGame(league)}人`;
}

/**
 * 作戦方針 for the user's club, the half that belongs on this screen: steals and bunts with
 * the lineup, the starter's leash and the closer with the staff. A choice is saved at once
 * and used from the next game.
 */
export function TacticsCard({ scope }: { scope: TacticsScope }) {
  const game = useGameState();
  const [status, setStatus] = useState('');
  const tactics = game.tactics;
  const ownTeam = game.playerTeam && game.teams ? game.teams[game.playerTeam] : null;
  const rosterPolicy = normalizeRosterPolicy(ownTeam?.rosterPolicy);
  const clubs = Object.keys(game.teams ?? {}).length;
  const line = useMemo(
    () => seasonLine(scope, totalsOf(game.accumulated), totalsOf(game.leagueAccumulated), clubs),
    [scope, game.accumulated, game.leagueAccumulated, clubs],
  );

  const choose = <K extends keyof TeamTactics>(key: K, value: TeamTactics[K]) => {
    if (tactics[key] === value) return;
    game.setTactics({ ...tactics, [key]: value });
    setStatus(
      `${TACTIC_CATEGORY_LABEL[key]}を「${TACTIC_LABEL[key][value]}」にしました。次の試合から使います。`,
    );
  };

  const chooseRosterPolicy = (nextPolicy: RosterPolicy) => {
    if (!game.teams || !game.playerTeam || !ownTeam || rosterPolicy === nextPolicy) return;
    game.replaceTeams(
      {
        ...game.teams,
        [game.playerTeam]: { ...ownTeam, rosterPolicy: nextPolicy },
      },
      { autosave: true },
    );
    setStatus(
      `起用・編成方針を「${ROSTER_POLICY_LABEL[nextPolicy]}」にしました。AIオーダーと一軍自動編成に反映されます。`,
    );
  };

  const row = <K extends keyof TeamTactics>(key: K) => (
    <div className="tactics-card__row" key={key}>
      <span className="tactics-card__label">{TACTIC_CATEGORY_LABEL[key]}</span>
      <SegmentedControl<TeamTactics[K]>
        options={TACTIC_CHOICES[key].map((id) => ({
          id,
          label: TACTIC_LABEL[key][id],
          // The closer's default is not called 標準, so screen readers are told which it is.
          ariaLabel: `${TACTIC_CATEGORY_LABEL[key]}：${TACTIC_LABEL[key][id]}${
            id === DEFAULT_TEAM_TACTICS[key] && id !== 'standard' ? '（標準）' : ''
          }`,
        }))}
        value={tactics[key]}
        onChange={(value) => choose(key, value)}
        ariaLabel={`${TACTIC_CATEGORY_LABEL[key]}の方針`}
      />
      <p className="tactics-card__explain">{TACTIC_EXPLANATION[key][tactics[key]]}</p>
    </div>
  );

  const changed = changedTactics(tactics).filter((key) => SCOPE_KEYS[scope].includes(key));
  const hasChange = changed.length > 0 || (scope === 'offense' && rosterPolicy !== 'balanced');
  return (
    <Card ariaLabel={SCOPE_TITLE[scope]} className="tactics-card">
      <div className="tactics-card__head">
        <SectionTitle>{SCOPE_TITLE[scope]}</SectionTitle>
        <span className="tactics-card__badge">{hasChange ? '変更あり' : 'すべて標準'}</span>
      </div>
      <p className="tactics-card__lead">
        レギュラーシーズンの自球団の試合で使います。起用・編成方針はおまかせ進行時の一軍昇格・AIオーダーにも反映されます。
      </p>
      <div className="tactics-card__rows">
        {scope === 'offense' && ownTeam && (
          <div className="tactics-card__row">
            <span className="tactics-card__label">起用・編成方針</span>
            <SegmentedControl<RosterPolicy>
              options={ROSTER_POLICY_CHOICES.map((id) => ({
                id,
                label: ROSTER_POLICY_LABEL[id],
                ariaLabel: `起用・編成方針：${ROSTER_POLICY_LABEL[id]}`,
              }))}
              value={rosterPolicy}
              onChange={chooseRosterPolicy}
              ariaLabel="起用・編成方針"
            />
            <p className="tactics-card__explain">{ROSTER_POLICY_EXPLANATION[rosterPolicy]}</p>
          </div>
        )}
        {SCOPE_KEYS[scope].map((key) => row(key))}
      </div>
      {line && <p className="tactics-card__season">{line}</p>}
      <p className="tactics-card__status" role="status" aria-live="polite">
        {status}
      </p>
    </Card>
  );
}

/** The club's 作戦方針 in one small line: only the settings that differ from the standard. */
export function TacticsSummary({ tactics }: { tactics: TeamTactics }) {
  const changed = changedTactics(tactics);
  const named = <K extends keyof TeamTactics>(key: K) =>
    `${SUMMARY_LABEL[key]} ${TACTIC_LABEL[key][tactics[key]]}`;
  return (
    <p className="tactics-summary">
      <span className="tactics-summary__label">作戦方針</span>
      {changed.length ? changed.map(named).join('・') : 'すべて標準'}
    </p>
  );
}
