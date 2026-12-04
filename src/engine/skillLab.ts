import { PITCH_TYPES, PLAYER_DEVELOPMENT_BALANCE } from '../data';
import { calcOVR } from './ratings';
import { clamp, hashSeed, seededRandom } from './random';
import type { PitchDefinition, Player, SkillLabHistoryEntry, SkillLabKind } from './types';

export const MAX_SKILL_LAB_USES_PER_OFFSEASON = 2;

export const SKILL_LAB_LIMITS = {
  /** Sessions one player may take over a career. */
  careerSessions: 3,
  /** Past this age a remodel works within the player's potential and no longer widens it. */
  potentialExpansionMaxAge: 28,
} as const;

/** Kinds a player takes once in a career; a new pitch is limited by the pitch itself. */
const ONCE_PER_CAREER: ReadonlySet<SkillLabKind> = new Set([
  'sharpenPitch',
  'powerRemodel',
  'contactRemodel',
  'eyeRemodel',
]);

/** Sessions the player has taken over the career. */
export function skillLabSessions(player: Player): number {
  return (player.skillLabHistory ?? []).length;
}

/** Whether the player already took a session in the winter after the given season. */
export function hadSkillLabIn(player: Player, year: number): boolean {
  return (player.skillLabHistory ?? []).some((entry) => entry.year === year);
}

/** Whether a remodel at the player's age still widens the potential it works in. */
export function skillLabWidensPotential(player: Player): boolean {
  return player.age <= SKILL_LAB_LIMITS.potentialExpansionMaxAge;
}

/**
 * Why the player cannot take a session this winter, or null when the player can: one a
 * winter, three in a career, and only while a menu is left to take.
 */
export function skillLabBlock(player: Player, year: number): string | null {
  if (hadSkillLabIn(player, year)) return '今オフは実施済み';
  if (skillLabSessions(player) >= SKILL_LAB_LIMITS.careerSessions)
    return `通算${SKILL_LAB_LIMITS.careerSessions}回の上限に到達`;
  if (!availableSkillLabOptions(player).length) return '受けられるメニューがありません';
  return null;
}

export interface SkillLabOption {
  id: string;
  kind: SkillLabKind;
  label: string;
  pitchType?: string;
  preview: string;
}

export function availableSkillLabOptions(player: Player): SkillLabOption[] {
  const taken = new Set((player.skillLabHistory ?? []).map((entry) => entry.kind));
  return skillLabMenu(player).filter(
    (option) => !(ONCE_PER_CAREER.has(option.kind) && taken.has(option.kind)),
  );
}

function skillLabMenu(player: Player): SkillLabOption[] {
  const widens = skillLabWidensPotential(player);
  const within = `（${SKILL_LAB_LIMITS.potentialExpansionMaxAge + 1}歳以上は潜在の範囲内で伸びる）`;
  if (player.isP) {
    const owned = new Set((player.p.pitches ?? []).map((p) => p.type));
    const options: SkillLabOption[] = [];
    if ((player.p.pitches ?? []).length < 5) {
      for (const pitchType of PITCH_TYPES) {
        if (pitchType === '直球' || owned.has(pitchType)) continue;
        options.push({
          id: `newPitch:${pitchType}`,
          kind: 'newPitch',
          pitchType,
          label: `新球種「${pitchType}」習得`,
          preview: `持ち球に${pitchType}を追加（投球の幅・奪三振力向上、まれに制球微減リスク）`,
        });
      }
    }
    const breakingBalls = (player.p.pitches ?? []).filter((p) => p.type !== '直球');
    if (breakingBalls.length > 0) {
      const best = breakingBalls.slice().sort((a, b) => b.shr + b.brk - (a.shr + a.brk))[0]!;
      options.push({
        id: 'sharpenPitch',
        kind: 'sharpenPitch',
        pitchType: best.type,
        label: `決め球「${best.type}」徹底研磨`,
        preview: `${best.type}のキレ・変化量・制球を一段引き上げ`,
      });
    }
    return options;
  }

  return [
    {
      id: 'powerRemodel',
      kind: 'powerRemodel',
      label: '長打開花フォーム改造',
      preview: widens
        ? 'パワー+3〜5・潜在パワー拡張（引き換えにミート直がわずかに低下する場合あり）'
        : `パワー+3〜5${within}（ミート直がわずかに低下する場合あり）`,
    },
    {
      id: 'contactRemodel',
      kind: 'contactRemodel',
      label: '広角アジャスト打法改造',
      preview: widens
        ? 'ミート直・ミート変+2〜4・潜在拡張（引き換えにパワーがわずかに低下する場合あり）'
        : `ミート直・ミート変+2〜4${within}（パワーがわずかに低下する場合あり）`,
    },
    {
      id: 'eyeRemodel',
      kind: 'eyeRemodel',
      label: '選球・粘りアプローチ改造',
      preview: widens
        ? '選球眼+4〜6・ミート変+1〜2・潜在拡張（出塁率と球数稼ぎを強化）'
        : `選球眼+4〜6・ミート変+1〜2${within}`,
    },
  ];
}

export interface SkillLabResult {
  player: Player;
  entry: SkillLabHistoryEntry;
  deltaOvr: number;
  tradeoffNote: string | null;
}

/**
 * Applies an offseason new-pitch or batting-form remodel challenge (#3), or null when the
 * player cannot take it (see skillLabBlock) or the menu is not one the player can take.
 * Uses `seededRandom(hashSeed(...))` so main game RNG is 100% untouched.
 */
export function applySkillLabChallenge(
  player: Player,
  optionId: string,
  year: number,
): SkillLabResult | null {
  if (skillLabBlock(player, year)) return null;
  const option = availableSkillLabOptions(player).find((o) => o.id === optionId);
  if (!option) return null;
  const widens = skillLabWidensPotential(player);

  const rng = seededRandom(hashSeed(`skilllab:v1:${year}:${player.id}:${option.id}`));
  const maxRating = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
  const maxPot = PLAYER_DEVELOPMENT_BALANCE.potentialCeiling.elite;
  const params = { ...player.p };
  const pot = { ...player.pot };
  let tradeoffNote: string | null = null;
  let summary = '';
  // An older player's remodel raises a rating only as far as its potential allows.
  const raised = (key: 'pw' | 'cf' | 'cb' | 'dc', gain: number): number => {
    const before = Number(params[key] ?? 50);
    const ceiling = widens
      ? maxRating
      : Math.min(maxRating, Math.max(before, Number(pot[key] ?? before)));
    return clamp(before + gain, 1, ceiling);
  };

  if (player.isP && option.kind === 'newPitch' && option.pitchType) {
    const baseCtrl = Number(params.ctrl ?? 52);
    const baseNobi = Number(params.nobi ?? 52);
    const youthBonus = player.age <= 25 ? 5 : 0;
    const shr = clamp(Math.round(44 + baseNobi * 0.24 + youthBonus + rng() * 12), 38, 84);
    const brk = clamp(Math.round(45 + baseCtrl * 0.22 + youthBonus + rng() * 14), 38, 86);
    const ctl = clamp(Math.round(42 + baseCtrl * 0.3 + rng() * 10), 36, 82);
    const newPitch: PitchDefinition = { type: option.pitchType, shr, brk, ctl };
    params.pitches = [...(params.pitches ?? []), newPitch];

    if (rng() < (player.age >= 29 ? 0.28 : 0.14) && baseCtrl > 38) {
      params.ctrl = baseCtrl - 1;
      tradeoffNote = '新球種の手応えと引き換えに制球-1';
      summary = `${option.pitchType}習得（キレ${shr}/変化${brk}、制球-1）`;
    } else {
      summary = `${option.pitchType}習得（キレ${shr}/変化${brk}/制球${ctl}）`;
    }
  } else if (player.isP && option.kind === 'sharpenPitch') {
    const pitches = (params.pitches ?? []).map((p) => ({ ...p }));
    const target = pitches
      .filter((p) => p.type !== '直球')
      .sort((a, b) => b.shr + b.brk - (a.shr + a.brk))[0];
    if (target) {
      const dShr = 4 + Math.floor(rng() * 4);
      const dBrk = 4 + Math.floor(rng() * 4);
      const dCtl = 2 + Math.floor(rng() * 3);
      target.shr = clamp(target.shr + dShr, 1, 110);
      target.brk = clamp(target.brk + dBrk, 1, 110);
      target.ctl = clamp(target.ctl + dCtl, 1, 110);
      params.pitches = pitches;
      summary = `${target.type}研磨（キレ+${dShr}・変化+${dBrk}・制球+${dCtl}）`;
    } else {
      params.nobi = clamp(Number(params.nobi ?? 50) + 3, 1, maxRating);
      summary = '直球の球質改善（ノビ+3）';
    }
  } else if (!player.isP && option.kind === 'powerRemodel') {
    const pwGain = 3 + Math.floor(rng() * 3);
    const beforePw = Number(params.pw ?? 50);
    const afterPw = raised('pw', pwGain);
    params.pw = afterPw;
    if (widens) pot.pw = Math.min(maxPot, Math.max(Number(pot.pw ?? afterPw + 3) + 3, afterPw + 3));
    const cfDrop = rng() < 0.55 ? 1 : 0;
    if (cfDrop > 0 && Number(params.cf ?? 50) > 30) {
      params.cf = Number(params.cf ?? 50) - cfDrop;
      tradeoffNote = `フルスイング化に伴いミート直-${cfDrop}`;
      summary = `パワー+${afterPw - beforePw}${widens ? '・潜在拡張' : ''}（ミート直-${cfDrop}）`;
    } else {
      summary = `パワー+${afterPw - beforePw}${widens ? '・潜在パワー拡張' : ''}`;
    }
  } else if (!player.isP && option.kind === 'contactRemodel') {
    const cfGain = 2 + Math.floor(rng() * 3);
    const cbGain = 2 + Math.floor(rng() * 3);
    const beforeCf = Number(params.cf ?? 50);
    const beforeCb = Number(params.cb ?? 50);
    params.cf = raised('cf', cfGain);
    params.cb = raised('cb', cbGain);
    if (widens) {
      pot.cf = Math.min(maxPot, Math.max(Number(pot.cf ?? params.cf + 2) + 2, params.cf + 2));
      pot.cb = Math.min(maxPot, Math.max(Number(pot.cb ?? params.cb + 2) + 2, params.cb + 2));
    }
    const pwDrop = rng() < 0.45 ? 1 : 0;
    if (pwDrop > 0 && Number(params.pw ?? 50) > 30) {
      params.pw = Number(params.pw ?? 50) - pwDrop;
      tradeoffNote = `コンパクト化に伴いパワー-${pwDrop}`;
      summary = `ミート直+${params.cf - beforeCf}・ミート変+${params.cb - beforeCb}（パワー-${pwDrop}）`;
    } else {
      summary = `ミート直+${params.cf - beforeCf}・ミート変+${params.cb - beforeCb}`;
    }
  } else {
    const dcGain = 4 + Math.floor(rng() * 3);
    const cbGain = 1 + Math.floor(rng() * 2);
    const beforeDc = Number(params.dc ?? 50);
    const beforeCb = Number(params.cb ?? 50);
    params.dc = raised('dc', dcGain);
    params.cb = raised('cb', cbGain);
    if (widens)
      pot.dc = Math.min(maxPot, Math.max(Number(pot.dc ?? params.dc + 3) + 3, params.dc + 3));
    summary = `選球眼+${params.dc - beforeDc}・ミート変+${params.cb - beforeCb}`;
  }

  const entry: SkillLabHistoryEntry = {
    year,
    kind: option.kind,
    label: option.label,
    summary,
  };
  const nextPlayer: Player = {
    ...player,
    p: params,
    pot,
    skillLabHistory: [...(player.skillLabHistory ?? []), entry],
  };
  const deltaOvr =
    calcOVR(nextPlayer, nextPlayer.isP ? undefined : nextPlayer.pos) -
    calcOVR(player, player.isP ? undefined : player.pos);

  return { player: nextPlayer, entry, deltaOvr, tradeoffNote };
}
