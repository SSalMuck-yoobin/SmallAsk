// Cash gap and payment-ask search. Pure functions, integer pence, whole days.
// Rules 1-11 were written down before the code. Day 0 is the day work starts.

export const TERM_CHOICES = [7, 14, 21, 30, 45, 60];
export const MAX_SPLITS = 4;
export const NEAR_TIE_PCT = 2;

const weekOf = (day) => Math.ceil(day / 7);

export const slipDays = (c) => Math.max(0, c.planningDay - c.termDays);
export const originalAsk = (c) => ({ depositPct: 0, splits: 1, termDays: c.termDays });

/** Payments under an ask, in day order. The deposit lands on day 0 and never slips. */
export function payments(c, ask, slip) {
  const deposit = Math.floor((c.valuePence * ask.depositPct) / 100);
  const rest = c.valuePence - deposit;
  const part = Math.floor(rest / ask.splits);
  const list = deposit > 0 ? [{ day: 0, pence: deposit, deposit: true }] : [];
  for (let i = 1; i <= ask.splits; i++) {
    const invoiced = Math.ceil((c.weeks * 7 * i) / ask.splits) + c.lagDays;
    const pence = i === ask.splits ? rest - part * (ask.splits - 1) : part;
    list.push({ day: invoiced + ask.termDays + slip, invoiced, pence, deposit: false });
  }
  return list;
}

/** Lowest balance of each week: that week's costs are out, that week's income is not in yet. */
export function weeklyLows(c, ask, slip, horizon) {
  const income = new Array(horizon + 1).fill(0);
  for (const p of payments(c, ask, slip)) if (weekOf(p.day) <= horizon) income[weekOf(p.day)] += p.pence;
  // With a deposit, work starts once it clears, so the running costs of the wait come first.
  let balance = c.cashPence - (ask.depositPct > 0 ? c.netPence * c.waitWeeks : 0);
  const lows = [balance];
  for (let w = 1; w <= horizon; w++) {
    balance += income[w - 1] - c.netPence;
    if (w === 1) balance -= c.upfrontPence;
    if (w <= c.weeks) balance -= c.weeklyPence;
    lows.push(balance);
  }
  return lows;
}

export function lastPaymentDay(c, slip) {
  return c.weeks * 7 + c.lagDays + c.termDays + slip;
}

const lowest = (lows) => lows.reduce((min, x, week) => (x < min.pence ? { pence: x, week } : min), { pence: Infinity, week: 0 });

/** What the customer pays earlier than it otherwise would, in pence x days. */
export function costUnits(c, ask, slip) {
  const original = lastPaymentDay(c, slip);
  return payments(c, ask, slip).reduce((sum, p) => sum + p.pence * (original - p.day), 0);
}

export const financePence = (units, annualRatePct) => (units * annualRatePct) / 100 / 365;

export const changes = (c, ask) => (ask.depositPct > 0) + (ask.splits > 1) + (ask.termDays < c.termDays);

/** Money due before delivery is complete, if every new term is met on time. */
export function beforeDelivery(c, ask) {
  return payments(c, ask, 0).reduce((sum, p) => (p.day < c.weeks * 7 ? sum + p.pence : sum), 0);
}

function evaluate(c, ask, slip, horizon) {
  const low = lowest(weeklyLows(c, ask, slip, horizon));
  return {
    ...ask,
    costUnits: costUnits(c, ask, slip),
    shortfallPence: Math.max(0, c.floorPence - low.pence),
    lowPence: low.pence,
    lowWeek: low.week,
    changes: changes(c, ask),
  };
}

const tieBreak = (x, y) =>
  x.changes - y.changes ||
  x.costUnits - y.costUnits ||
  x.depositPct - y.depositPct ||
  x.splits - y.splits ||
  y.termDays - x.termDays;

/** Rule 9: anything within 2% of the cheapest counts as equal, then the simplest wins. */
function choose(list) {
  if (!list.length) return null;
  const min = Math.min(...list.map((o) => o.costUnits));
  return list.filter((o) => 100 * o.costUnits <= (100 + NEAR_TIE_PCT) * min).sort(tieBreak)[0];
}

/** Rules 8-10: the best option that closes the gap, or the one that leaves the least uncovered. */
function best(list) {
  const least = Math.min(...list.map((o) => o.shortfallPence));
  return choose(list.filter((o) => o.shortfallPence === least));
}

function cheapestByShape(c, feasible) {
  const shapes = new Map();
  for (const o of feasible) {
    const key = `${o.depositPct > 0}|${o.splits}|${o.termDays < c.termDays}`;
    const held = shapes.get(key);
    if (!held || o.costUnits < held.costUnits || (o.costUnits === held.costUnits && tieBreak(o, held) < 0)) shapes.set(key, o);
  }
  return [...shapes.values()].sort((x, y) => x.costUnits - y.costUnits || tieBreak(x, y));
}

function originalOutcome(c, slip) {
  const horizon = weekOf(lastPaymentDay(c, slip));
  const lows = weeklyLows(c, originalAsk(c), slip, horizon);
  const low = lowest(lows);
  return {
    lows,
    horizon,
    payDay: c.termDays + slip,
    lowPence: low.pence,
    lowWeek: low.week,
    gapPence: Math.max(0, c.floorPence - low.pence),
  };
}

/** excluded: subset of ["deposit", "splits", "term"] the user will not ask for. */
export function solve(c, excluded = []) {
  const slip = slipDays(c);
  const planned = originalOutcome(c, slip);
  const onTime = originalOutcome(c, 0);
  const result = { slip, planned, onTime, a: null, b: null, options: [], levers: null };
  if (planned.gapPence === 0) return result;

  const terms = [c.termDays, ...(excluded.includes("term") ? [] : TERM_CHOICES.filter((t) => t < c.termDays))];
  const maxPct = excluded.includes("deposit") ? 0 : c.maxDepositPct;
  const maxSplits = excluded.includes("splits") ? 1 : MAX_SPLITS;
  const all = [];
  for (let depositPct = 0; depositPct <= maxPct; depositPct++)
    for (let splits = 1; splits <= maxSplits; splits++)
      for (const termDays of terms) all.push(evaluate(c, { depositPct, splits, termDays }, slip, planned.horizon));

  const describe = (o) => ({
    ...o,
    beforeDeliveryPence: beforeDelivery(c, o),
    otherCostUnits: costUnits(c, o, 0),
    lows: weeklyLows(c, o, slip, planned.horizon),
    payments: payments(c, o, slip),
  });
  const noDeposit = all.filter((o) => o.depositPct === 0);
  result.a = describe(best(all));
  result.b = describe(best(noDeposit));
  result.options = cheapestByShape(c, all.filter((o) => o.shortfallPence === 0)).map(describe);
  const lever = (list) => (list.length ? best(list) : null);
  result.levers = {
    deposit: lever(all.filter((o) => o.changes === 1 && o.depositPct > 0)),
    splits: lever(all.filter((o) => o.changes === 1 && o.splits > 1)),
    term: lever(all.filter((o) => o.changes === 1 && o.termDays < c.termDays)),
  };
  return result;
}

/** Planning day from the filed shares: the first band edge by which at least 80% of invoices were paid. */
export function planningDay(p30, p60, threshold = 80) {
  if (p30 >= threshold) return 30;
  return p30 + p60 >= threshold ? 60 : 90;
}
