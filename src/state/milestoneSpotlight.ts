import type { AchievementEvent } from '../engine';

/** Returns true for iconic NPB feats and Meikyukai-tier career/season records worthy of a plaque. */
export function isHeadlineAchievement(event: AchievementEvent): boolean {
  if (event.kind === 'feat' || event.kind === 'seasonRecord' || event.kind === 'careerRecord') {
    return true;
  }
  const { metricLabel, value } = event;
  if (metricLabel.includes('安打')) return value >= 2000;
  if (metricLabel.includes('本塁打')) return value >= 300;
  if (metricLabel.includes('打点')) return value >= 1000;
  if (metricLabel.includes('盗塁')) return value >= 300;
  if (metricLabel.includes('勝利')) return value >= 150;
  if (metricLabel.includes('セーブ')) return value >= 200;
  if (metricLabel.includes('奪三振')) return value >= 2000;
  if (metricLabel.includes('ホールド')) return value >= 200;
  return false;
}
