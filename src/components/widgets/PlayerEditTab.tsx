import { useEffect, useMemo, useState } from 'react';

import { FIELD_POSITIONS, MATURITY_TYPES, PITCH_TYPES, SPECIAL_INDEX } from '../../data';
import {
  displayOVR,
  formatManYen,
  kmhToVelocity,
  popularityOf,
  salaryOf,
  specialLevel,
  syncSpecialsFromLevels,
  TEMPERAMENT_LABEL,
  temperamentOf,
  velocityToKmh,
} from '../../engine';
import type { FieldPosition, PitcherRole, Player, Teams } from '../../engine';
import { useConfirm } from '../ConfirmDialog';
import { Button, Card, SectionTitle } from '../ui';
import { ChipGroup, RatingSlider, StepButton, Stepper } from './debugEdit/controls';
import {
  APTITUDE_STEPS,
  aptitudeForStep,
  aptitudeStepOf,
  breakRatingForLevel,
  changeLines,
  currentToPotential,
  describeEdits,
  LEVEL_PRESETS,
  levelTargets,
  overallOf,
  paramFieldsFor,
  potentialToCurrent,
  presetKindOf,
  pushEdit,
  redoEdit,
  shiftAbilities,
  shiftToward,
  specialPoolFor,
  startHistory,
  undoEdit,
  withParam,
  withPitch,
  withPotential,
} from './debugEdit/editModel';
import { RookieRebuildPanel } from './debugEdit/RookieRebuildPanel';
import { breakLevel, BREAK_LEVEL_MAX } from './pitchArsenal';
import { PitchArsenalCard } from './PitchArsenalCard';
import {
  DEBUG_POTENTIAL_MAX,
  DEBUG_RATING_MAX,
  DEBUG_RATING_MIN,
  withAptitude,
  withSpecialLevel,
} from './playerEdit';

const PITCHER_ROLES: PitcherRole[] = ['先発', 'リリーフ', 'クローザー'];
/** 球速's track shows 120-165km/h; ± reaches the rest. */
const VELOCITY_TRACK = [kmhToVelocity(120), kmhToVelocity(165)] as const;
const kmhStep = (value: number, delta: number) => kmhToVelocity(velocityToKmh(value) + delta);
const kmhText = (value: number) => `${velocityToKmh(value)}km/h`;
const BREAK_LEVELS = Array.from({ length: BREAK_LEVEL_MAX }, (_, index) => String(index + 1));
/** How many changes the confirmation lists before summing up the rest. */
const CHANGE_LIST_LIMIT = 24;

function TextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange(next: string): void;
}) {
  return (
    <label className="debug-text">
      <span>{label}</span>
      <input type="text" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

/** 総合力 as it stands now, and the rating at each position (role) the player can take. */
function RoleRatings({ player }: { player: Player }) {
  const entries = player.isP
    ? PITCHER_ROLES.map((role) => ({
        label: role === 'リリーフ' ? '中継ぎ' : role === 'クローザー' ? '抑え' : role,
        value: displayOVR({ ...player, role }),
        own: role === player.role,
      }))
    : [...(player.positions ?? [])]
        .filter((entry) => entry.apt > 0)
        .sort((first, second) => second.apt - first.apt)
        .slice(0, 4)
        .map((entry) => ({
          label: entry.pos.replace('手', ''),
          value: displayOVR(player, entry.pos),
          own: entry.pos === player.pos,
        }));
  return (
    <span className="debug-summary__roles">
      {entries.map((entry) => (
        <span
          key={entry.label}
          className={`debug-summary__role${entry.own ? ' debug-summary__role--own' : ''}`}
        >
          {entry.label} {entry.value}
        </span>
      ))}
    </span>
  );
}

/**
 * 編集(Debug). Every value is changed by touch: abilities on sliders with ±1/±5 that run while
 * held, the rest on steppers and chips; nothing needs the keyboard. The edits stay a draft
 * (with 元に戻す/やり直す) until 保存して反映, which lists them for a last look. The modal is
 * told whenever there is an unsaved draft, so leaving the player asks first.
 */
export function PlayerEditTab({
  player,
  onSave,
  onPendingChange,
  busyReason = null,
  debutYear,
  teams,
}: {
  player: Player;
  onSave(next: Player): void;
  /** The unsaved draft, or null when there is none. */
  onPendingChange?(pending: Player | null): void;
  /** Why changes cannot be saved right now (a game being played or skipped), or null. */
  busyReason?: string | null;
  /** The season a player remade as a rookie plays first. */
  debutYear: number;
  teams: Teams | null;
}) {
  const confirm = useConfirm();
  const [history, setHistory] = useState(() => startHistory(player));
  const [savedNotice, setSavedNotice] = useState(false);
  const draft = history.present;
  const changes = useMemo(() => describeEdits(player, draft), [player, draft]);
  const dirty = changes.length > 0;

  useEffect(() => {
    onPendingChange?.(dirty ? draft : null);
  }, [dirty, draft, onPendingChange]);
  useEffect(() => () => onPendingChange?.(null), [onPendingChange]);

  const presetKind = presetKindOf(draft);
  const targets = useMemo(() => levelTargets(teams, presetKind), [teams, presetKind]);

  const edit = (key: string | undefined, change: (current: Player) => Player) => {
    setSavedNotice(false);
    setHistory((current) => pushEdit(current, change(current.present), key));
  };

  const save = async () => {
    if (!dirty || busyReason) return;
    const lines = changeLines(changes);
    const ok = await confirm({
      title: 'この内容で反映しますか？',
      message: `${draft.name}の変更${changes.length}件をゲームに反映し、自動保存します。`,
      details:
        lines.length > CHANGE_LIST_LIMIT
          ? [...lines.slice(0, CHANGE_LIST_LIMIT), `ほか${lines.length - CHANGE_LIST_LIMIT}件`]
          : lines,
      confirmLabel: '反映する',
    });
    if (!ok) return;
    const saved = syncSpecialsFromLevels(draft);
    onSave(saved);
    setHistory(startHistory(saved));
    setSavedNotice(true);
  };

  const discard = async () => {
    if (!dirty) return;
    const ok = await confirm({
      title: '変更を破棄しますか？',
      message: `保存していない変更${changes.length}件を取り消し、保存されている内容に戻します。`,
      confirmLabel: '破棄する',
      danger: true,
    });
    if (!ok) return;
    setHistory(startHistory(player));
    setSavedNotice(false);
  };

  const applyRebuild = (next: Player) => {
    onSave(next);
    setHistory(startHistory(next));
    setSavedNotice(false);
  };

  const paramFields = paramFieldsFor(draft);
  const specialPool = specialPoolFor(draft);
  const pitches = draft.p.pitches ?? [];
  const unusedPitchTypes = PITCH_TYPES.filter(
    (type) => !pitches.some((pitch) => pitch.type === type),
  );
  const originalOverall = overallOf(player);
  const overall = overallOf(draft);

  return (
    <div className="detail-grid debug-editor">
      <div className="debug-summary detail-card--wide" aria-label="編集中の総合力と保存">
        <div className="debug-summary__ovr">
          <span>総合力</span>
          <strong>{overall}</strong>
          {overall !== originalOverall && <span className="debug-was">元 {originalOverall}</span>}
          <RoleRatings player={draft} />
        </div>
        <div className="debug-summary__actions">
          <button
            type="button"
            className="debug-summary__history"
            onClick={() => setHistory(undoEdit)}
            disabled={!history.past.length}
            aria-label="直前の変更を元に戻す"
            title="元に戻す"
          >
            ↶
          </button>
          <button
            type="button"
            className="debug-summary__history"
            onClick={() => setHistory(redoEdit)}
            disabled={!history.future.length}
            aria-label="元に戻した変更をやり直す"
            title="やり直す"
          >
            ↷
          </button>
          <span className="debug-summary__count" aria-live="polite">
            {dirty
              ? `未保存の変更 ${changes.length}件`
              : savedNotice
                ? '✓ 反映しました'
                : '変更なし'}
          </span>
          <Button onClick={() => void save()} disabled={!dirty || busyReason != null}>
            保存して反映
          </Button>
        </div>
        {busyReason && <p className="debug-summary__busy">{busyReason}</p>}
      </div>

      <div className="debug-banner detail-card--wide">
        デバッグ専用の編集画面です。変更は「保存して反映」を押すまで下書きのままで、押すと変更点を確認してからゲームに反映・自動保存します。通常の育成・成績システムは経由しません。
      </div>

      <RookieRebuildPanel
        player={player}
        debutYear={debutYear}
        busyReason={busyReason}
        hasUnsavedEdits={dirty}
        onApply={applyRebuild}
      />

      <Card className="detail-card detail-card--wide" ariaLabel="基本情報の編集">
        <SectionTitle>プロフィール</SectionTitle>
        <div className="debug-stack">
          <TextField
            label="名前"
            value={draft.name}
            onChange={(name) => edit('name', (current) => ({ ...current, name }))}
          />
          <Stepper
            label="年齢"
            value={draft.age}
            original={player.age}
            min={15}
            max={50}
            format={(age) => `${age}歳`}
            onChange={(age) => edit('age', (current) => ({ ...current, age }))}
          />
          {draft.isP ? (
            <ChipGroup
              label="役割"
              value={draft.role ?? '先発'}
              original={player.role ?? '先発'}
              options={PITCHER_ROLES.map((role) => ({ value: role, label: role }))}
              onChange={(role) => edit(undefined, (current) => ({ ...current, role }))}
            />
          ) : (
            <ChipGroup
              label="本職の守備位置"
              value={draft.pos as FieldPosition}
              original={player.pos as FieldPosition}
              options={FIELD_POSITIONS.map((pos) => ({ value: pos, label: pos }))}
              onChange={(pos) =>
                edit(undefined, (current) => withAptitude({ ...current, pos }, pos, 100))
              }
            />
          )}
          <ChipGroup
            label="投"
            value={draft.hand?.th ?? '右'}
            original={player.hand?.th ?? '右'}
            options={[
              { value: '右', label: '右投' },
              { value: '左', label: '左投' },
            ]}
            onChange={(th) =>
              edit(undefined, (current) => ({ ...current, hand: { ...current.hand, th } }))
            }
          />
          <ChipGroup
            label="打"
            value={draft.hand?.bat ?? '右'}
            original={player.hand?.bat ?? '右'}
            options={[
              { value: '右', label: '右打' },
              { value: '左', label: '左打' },
              { value: '両', label: '両打' },
            ]}
            onChange={(bat) =>
              edit(undefined, (current) => ({ ...current, hand: { ...current.hand, bat } }))
            }
          />
          <ChipGroup
            label="成長タイプ"
            value={draft.mat}
            original={player.mat}
            options={MATURITY_TYPES.map((type) => ({ value: type, label: type }))}
            onChange={(mat) => edit(undefined, (current) => ({ ...current, mat }))}
          />
          <ChipGroup
            label="潜在クラス"
            value={draft.potentialClass ?? 'standard'}
            original={player.potentialClass ?? 'standard'}
            options={[
              { value: 'standard', label: 'standard' },
              { value: 'elite', label: 'elite' },
            ]}
            onChange={(potentialClass) =>
              edit(undefined, (current) => ({ ...current, potentialClass }))
            }
          />
          <ChipGroup
            label="規格外素材"
            value={draft.generationalTalent ? 'yes' : 'no'}
            original={player.generationalTalent ? 'yes' : 'no'}
            options={[
              { value: 'no', label: 'なし' },
              { value: 'yes', label: 'あり' },
            ]}
            onChange={(value) =>
              edit(undefined, (current) => ({ ...current, generationalTalent: value === 'yes' }))
            }
          />
        </div>
      </Card>

      <Card className="detail-card detail-card--wide" ariaLabel="人気・契約・状態の編集">
        <SectionTitle>人気・契約・状態</SectionTitle>
        <div className="debug-stack">
          <RatingSlider
            id="popularity"
            label="人気"
            value={popularityOf(draft)}
            original={draft.popularity !== player.popularity ? popularityOf(player) : undefined}
            min={0}
            max={100}
            trackMin={0}
            trackMax={100}
            grade={null}
            onChange={(popularity, key) => edit(key, (current) => ({ ...current, popularity }))}
          />
          <Stepper
            label="年俸"
            value={Math.round(salaryOf(draft))}
            original={draft.salary !== player.salary ? Math.round(salaryOf(player)) : undefined}
            min={0}
            max={1_000_000}
            step={100}
            bigStep={1000}
            format={formatManYen}
            hint="−／＋で100万円、−−／＋＋で1,000万円"
            onChange={(salary) => edit('salary', (current) => ({ ...current, salary }))}
          />
          <Stepper
            label="契約年数"
            value={draft.contractYears ?? 0}
            original={player.contractYears ?? 0}
            min={0}
            max={10}
            format={(years) => `${years}年`}
            onChange={(contractYears) =>
              edit('contractYears', (current) => ({ ...current, contractYears }))
            }
          />
          <Stepper
            label="FA年数（在籍）"
            value={draft.serviceYears ?? 0}
            original={player.serviceYears ?? 0}
            min={0}
            max={30}
            format={(years) => `${years}年`}
            onChange={(serviceYears) =>
              edit('serviceYears', (current) => ({ ...current, serviceYears }))
            }
          />
          <Stepper
            label="故障日数"
            value={draft.injuryDays ?? 0}
            original={player.injuryDays ?? 0}
            min={0}
            max={365}
            bigStep={10}
            format={(days) => (days > 0 ? `${days}日` : 'なし')}
            onChange={(injuryDays) => edit('injuryDays', (current) => ({ ...current, injuryDays }))}
          />
          <RatingSlider
            id="fatigue"
            label="疲労"
            value={Math.round(draft.fatigue ?? 0)}
            original={Math.round(player.fatigue ?? 0)}
            min={0}
            max={100}
            trackMin={0}
            trackMax={100}
            grade={null}
            onChange={(fatigue, key) => edit(key, (current) => ({ ...current, fatigue }))}
          />
          <ChipGroup
            label="気質"
            value={temperamentOf(draft)}
            original={temperamentOf(player)}
            options={(['bigStage', 'steady', 'pressure'] as const).map((value) => ({
              value,
              label: TEMPERAMENT_LABEL[value],
            }))}
            onChange={(temperament) => edit(undefined, (current) => ({ ...current, temperament }))}
          />
          <ChipGroup
            label="登録"
            value={draft.activeRoster === false ? 'farm' : 'active'}
            original={player.activeRoster === false ? 'farm' : 'active'}
            options={[
              { value: 'active', label: '一軍' },
              { value: 'farm', label: '二軍' },
            ]}
            onChange={(value) =>
              edit(undefined, (current) => ({ ...current, activeRoster: value === 'active' }))
            }
          />
        </div>
      </Card>

      <Card className="detail-card detail-card--wide" ariaLabel="能力値と潜在能力の編集">
        <SectionTitle>能力値（バー：現在値／目印：潜在の上限）</SectionTitle>
        <div className="debug-bulk" role="group" aria-label="まとめて調整">
          <Button
            onClick={() => edit(undefined, (current) => shiftAbilities(current, -5))}
            color="var(--color-surface-muted)"
          >
            全能力 −5
          </Button>
          <Button
            onClick={() => edit(undefined, (current) => shiftAbilities(current, 5))}
            color="var(--color-surface-muted)"
          >
            全能力 ＋5
          </Button>
          <Button
            onClick={() => edit(undefined, potentialToCurrent)}
            color="var(--color-surface-muted)"
          >
            潜在を現在値に合わせる
          </Button>
          <Button
            onClick={() => edit(undefined, currentToPotential)}
            color="var(--color-surface-muted)"
          >
            現在値を潜在まで上げる
          </Button>
        </div>
        <div className="debug-bulk" role="group" aria-label="目安に寄せる">
          <span className="debug-bulk__label">目安に寄せる（このリーグの総合力）</span>
          {LEVEL_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              onClick={() => edit(undefined, (current) => shiftToward(current, targets[preset.id]))}
              color="var(--color-surface-muted)"
              ariaLabel={`${preset.label}の目安（総合力${targets[preset.id]}）に寄せる`}
            >
              {preset.label}（{targets[preset.id]}）
            </Button>
          ))}
        </div>
        <div className="debug-stack">
          {paramFields.map(({ key, label }) => {
            const velocity = key === 'vel';
            const value = Number(draft.p[key] ?? 50);
            const potential = Number(draft.pot[key] ?? value);
            const originalValue = Number(player.p[key] ?? 50);
            return (
              <RatingSlider
                key={key}
                id={`p:${key}`}
                label={label}
                value={value}
                potential={potential}
                original={originalValue}
                originalPotential={Number(player.pot[key] ?? originalValue)}
                min={DEBUG_RATING_MIN}
                max={DEBUG_RATING_MAX}
                potentialMax={DEBUG_POTENTIAL_MAX}
                trackMin={velocity ? VELOCITY_TRACK[0] : 0}
                trackMax={velocity ? VELOCITY_TRACK[1] : DEBUG_POTENTIAL_MAX}
                step={velocity ? kmhStep : undefined}
                format={velocity ? kmhText : undefined}
                onChange={(next, editKey) =>
                  edit(editKey, (current) => withParam(current, key, next))
                }
                onPotentialChange={(next, editKey) =>
                  edit(editKey, (current) => withPotential(current, key, next))
                }
              />
            );
          })}
        </div>
      </Card>

      {draft.isP && (
        <Card className="detail-card detail-card--wide" ariaLabel="球種の編集">
          <SectionTitle>球種</SectionTitle>
          <div className="debug-stack">
            {pitches.map((pitch, index) => {
              const original = (player.p.pitches ?? []).find((entry) => entry.type === pitch.type);
              return (
                <div className="debug-pitch" key={`${pitch.type}:${index}`}>
                  <div className="debug-pitch__head">
                    <strong>{pitch.type}</strong>
                    {!original && <span className="debug-pitch__new">追加</span>}
                    <button
                      type="button"
                      className="debug-pitch__remove"
                      onClick={() =>
                        edit(undefined, (current) => ({
                          ...current,
                          p: {
                            ...current.p,
                            pitches: (current.p.pitches ?? []).filter((_, at) => at !== index),
                          },
                        }))
                      }
                      disabled={pitches.length <= 1}
                      aria-label={`${pitch.type}を削除`}
                    >
                      削除
                    </button>
                  </div>
                  {pitch.type !== '直球' && (
                    <ChipGroup
                      label="変化量"
                      value={String(breakLevel(pitch.brk))}
                      original={original ? String(breakLevel(original.brk)) : undefined}
                      options={BREAK_LEVELS.map((level) => ({ value: level, label: level }))}
                      onChange={(level) =>
                        edit(undefined, (current) =>
                          withPitch(current, index, {
                            brk: breakRatingForLevel(Number(level), pitch.brk),
                          }),
                        )
                      }
                    />
                  )}
                  <RatingSlider
                    id={`pitch:${pitch.type}:shr`}
                    label="キレ"
                    value={pitch.shr}
                    original={original?.shr}
                    min={0}
                    max={DEBUG_POTENTIAL_MAX}
                    trackMin={0}
                    trackMax={DEBUG_POTENTIAL_MAX}
                    onChange={(shr, key) =>
                      edit(key, (current) => withPitch(current, index, { shr }))
                    }
                  />
                  <RatingSlider
                    id={`pitch:${pitch.type}:ctl`}
                    label="制球"
                    value={pitch.ctl}
                    original={original?.ctl}
                    min={0}
                    max={DEBUG_POTENTIAL_MAX}
                    trackMin={0}
                    trackMax={DEBUG_POTENTIAL_MAX}
                    onChange={(ctl, key) =>
                      edit(key, (current) => withPitch(current, index, { ctl }))
                    }
                  />
                </div>
              );
            })}
          </div>
          {unusedPitchTypes.length > 0 && (
            <div className="debug-bulk" role="group" aria-label="球種を追加">
              <span className="debug-bulk__label">球種を追加</span>
              {unusedPitchTypes.map((type) => (
                <button
                  key={type}
                  type="button"
                  className="debug-chip"
                  onClick={() =>
                    edit(undefined, (current) => ({
                      ...current,
                      p: {
                        ...current.p,
                        pitches: [
                          ...(current.p.pitches ?? []),
                          { type, shr: 50, brk: breakRatingForLevel(4, 0), ctl: 50 },
                        ],
                      },
                    }))
                  }
                  aria-label={`${type}を追加`}
                >
                  ＋{type}
                </button>
              ))}
            </div>
          )}
        </Card>
      )}
      {draft.isP && <PitchArsenalCard player={draft} />}

      {!draft.isP && (
        <Card className="detail-card detail-card--wide" ariaLabel="守備適性の編集">
          <SectionTitle>守備適性（◎は本職）</SectionTitle>
          <div className="debug-stack">
            {FIELD_POSITIONS.map((pos) => {
              const value = draft.positions?.find((entry) => entry.pos === pos)?.apt ?? 0;
              const original = player.positions?.find((entry) => entry.pos === pos)?.apt ?? 0;
              const primary = pos === draft.pos;
              return (
                <ChipGroup
                  key={pos}
                  label={`${primary ? '◎' : ''}${pos}${value > 0 ? `（${value}）` : ''}`}
                  value={aptitudeStepOf(value)}
                  original={aptitudeStepOf(original)}
                  options={APTITUDE_STEPS.map((step) => ({
                    value: step,
                    label: step,
                    disabled: step === 'なし' && primary,
                  }))}
                  onChange={(step) =>
                    edit(undefined, (current) =>
                      withAptitude(current, pos, aptitudeForStep(step, value)),
                    )
                  }
                />
              );
            })}
          </div>
        </Card>
      )}

      <Card className="detail-card detail-card--wide" ariaLabel="特殊能力の編集">
        <SectionTitle>特殊能力</SectionTitle>
        <div className="debug-special-grid">
          {specialPool.map((special) => {
            const level = specialLevel(draft, special.id);
            const before = specialLevel(player, special.id);
            const maxLevel = SPECIAL_INDEX[special.id]?.tierMax ?? special.tierMax;
            return (
              <div
                className={`debug-special-row${level !== before ? ' debug-special-row--changed' : ''}`}
                key={special.id}
              >
                <span>
                  {special.n}
                  {special.rarity === 'gold' && (
                    <span className="special-badge special-badge--gold debug-special-row__gold">
                      ★
                    </span>
                  )}
                </span>
                <span className="debug-special-row__level">
                  <StepButton
                    label="−"
                    ariaLabel={`${special.n}のレベルを下げる`}
                    onStep={() =>
                      edit(`special:${special.id}`, (current) =>
                        withSpecialLevel(
                          current,
                          special.id,
                          Math.max(0, specialLevel(current, special.id) - 1),
                        ),
                      )
                    }
                    disabled={level <= 0}
                  />
                  <strong className="debug-special-row__value">{level}</strong>
                  <StepButton
                    label="＋"
                    ariaLabel={`${special.n}のレベルを上げる`}
                    onStep={() =>
                      edit(`special:${special.id}`, (current) =>
                        withSpecialLevel(
                          current,
                          special.id,
                          Math.min(maxLevel, specialLevel(current, special.id) + 1),
                        ),
                      )
                    }
                    disabled={level >= maxLevel}
                  />
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="detail-card--wide debug-actions">
        <Button
          onClick={() => void save()}
          disabled={!dirty || busyReason != null}
          ariaLabel="編集内容を保存して反映"
        >
          保存して反映
        </Button>
        <Button
          onClick={() => void discard()}
          disabled={!dirty}
          color="var(--color-surface-muted)"
          ariaLabel="編集内容を破棄"
        >
          変更を破棄
        </Button>
        {savedNotice && !dirty && (
          <span role="status" className="debug-actions__saved">
            ✓ 反映しました（自動保存されます）。
          </span>
        )}
      </div>
    </div>
  );
}
