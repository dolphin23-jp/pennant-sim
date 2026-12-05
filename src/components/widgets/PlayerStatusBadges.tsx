import { FIELDER_FATIGUE_BALANCE, FORM_BALANCE } from '../../data';
import {
  canRegisterOn,
  FORM_LEVEL_LABEL,
  formLevel,
  formOf,
  projectedFatigue,
  registrationOpensOn,
  type PitcherAvailability,
  type Player,
} from '../../engine';
import {
  IconBatteryFull,
  IconBatteryLow,
  IconHourglass,
  IconMedicalCross,
  IconSeedling,
  IconSparkle,
  IconTarget,
  IconTrendDown,
  IconTrendUp,
} from '../icons';
import { AVAILABILITY_LABEL, availabilityDetail, availabilityFor } from './playerLines';

type StatusTone =
  | 'good'
  | 'slump'
  | 'rested'
  | 'tired'
  | 'injury'
  | 'rehab'
  | 'held'
  | 'growth'
  | 'convert'
  | 'rookie'
  | 'veteran';

const TONE_ICONS: Record<StatusTone, typeof IconTrendUp> = {
  good: IconTrendUp,
  slump: IconTrendDown,
  rested: IconBatteryFull,
  tired: IconBatteryLow,
  injury: IconMedicalCross,
  rehab: IconMedicalCross,
  held: IconHourglass,
  growth: IconSparkle,
  convert: IconTarget,
  rookie: IconSeedling,
  veteran: IconHourglass,
};

/** 5/13 for 2026-05-13. */
const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** Mandatory retirement age for CPU teams (see engine/offseason.ts exitReason) — the
 * player's own team isn't forced out at this age, so this badge is the only warning. */
const RETIREMENT_WARNING_AGE = 42;
/** Projected fatigue at or under which a 一軍 pitcher reads as 休養十分. */
const RESTED_FATIGUE = 10;
interface PlayerStatus {
  tone: StatusTone;
  label: string;
  detail: string;
}

/** 絶好調 / 好調 / 不調 / 絶不調 (nothing at 普通): the form the player carries into the next game. */
const formStatus = (player: Player): PlayerStatus | null => {
  const form = formOf(player);
  const level = formLevel(form);
  if (level === 'even') return null;
  const sign = form > 0 ? '+' : '−';
  const effect = Math.abs(form * FORM_BALANCE.effectPerPoint * 100).toFixed(1);
  const trend = form > 0 ? '上回る' : '下回る';
  return {
    tone: form > 0 ? 'good' : 'slump',
    label: FORM_LEVEL_LABEL[level],
    detail: `調子 ${sign}${Math.abs(form).toFixed(1)}。今季の自分の水準を${trend}結果が続いています。打席の結果に${sign}${effect}%`,
  };
};

/**
 * 疲労 / 疲労大 for a 一軍 position player going into the next game: everyday players
 * (catchers above all) wear down, and a day off brings them back.
 */
const fielderRestStatus = (
  player: Player,
  restDate: string | null | undefined,
): PlayerStatus | null => {
  if (player.isP || player.activeRoster === false || !restDate) return null;
  const fatigue = projectedFatigue(player, restDate);
  if (fatigue >= FIELDER_FATIGUE_BALANCE.heavy)
    return {
      tone: 'tired',
      label: '疲労大',
      detail: `次戦時点の疲労 ${fatigue}。打撃がやや落ち、故障しやすくなっています。公式戦では、同じ守備位置を守れる控えがいれば休養日になりやすくなります`,
    };
  if (fatigue >= FIELDER_FATIGUE_BALANCE.tired)
    return {
      tone: 'tired',
      label: '疲労',
      detail: `次戦時点の疲労 ${fatigue}。休ませると回復します`,
    };
  return null;
};

/**
 * How rested a 一軍 pitcher will be for the next game (休養十分 / 疲労), from the fatigue
 * carried into it. Only in-season screens pass the date: in the offseason, the market or
 * the draft, fatigue says nothing, and a 二軍 pitcher has no game to rest for.
 */
const restStatus = (player: Player, restDate: string | null | undefined): PlayerStatus | null => {
  if (!player.isP || player.activeRoster === false) return null;
  const availability = availabilityFor(player, restDate ?? null);
  if (!availability) return null;
  if (availability.status !== 'ready')
    return { tone: 'tired', label: '疲労', detail: availabilityDetail(availability) };
  if (availability.fatigue <= RESTED_FATIGUE)
    return { tone: 'rested', label: '休養十分', detail: availabilityDetail(availability) };
  return null;
};

export function getPlayerStatuses(player: Player, restDate?: string | null): PlayerStatus[] {
  const statuses: PlayerStatus[] = [];
  if (player.rookieSeason) {
    statuses.push({
      tone: 'rookie',
      label: 'ルーキー',
      detail: `${player.age}歳。NPBデビューシーズン`,
    });
  }
  if (player.age >= RETIREMENT_WARNING_AGE) {
    statuses.push({
      tone: 'veteran',
      label: '要引退検討',
      detail: `${player.age}歳。強制ではありませんが引退の検討をおすすめします`,
    });
  }
  if ((player.injuryDays ?? 0) > 0) {
    statuses.push({
      tone: 'injury',
      label: '故障',
      detail: `復帰まで${player.injuryDays}試合`,
    });
  } else {
    if (player.activeRoster === false && (player.rehabGames ?? 0) > 0)
      statuses.push({
        tone: 'rehab',
        label: 'リハビリ中',
        detail: `故障明けの調整で、二軍戦にあと${player.rehabGames}試合出場する予定です。一軍へ呼ぶこともできます`,
      });
    // Taken off the 一軍 less than ten days before the next game: not yet registrable.
    if (player.activeRoster === false && restDate && !canRegisterOn(player, restDate)) {
      const opens = registrationOpensOn(player)!;
      statuses.push({
        tone: 'held',
        label: `${shortDate(opens)}から登録可`,
        detail: `${shortDate(player.demotedOn!)}に一軍登録を抹消。10日間は再登録できません`,
      });
    }
    const form = formStatus(player);
    if (form) statuses.push(form);
    const rest = player.isP ? restStatus(player, restDate) : fielderRestStatus(player, restDate);
    if (rest) statuses.push(rest);
  }

  const growthLog = player.growthLog ?? [];
  const latestGrowth = growthLog[growthLog.length - 1];
  const growing =
    Boolean(player.seasonAwakenDone) ||
    Boolean(latestGrowth?.isBreakthrough) ||
    (latestGrowth?.delta ?? 0) >= 3;
  if (growing) {
    statuses.push({ tone: 'growth', label: '成長中', detail: '最近大きな能力上昇あり' });
  }

  if (player.conversionTarget) {
    const apt = player.positions?.find((entry) => entry.pos === player.conversionTarget?.pos)?.apt;
    statuses.push({
      tone: 'convert',
      label: 'コンバート中',
      detail: `${player.conversionTarget.pos}への守備適性訓練中${apt === undefined ? '' : `（適性${apt}%）`}`,
    });
  }
  return statuses;
}

export function PlayerStatusBadges({
  player,
  compact = false,
  iconsOnly = false,
  restDate,
}: {
  player: Player;
  compact?: boolean;
  /** Icons with the label in the tooltip, for one-line rows in dense stats tables. */
  iconsOnly?: boolean;
  /** In-season screens: the next game's date, to show 休養十分 / 疲労 for 一軍 players. */
  restDate?: string | null;
}) {
  const statuses = getPlayerStatuses(player, restDate);
  if (!statuses.length) return null;
  const variant = iconsOnly ? ' status-badges--icons' : compact ? ' status-badges--compact' : '';
  return (
    <span
      className={`status-badges${variant}`}
      role="img"
      aria-label={statuses.map((status) => `${status.label}: ${status.detail}`).join('、')}
    >
      {statuses.map((status) => {
        const Icon = TONE_ICONS[status.tone];
        return (
          <span
            className={`status-badge status-badge--${status.tone}`}
            key={status.tone}
            title={`${status.label}（${status.detail}）`}
          >
            <Icon size={iconsOnly ? 13 : 11} />
            {!iconsOnly && status.label}
          </span>
        );
      })}
    </span>
  );
}

/**
 * 登板可 / 疲労 / 休養 for the next game, in the rotation and bullpen editors: the same
 * recovery and thresholds the game uses to choose its pitchers. Injured pitchers carry the
 * 故障 badge instead.
 */
export function AvailabilityBadge({ availability }: { availability: PitcherAvailability | null }) {
  if (!availability || availability.reason === 'injury') return null;
  const label = AVAILABILITY_LABEL[availability.status];
  const detail = availabilityDetail(availability);
  const Icon = availability.status === 'ready' ? IconBatteryFull : IconBatteryLow;
  return (
    <span
      className={`availability-badge availability-badge--${availability.status}`}
      title={`${label}（${detail}）`}
      role="img"
      aria-label={`次戦 ${label}: ${detail}`}
    >
      <Icon size={11} />
      {label}
    </span>
  );
}
