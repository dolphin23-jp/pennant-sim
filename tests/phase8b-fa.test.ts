// 8b FA: the chance shown for an offer is the number the player decides by (and reads to 1%
// near either end, where 「ごくわずか」 hid a chance that could still come up), a stepper
// that stops says why, and a club short of budget can borrow from next winter's budget
// (前借り), repaid with interest from the budget set then.
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { FINANCE_BALANCE } from '../src/data';
import {
  baseBudget,
  budgetAdvanceBlocker,
  budgetAdvanceOf,
  budgetAdvanceRepayment,
  calcStandings,
  canAffordSalary,
  configureRandom,
  effectiveBudget,
  financeOf,
  genForeignMarket,
  initTeams,
  maximumBudgetAdvance,
  negotiationOutlook,
  negotiationRoll,
  offerAt,
  offerShares,
  payrollAllowance,
  resetRandom,
  resolveNegotiation,
  teamPayroll,
  updateTeamFinances,
  withBudgetAdvance,
  withTeamContractDefaults,
  type NegotiationContext,
  type Team,
  type Teams,
} from '../src/engine';
import { chanceText, offerStepLimits } from '../src/state/offseasonView';
import { BudgetSummary } from '../src/components/screens/offseason/BudgetSummary';

(globalThis as { React?: typeof React }).React = React;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

const { teams, market } = withSeed(8401, () => {
  const teams = withTeamContractDefaults(initTeams());
  return { teams, market: genForeignMarket(2026, teams) };
});

test('the chance reads to 1% near either end, and never 0% or 100%', () => {
  assert.equal(chanceText(0.001), '1%未満');
  assert.equal(chanceText(0.02), '約2%');
  assert.equal(chanceText(0.08), '約8%');
  assert.equal(chanceText(0.42), '約40%');
  assert.equal(chanceText(0.93), '約93%');
  assert.equal(chanceText(0.999), '99%超');
  for (let chance = 0; chance <= 1; chance += 0.001) {
    assert.doesNotMatch(chanceText(chance), /^約0%$|^約100%$|ごくわずか|ほぼ確実/);
  }
});

test('the player decides by the very chance shown: he signs when his leaning falls below it', () => {
  const context: NegotiationContext = { kind: 'foreign', year: 2026 };
  let signed = 0;
  let checked = 0;
  for (const player of market) {
    for (const share of offerShares()) {
      const offer = offerAt(player, share, 1);
      const shown = negotiationOutlook(teams, 'giants', player, offer, context).chance;
      const answer = resolveNegotiation(teams, 'giants', player, offer, context);
      assert.equal(
        answer.outcome === 'signed',
        negotiationRoll(player, context) < shown,
        `${player.name} at ${share}`,
      );
      // The same terms always get the same answer.
      assert.deepEqual(resolveNegotiation(teams, 'giants', player, offer, context), answer);
      checked += 1;
      if (answer.outcome === 'signed') signed += 1;
    }
  }
  assert.ok(checked > 50 && signed > 0 && signed < checked);
});

test('a stepper that stops says why', () => {
  const all = offerShares();
  const yearRange = { minimum: 1, maximum: 3 };
  const base = { years: 2, yearRange, askYears: 1, foreign: false };
  // The budget stops the salary short of the highest offer.
  const short = offerStepLimits({ ...base, share: all[2]!, affordable: all.slice(0, 3) });
  assert.match(short.salary.up ?? '', /予算の上限.*前借り/);
  assert.equal(short.salary.down, null);
  // The highest offer and the lowest.
  const top = offerStepLimits({ ...base, share: all[all.length - 1]!, affordable: all });
  assert.match(top.salary.up ?? '', new RegExp(`${Math.round(all[all.length - 1]! * 100)}%まで`));
  const bottom = offerStepLimits({ ...base, share: all[0]!, affordable: all });
  assert.match(bottom.salary.down ?? '', new RegExp(`${Math.round(all[0]! * 100)}%から`));
  // Years at their ends.
  const longest = offerStepLimits({ ...base, years: 3, share: all[0]!, affordable: all });
  assert.match(longest.years.up ?? '', /要求（1年）の2年増しまで/);
  assert.match(
    offerStepLimits({ ...base, years: 3, foreign: true, share: all[0]!, affordable: all }).years
      .up ?? '',
    /外国人選手の契約は最長3年/,
  );
  assert.match(
    offerStepLimits({ ...base, years: 1, share: all[0]!, affordable: all }).years.down ?? '',
    /1年が最短/,
  );
  assert.equal(longest.years.down, null);
});

/** A club whose payroll runs right up to its budget (no reserve). */
function stretched(): Team {
  const team = teams.carp;
  const budget = baseBudget('carp');
  const filler = {
    ...team.fielders[0]!,
    id: 'filler',
    salary: budget - teamPayroll(team),
    contractYears: 3,
  };
  return {
    ...team,
    fielders: [...team.fielders, filler],
    finance: { ...financeOf(team), budget, reserve: 0 },
  };
}

test('a club may borrow from next winter’s budget, up to its limit, and pay it back', () => {
  const team = stretched();
  const step = FINANCE_BALANCE.budgetAdvanceStep;
  const maximum = maximumBudgetAdvance(team);
  assert.equal(maximum % step, 0);
  assert.ok(maximum > 0 && maximum <= financeOf(team).budget * 0.1);
  // A signing out of reach comes within it.
  const star = maximum;
  assert.equal(canAffordSalary(team, star), false);
  const borrowed = withBudgetAdvance(team, maximum);
  assert.equal(budgetAdvanceOf(borrowed), maximum);
  assert.equal(effectiveBudget(borrowed), effectiveBudget(team) + maximum);
  assert.equal(canAffordSalary(borrowed, star), true);
  // Not past the limit.
  assert.match(budgetAdvanceBlocker(team, maximum + step) ?? '', /予算の10%まで/);
  assert.equal(withBudgetAdvance(team, maximum + step), team);
  // Paid back while the payroll fits without it; not once the money is spent.
  assert.equal(budgetAdvanceOf(withBudgetAdvance(borrowed, 0)), 0);
  const spent: Team = {
    ...borrowed,
    fielders: [
      ...borrowed.fielders,
      { ...borrowed.fielders[0]!, id: 'star', salary: star, contractYears: 3 },
    ],
  };
  assert.match(budgetAdvanceBlocker(spent, 0) ?? '', /年俸総額/);
  assert.equal(withBudgetAdvance(spent, 0), spent);
});

test('next winter’s budget repays the advance with interest, and the advance is not levied', () => {
  const team = stretched();
  const amount = maximumBudgetAdvance(team);
  const borrowed = withBudgetAdvance(team, amount);
  // The borrowed money spent: the payroll runs past the budget, within the advance.
  const spent: Team = {
    ...borrowed,
    fielders: [
      ...borrowed.fielders,
      { ...borrowed.fielders[0]!, id: 'signing', salary: amount, contractYears: 3 },
    ],
  };
  assert.ok(teamPayroll(spent) > financeOf(spent).budget);
  assert.ok(teamPayroll(spent) <= payrollAllowance(spent));
  const outcome = { standings: calcStandings([]) };
  const plain: Teams = { ...teams, carp: team };
  const repaid: Teams = { ...teams, carp: spent };
  const before = financeOf(updateTeamFinances(plain, outcome).carp);
  const after = financeOf(updateTeamFinances(repaid, outcome).carp);
  assert.equal(after.overspendLevy, undefined, 'the advance is budget, not overspending');
  assert.equal(after.advanceRepaid, budgetAdvanceRepayment(amount));
  assert.equal(
    budgetAdvanceRepayment(amount),
    Math.round((amount * (1 + FINANCE_BALANCE.budgetAdvanceInterest)) / 1000) * 1000,
  );
  assert.equal(after.budgetAdvance, undefined, 'the advance is settled');
  assert.equal(after.budget, before.budget - budgetAdvanceRepayment(amount));
});

test('the budget line offers the advance, with what it costs', () => {
  const render = (amount: number, raiseBlocker: string | null) =>
    renderToStaticMarkup(
      createElement(BudgetSummary, {
        finances: { payroll: 300000, budget: 290000 + amount, advance: amount },
        advance: {
          amount,
          maximum: 30000,
          step: 5000,
          repayment: budgetAdvanceRepayment(amount),
          interestRate: FINANCE_BALANCE.budgetAdvanceInterest,
          raiseBlocker,
          lowerBlocker: null,
          onChange: () => {},
        },
      }),
    );
  const none = render(0, null);
  assert.match(none, /前借り/);
  assert.match(none, /利息10%/);
  const some = render(10000, null);
  assert.match(some, /前借り 1億円|前借り 1億/);
  assert.match(some, /来オフに決まる予算から/);
  const capped = render(30000, '前借りは予算の10%までです。');
  assert.match(capped, /前借りは予算の10%までです。/);
});
