export const NPB_SCORING_TARGETS = Object.freeze({
  reference: '2025 NPB league environment',
  battingAverage: Object.freeze({ minimum: 0.232, target: 0.244, maximum: 0.257 }),
  era: Object.freeze({ minimum: 2.21, target: 3.01, maximum: 3.6 }),
  homeRuns: Object.freeze({ minimum: 1000, target: 1096, maximum: 1200 }),
  // The event mix behind the averages, per club over a 143-game season. NPB 2025 hit
  // 192.9 doubles (3.6% of plate appearances) and 21.9 triples (0.41%) per club and walked
  // in 7.1% of plate appearances (npb.jp/bis/2025/stats/tmb_c.html, tmb_p.html).
  doublesPerTeam: Object.freeze({ minimum: 165, target: 193, maximum: 225 }),
  triplesPerTeam: Object.freeze({ minimum: 15, target: 22, maximum: 32 }),
  walkRate: Object.freeze({ minimum: 0.064, target: 0.071, maximum: 0.078 }),
  // NPB 2025: 921 steals and 381 caught stealing, 0.759 attempts per club game (2024: 0.695)
  // at a 70.7% success rate; the leader stole 35 and 11 players stole 20 or more
  // (npb.jp/bis/2025/stats/tmb_c.html, tmb_p.html, lb_sb_c.html, lb_sb_p.html).
  stolenBaseAttemptsPerTeamGame: Object.freeze({ minimum: 0.5, target: 0.73, maximum: 0.95 }),
  stolenBaseSuccessRate: Object.freeze({ minimum: 0.62, target: 0.71, maximum: 0.8 }),
  // Team-average attempt pace alone can hide a thin individual leaderboard (few real
  // stolen-base threats even though the league average looks right).
  stolenBaseLeader: Object.freeze({ minimum: 15, target: 35, maximum: 60 }),
  stolenBase20PlusCount: Object.freeze({ minimum: 4, target: 11, maximum: 20 }),
  // NPB 2025 sacrifice bunts: 92.8 per club (Pacific, with the DH: 77). Every game here uses
  // the DH, so the target leans to the Pacific figure.
  sacrificeBuntsPerTeam: Object.freeze({ minimum: 50, target: 80, maximum: 115 }),
  // League averages alone cannot tell whether individual seasons are distributed
  // realistically: a league can hit .244 with nobody reaching .300. These gate the tails.
  battingAverage300PlusCount: Object.freeze({ minimum: 3, target: 9, maximum: 18 }),
  // The most hits by any one batter across both leagues. Recent NPB leaders sit in the
  // 160s-180s; 210+ happens a few times a generation (the record is 216).
  hitsLeader: Object.freeze({ minimum: 155, target: 185, maximum: 225 }),
  // The 40+ gate alone let the whole 25-35 HR band collapse to a single standout hitter
  // while everyone else stayed well under 30; this gates that middle tier directly.
  homeRuns30Plus: Object.freeze({ minimum: 2, target: 6, maximum: 14 }),
  homeRuns40Plus: Object.freeze({ minimum: 0.2, target: 1.4, maximum: 4 }),
  runsBattedIn100Plus: Object.freeze({ minimum: 0.8, target: 3, maximum: 7 }),
  // NPB 2025: 6 of 23 qualified pitchers finished under 2.00.
  era200MinusCount: Object.freeze({ minimum: 1, target: 5, maximum: 10 }),
  // NPB 2025: 831 errors, 69.3 per club (57-78 by club; npb.jp/bis/2025/stats/tmf_c.html,
  // tmf_p.html), with 9.1% of runs unearned.
  errorsPerTeam: Object.freeze({ minimum: 55, target: 69, maximum: 90 }),
  unearnedRunShare: Object.freeze({ minimum: 0.04, target: 0.09, maximum: 0.13 }),
});

const metricValue = (value) =>
  typeof value === 'number' ? value : typeof value?.mean === 'number' ? value.mean : Number.NaN;

export function evaluateNpbScoringTargets(metrics) {
  const comparison = {};
  let passed = true;
  for (const metric of Object.keys(NPB_SCORING_TARGETS).filter((key) => key !== 'reference')) {
    const value = metricValue(metrics[metric]);
    const range = NPB_SCORING_TARGETS[metric];
    const metricPassed = Number.isFinite(value) && value >= range.minimum && value <= range.maximum;
    comparison[metric] = { value, ...range, passed: metricPassed };
    if (!metricPassed) passed = false;
  }
  return { passed, comparison };
}
