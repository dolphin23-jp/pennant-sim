import { useId, useState } from 'react';

import { FIELD_POSITIONS, MATURITY_TYPES, SPECIAL_INDEX } from '../../../data';
import {
  aptitudeRank,
  DRAFT_AGE_RANGE,
  DRAFT_PITCHER_ROLES,
  displayPotentialOVR,
  freshSeed,
  isForeignPlayer,
  ratingToGrade,
  rebuildAsRookie,
  ROOKIE_TIER_LABEL,
  specialLevel,
  velocityToKmh,
} from '../../../engine';
import type {
  DraftOrigin,
  FieldPosition,
  Maturity,
  PitcherRole,
  Player,
  PotentialClass,
  RookieHandChoice,
  RookieRebuildSpec,
  RookieTier,
} from '../../../engine';
import { useConfirm } from '../../ConfirmDialog';
import { Button, Card, SectionTitle } from '../../ui';
import { breakLevel } from '../pitchArsenal';
import { overallOf, paramFieldsFor } from './editModel';

const ORIGINS: DraftOrigin[] = ['高卒', '大卒', '社会人'];
const PITCHER_ROLES = [...new Set(DRAFT_PITCHER_ROLES)] as PitcherRole[];
const AGES = Array.from({ length: 26 }, (_, index) => 15 + index);
const TIERS = Object.keys(ROOKIE_TIER_LABEL) as RookieTier[];

/** The panel's choices as the selects hold them: '' is おまかせ. */
interface Choices {
  origin: '' | DraftOrigin;
  age: string;
  side: 'keep' | 'switch';
  position: '' | 'keep' | FieldPosition | PitcherRole;
  maturity: '' | Maturity;
  potentialClass: '' | PotentialClass;
  talent: '' | 'yes' | 'no';
  tier: '' | RookieTier;
  hand: RookieHandChoice;
  rookieSalary: boolean;
}

const INITIAL: Choices = {
  origin: '',
  age: '',
  side: 'keep',
  position: 'keep',
  maturity: '',
  potentialClass: '',
  talent: '',
  tier: '',
  hand: 'keep',
  rookieSalary: false,
};

function specFrom(choices: Choices, player: Player): RookieRebuildSpec {
  const isPitcher = choices.side === 'keep' ? player.isP : !player.isP;
  return {
    origin: choices.origin || undefined,
    age: choices.age ? Number(choices.age) : undefined,
    isPitcher,
    position: choices.position || undefined,
    maturity: choices.maturity || undefined,
    potentialClass: choices.talent === 'yes' ? 'elite' : choices.potentialClass || undefined,
    generationalTalent:
      choices.talent === 'yes' ? true : choices.talent === 'no' ? false : undefined,
    tier: choices.tier || undefined,
    hand: choices.hand,
    rookieSalary: choices.rookieSalary,
  };
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange(next: T): void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="debug-rebuild__field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const gradeText = (key: string, value: number | undefined) =>
  value == null
    ? '―'
    : key === 'vel'
      ? `${velocityToKmh(value)}km/h`
      : `${ratingToGrade(value)} ${Math.round(value)}`;

function profileRows(player: Player): Array<[string, string]> {
  const potential = displayPotentialOVR(player);
  return [
    ['年齢・出身', `${player.age}歳・${player.draftOrigin ?? '―'}`],
    ['投打・守備', player.isP ? `投手（${player.role ?? '―'}）` : `野手（${player.pos ?? '―'}）`],
    ['利き腕', player.isP ? `${player.hand?.th ?? '右'}投` : `${player.hand?.bat ?? '右'}打`],
    ['成長タイプ', player.mat],
    [
      '潜在クラス',
      `${player.potentialClass ?? 'standard'}${player.generationalTalent ? '・規格外素材' : ''}`,
    ],
    ['総合力', String(overallOf(player))],
    ['潜在OVR', potential == null ? '―' : String(potential)],
  ];
}

const pitchText = (player: Player) =>
  player.isP
    ? (player.p.pitches ?? [])
        .filter((pitch) => pitch.type !== '直球')
        .map((pitch) => `${pitch.type}${breakLevel(pitch.brk)}`)
        .join('・') || 'なし'
    : '―';

const specialText = (player: Player) =>
  Object.keys(player.specialLevels ?? {})
    .map((id) => {
      const level = specialLevel(player, id);
      const name = SPECIAL_INDEX[id]?.n ?? id;
      return level > 1 ? `${name}${level}` : name;
    })
    .join('・') || 'なし';

const aptitudeText = (player: Player) =>
  player.isP
    ? '―'
    : (player.positions ?? [])
        .filter((entry) => entry.apt > 0)
        .sort((first, second) => second.apt - first.apt)
        .map((entry) => `${entry.pos.replace('手', '')}${aptitudeRank(entry.apt)}`)
        .join('・') || 'なし';

/** The player now and as they would be made again, side by side. */
function Comparison({ before, after }: { before: Player; after: Player }) {
  const keys = new Map(
    [...paramFieldsFor(after), ...paramFieldsFor(before)].map((field) => [field.key, field.label]),
  );
  const rows: Array<[string, string, string]> = [
    ...profileRows(before).map(([label, text], index): [string, string, string] => [
      label,
      text,
      profileRows(after)[index]?.[1] ?? '―',
    ]),
    ...[...keys].map(([key, label]): [string, string, string] => [
      label,
      gradeText(key, before.p[key]),
      gradeText(key, after.p[key]),
    ]),
    ['球種', pitchText(before), pitchText(after)],
    ['特殊能力', specialText(before), specialText(after)],
    ['守備適性', aptitudeText(before), aptitudeText(after)],
  ];
  return (
    <table className="debug-rebuild__compare">
      <thead>
        <tr>
          <th scope="col">項目</th>
          <th scope="col">今</th>
          <th scope="col">作り直し後</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, from, to]) => (
          <tr key={label} className={from !== to ? 'debug-rebuild__row--changed' : undefined}>
            <th scope="row">{label}</th>
            <td>{from}</td>
            <td>{to}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * デバッグ：新人として作り直す. The user fixes what they want (origin, age, side, position,
 * growth type, potential class, 規格外素材, 素材の格, hands), draws as often as they like from
 * the panel's own stream, compares, and applies after a confirmation; 元に戻す puts the player back.
 */
export function RookieRebuildPanel({
  player,
  debutYear,
  busyReason,
  hasUnsavedEdits,
  onApply,
}: {
  player: Player;
  /** The season the player plays as the new rookie. */
  debutYear: number;
  /** Why the panel cannot be used now (a game being played or skipped), or null. */
  busyReason: string | null;
  hasUnsavedEdits: boolean;
  /** Saves the player (the rebuilt one, or the one before when undoing). */
  onApply(next: Player): void;
}) {
  const confirm = useConfirm();
  const [choices, setChoices] = useState<Choices>(INITIAL);
  const [seed, setSeed] = useState<number | null>(null);
  const [applied, setApplied] = useState<{ previous: Player; rebuilt: Player } | null>(null);

  const spec = specFrom(choices, player);
  const preview = seed == null ? null : rebuildAsRookie(player, spec, { seed, debutYear });
  const targetIsPitcher = spec.isPitcher ?? player.isP;
  const change = (patch: Partial<Choices>) =>
    setChoices((current) => {
      const next = { ...current, ...patch };
      // Switching sides drops a kept position (it was the other side's).
      if (patch.side && next.side === 'switch' && next.position === 'keep') next.position = '';
      return next;
    });

  const ageRange = choices.origin ? DRAFT_AGE_RANGE[choices.origin] : null;
  const positionOptions: Array<{ value: Choices['position']; label: string }> = [
    ...(choices.side === 'keep' ? [{ value: 'keep' as const, label: '今と同じ' }] : []),
    { value: '', label: 'おまかせ' },
    ...(targetIsPitcher ? PITCHER_ROLES : FIELD_POSITIONS).map((value) => ({
      value,
      label: value,
    })),
  ];
  const handOptions: Array<{ value: RookieHandChoice; label: string }> = [
    { value: 'keep', label: '今と同じ' },
    { value: 'reroll', label: '作り直す' },
    { value: '右', label: targetIsPitcher ? '右投' : '右打' },
    { value: '左', label: targetIsPitcher ? '左投' : '左打' },
    ...(targetIsPitcher ? [] : [{ value: '両' as const, label: '両打' }]),
  ];

  const apply = async () => {
    if (!preview) return;
    const ok = await confirm({
      title: '新人として作り直しますか？',
      message: `${player.name}の能力・潜在・成長タイプ・球種・特殊能力・守備適性・プロ入り前の経歴を作り直し、故障・疲労・調子・成長の記録・在籍年数を初期化します。過去の成績と表彰は記録として残ります。`,
      details: [
        `${debutYear}年の新人として扱います（新人王の対象になります）。`,
        choices.rookieSalary ? '年俸を新人の額にします。' : '契約と年俸はそのままです。',
        ...(hasUnsavedEdits ? ['編集中で保存していない変更は破棄されます。'] : []),
      ],
      confirmLabel: '作り直す',
    });
    if (!ok) return;
    setApplied({ previous: player, rebuilt: preview });
    setSeed(null);
    onApply(preview);
  };

  const undo = async () => {
    if (!applied) return;
    const ok = await confirm({
      title: '作り直す前に戻しますか？',
      message: `${player.name}を作り直す前の能力と状態に戻します。`,
      confirmLabel: '元に戻す',
    });
    if (!ok) return;
    onApply(applied.previous);
    setApplied(null);
  };

  const disabled = busyReason != null;
  return (
    <Card className="detail-card detail-card--wide debug-rebuild" ariaLabel="新人として作り直す">
      <SectionTitle>新人として作り直す</SectionTitle>
      <p className="debug-rebuild__lead">
        名前・所属・背番号・過去の成績と表彰はそのままに、ドラフトで生まれうる新人として能力を作り直します。指定しない項目（おまかせ）は、ドラフトと同じ確率で決まります。何度引き直しても、このあとの試合の結果には影響しません。
      </p>
      {busyReason && <p className="debug-rebuild__busy">{busyReason}</p>}
      {(isForeignPlayer(player) || player.mlbSeasons != null) && (
        <p className="debug-rebuild__note">
          {isForeignPlayer(player) ? '外国人選手' : 'メジャー帰りの選手'}
          は、国内の新人として作り直します（{isForeignPlayer(player) ? '外国人' : 'メジャー経験'}
          の扱いが外れます）。
        </p>
      )}
      <div className="debug-rebuild__grid">
        <Select
          label="出身"
          value={choices.origin}
          disabled={disabled}
          options={[
            { value: '', label: 'おまかせ' },
            ...ORIGINS.map((value) => ({ value, label: value })),
          ]}
          onChange={(origin) => change({ origin })}
        />
        <Select
          label={`年齢${ageRange ? `（通常 ${ageRange[0]}〜${ageRange[1]}歳）` : ''}`}
          value={choices.age}
          disabled={disabled}
          options={[
            { value: '', label: 'おまかせ' },
            ...AGES.map((age) => ({ value: String(age), label: `${age}歳` })),
          ]}
          onChange={(age) => change({ age })}
        />
        <Select
          label="投手／野手"
          value={choices.side}
          disabled={disabled}
          options={[
            { value: 'keep', label: `今と同じ（${player.isP ? '投手' : '野手'}）` },
            { value: 'switch', label: `${player.isP ? '野手' : '投手'}に切り替える` },
          ]}
          onChange={(side) => change({ side })}
        />
        <Select
          label={targetIsPitcher ? '役割' : '守備位置'}
          value={choices.position}
          disabled={disabled}
          options={positionOptions}
          onChange={(position) => change({ position })}
        />
        <Select
          label="成長タイプ"
          value={choices.maturity}
          disabled={disabled}
          options={[
            { value: '', label: 'おまかせ' },
            ...MATURITY_TYPES.map((value) => ({ value, label: value })),
          ]}
          onChange={(maturity) => change({ maturity })}
        />
        <Select
          label="潜在クラス"
          value={choices.talent === 'yes' ? 'elite' : choices.potentialClass}
          disabled={disabled || choices.talent === 'yes'}
          options={[
            { value: '', label: 'おまかせ' },
            { value: 'standard', label: 'standard' },
            { value: 'elite', label: 'elite' },
          ]}
          onChange={(potentialClass) => change({ potentialClass })}
        />
        <Select
          label="規格外素材"
          value={choices.talent}
          disabled={disabled}
          options={[
            { value: '', label: 'おまかせ' },
            { value: 'no', label: 'なし' },
            { value: 'yes', label: 'あり（潜在は elite）' },
          ]}
          onChange={(talent) => change({ talent })}
        />
        <Select
          label="素材の格"
          value={choices.tier}
          disabled={disabled}
          options={[
            { value: '', label: 'おまかせ' },
            ...TIERS.map((value) => ({ value, label: ROOKIE_TIER_LABEL[value] })),
          ]}
          onChange={(tier) => change({ tier })}
        />
        <Select
          label="利き腕"
          value={choices.hand}
          disabled={disabled}
          options={handOptions}
          onChange={(hand) => change({ hand })}
        />
        <label className="debug-rebuild__field debug-rebuild__check">
          <input
            type="checkbox"
            checked={choices.rookieSalary}
            disabled={disabled}
            onChange={(event) => change({ rookieSalary: event.target.checked })}
          />
          <span>年俸も新人の額にする</span>
        </label>
      </div>
      <p className="debug-rebuild__hint">
        素材型と有望株は同じ格で、19歳以下を素材型と呼びます。規格外素材は能力の格にかかわらず作れます。
      </p>

      <div className="debug-rebuild__actions">
        <Button onClick={() => setSeed(freshSeed())} disabled={disabled}>
          {preview ? '引き直す' : '生成'}
        </Button>
        {preview && (
          <Button onClick={() => void apply()} disabled={disabled} color="var(--color-danger)">
            この内容で反映
          </Button>
        )}
        {preview && (
          <Button onClick={() => setSeed(null)} color="var(--color-surface-muted)">
            やめる
          </Button>
        )}
      </div>

      {preview && <Comparison before={player} after={preview} />}

      {applied && !preview && (
        <div className="debug-rebuild__applied" role="status">
          <span>✓ 新人として作り直しました（自動保存されます）。</span>
          <Button
            onClick={() => void undo()}
            color="var(--color-surface-muted)"
            disabled={disabled}
          >
            元に戻す
          </Button>
        </div>
      )}
    </Card>
  );
}
