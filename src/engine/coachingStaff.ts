import { PLAYER_DEVELOPMENT_BALANCE } from '../data';
import { calcOVR } from './ratings';
import { clamp, hashSeed, seededRandom } from './random';
import type {
  ClubCoachingStaff,
  CoachAppointment,
  CoachRole,
  Player,
  PlayerParams,
  Team,
} from './types';

export const COACH_ROLE_LABELS: Record<CoachRole, string> = {
  batting: '一軍打撃コーチ',
  pitching: '一軍投手コーチ',
  farm: '二軍育成チーフコーチ',
};

const PARAM_LABELS: Partial<Record<keyof PlayerParams, string>> = {
  vel: '球速',
  ctrl: '制球',
  stam: 'スタミナ',
  nobi: 'ノビ',
  fld: '投手守備',
  cf: 'ミート直',
  cb: 'ミート変',
  pw: 'パワー',
  dc: '選球眼',
  sp: '走力',
  df: '守備力',
  arm: '肩力',
  ld: 'リード',
};

/** Builds a CoachAppointment profile for a retiring/retired club alumnus (#10). */
export function buildCoachAppointment(
  player: Player,
  role: CoachRole,
  appointedYear: number,
): CoachAppointment {
  const ovr = calcOVR(player, player.isP ? undefined : player.pos);
  const specialCount = (player.specials ?? []).length;
  const boostLevel: 1 | 2 | 3 =
    ovr >= 78 || specialCount >= 4 ? 3 : ovr >= 64 || specialCount >= 2 ? 2 : 1;

  if (role === 'pitching') {
    const vel = Number(player.p.vel ?? 144);
    const ctrl = Number(player.p.ctrl ?? 55);
    const nobi = Number(player.p.nobi ?? 55);
    if (ctrl >= 68 && ctrl >= nobi) {
      return {
        role,
        playerId: player.id,
        name: player.name,
        appointedYear,
        formerJerseyNumber: player.jerseyNumber,
        specialtyLabel: '精密制球・配球指導',
        focusParams: ['ctrl', 'fld'],
        boostLevel,
        description: '制球力とマウンド捌きの基礎を徹底し、投手陣の四球減と安定感を高めます。',
      };
    }
    if (vel >= 150 || nobi >= 68) {
      return {
        role,
        playerId: player.id,
        name: player.name,
        appointedYear,
        formerJerseyNumber: player.jerseyNumber,
        specialtyLabel: '本格派球威・出力指導',
        focusParams: ['nobi', 'vel', 'stam'],
        boostLevel,
        description: '直球のノビと出力強化に長け、奪三振能力の底上げを促します。',
      };
    }
    return {
      role,
      playerId: player.id,
      name: player.name,
      appointedYear,
      formerJerseyNumber: player.jerseyNumber,
      specialtyLabel: '総合コンディショニング指導',
      focusParams: ['stam', 'ctrl'],
      boostLevel,
      description: '年間を投げ抜くスタミナ管理と安定した投球術を伝授します。',
    };
  }

  if (role === 'batting') {
    const pw = Number(player.p.pw ?? 55);
    const cf = Number(player.p.cf ?? 55);
    const dc = Number(player.p.dc ?? 55);
    if (pw >= 70 && pw >= cf) {
      return {
        role,
        playerId: player.id,
        name: player.name,
        appointedYear,
        formerJerseyNumber: player.jerseyNumber,
        specialtyLabel: '長打・スラッガー育成指導',
        focusParams: ['pw', 'cf'],
        boostLevel,
        description: '強い打球角度と長打力を引き出す打撃理論で中軸候補を伸ばします。',
      };
    }
    if (dc >= 68) {
      return {
        role,
        playerId: player.id,
        name: player.name,
        appointedYear,
        formerJerseyNumber: player.jerseyNumber,
        specialtyLabel: '選球眼・出塁アプローチ指導',
        focusParams: ['dc', 'cb'],
        boostLevel,
        description: 'ボール見極めと変化球対応を磨き、打線全体の出塁率を高めます。',
      };
    }
    return {
      role,
      playerId: player.id,
      name: player.name,
      appointedYear,
      formerJerseyNumber: player.jerseyNumber,
      specialtyLabel: '巧打・コンタクト技術指導',
      focusParams: ['cf', 'cb'],
      boostLevel,
      description: '広角に打ち分けるバットコントロールを指導し、確実性を高めます。',
    };
  }

  // Farm coach ('farm')
  return {
    role: 'farm',
    playerId: player.id,
    name: player.name,
    appointedYear,
    formerJerseyNumber: player.jerseyNumber,
    specialtyLabel: player.isP ? '二軍若手投手育成' : '二軍若手野手・守備走塁育成',
    focusParams: player.isP ? ['ctrl', 'stam', 'nobi'] : ['cf', 'df', 'sp', 'pw'],
    boostLevel,
    description: '23歳以下の若手選手を中心に基礎体力・技術の底上げと潜在引き上げを行います。',
  };
}

export interface CoachingBonusSummary {
  role: CoachRole;
  coachName: string;
  specialtyLabel: string;
  beneficiaries: Array<{ playerId: string; playerName: string; detail: string }>;
}

/**
 * Applies the user's club coaching staff training bonus during offseason opening (#10).
 * Uses `seededRandom(hashSeed(...))` so zero draws are taken from the main game RNG stream!
 */
export function applyClubCoachingBonus(
  team: Team,
  coachingStaff: ClubCoachingStaff | undefined,
  year: number,
): { team: Team; summaries: CoachingBonusSummary[] } {
  if (!coachingStaff) return { team, summaries: [] };
  const roles: CoachRole[] = ['batting', 'pitching', 'farm'];
  const activeCoaches = roles
    .map((r) => coachingStaff[r])
    .filter((c): c is CoachAppointment => Boolean(c));
  if (!activeCoaches.length) return { team, summaries: [] };

  const maxRating = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
  const pitchers = [...team.pitchers];
  const fielders = [...team.fielders];
  const summaries: CoachingBonusSummary[] = [];

  for (const coach of activeCoaches) {
    const rng = seededRandom(
      hashSeed(`coach-bonus:v1:${year}:${team.key}:${coach.role}:${coach.playerId}`),
    );
    const targetCount = coach.boostLevel + 2; // 3 to 5 beneficiaries per coach
    const beneficiaries: CoachingBonusSummary['beneficiaries'] = [];

    if (coach.role === 'pitching') {
      const indices = pitchers.map((_, idx) => idx);
      for (let n = 0; n < targetCount && indices.length > 0; n += 1) {
        const pick = Math.floor(rng() * indices.length);
        const pIdx = indices.splice(pick, 1)[0]!;
        const p = pitchers[pIdx]!;
        const key = coach.focusParams[Math.floor(rng() * coach.focusParams.length)] ?? 'ctrl';
        const before = Number(p.p[key] ?? 50);
        const rawGain = key === 'vel' ? 1 : 1 + (rng() < coach.boostLevel * 0.28 ? 1 : 0);
        const after = clamp(before + rawGain, 1, maxRating);
        if (after > before) {
          const nextParams = { ...p.p, [key]: after };
          pitchers[pIdx] = { ...p, p: nextParams };
          beneficiaries.push({
            playerId: p.id,
            playerName: p.name,
            detail: `${PARAM_LABELS[key] ?? String(key)}+${after - before}`,
          });
        }
      }
    } else if (coach.role === 'batting') {
      const indices = fielders.map((_, idx) => idx);
      for (let n = 0; n < targetCount && indices.length > 0; n += 1) {
        const pick = Math.floor(rng() * indices.length);
        const fIdx = indices.splice(pick, 1)[0]!;
        const f = fielders[fIdx]!;
        const key = coach.focusParams[Math.floor(rng() * coach.focusParams.length)] ?? 'cf';
        const before = Number(f.p[key] ?? 50);
        const rawGain = 1 + (rng() < coach.boostLevel * 0.28 ? 1 : 0);
        const after = clamp(before + rawGain, 1, maxRating);
        if (after > before) {
          const nextParams = { ...f.p, [key]: after };
          fielders[fIdx] = { ...f, p: nextParams };
          beneficiaries.push({
            playerId: f.id,
            playerName: f.name,
            detail: `${PARAM_LABELS[key] ?? String(key)}+${after - before}`,
          });
        }
      }
    } else {
      // 'farm' coach boosts U23 players across pitchers & fielders
      const youngPool: Array<{ isP: boolean; idx: number }> = [
        ...pitchers.map((p, idx) => ({ p, isP: true, idx })).filter((x) => x.p.age <= 23),
        ...fielders.map((p, idx) => ({ p, isP: false, idx })).filter((x) => x.p.age <= 23),
      ].map(({ isP, idx }) => ({ isP, idx }));

      for (let n = 0; n < targetCount + 1 && youngPool.length > 0; n += 1) {
        const pick = Math.floor(rng() * youngPool.length);
        const target = youngPool.splice(pick, 1)[0]!;
        const player = target.isP ? pitchers[target.idx]! : fielders[target.idx]!;
        const validKeys: Array<keyof PlayerParams> = target.isP
          ? ['ctrl', 'stam', 'nobi']
          : ['cf', 'pw', 'df', 'sp'];
        const key = validKeys[Math.floor(rng() * validKeys.length)]!;
        const before = Number(player.p[key] ?? 50);
        const rawGain = 1 + (rng() < coach.boostLevel * 0.32 ? 1 : 0);
        const after = clamp(before + rawGain, 1, maxRating);
        if (after > before) {
          const updated: Player = { ...player, p: { ...player.p, [key]: after } };
          if (target.isP) pitchers[target.idx] = updated;
          else fielders[target.idx] = updated;
          beneficiaries.push({
            playerId: player.id,
            playerName: player.name,
            detail: `${PARAM_LABELS[key] ?? String(key)}+${after - before}`,
          });
        }
      }
    }

    if (beneficiaries.length > 0) {
      summaries.push({
        role: coach.role,
        coachName: coach.name,
        specialtyLabel: coach.specialtyLabel,
        beneficiaries,
      });
    }
  }

  return {
    team: { ...team, pitchers, fielders },
    summaries,
  };
}
