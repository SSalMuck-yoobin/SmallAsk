// Worked examples fixed in the plan before the engine existed. Tests and the evidence page both use them.
import { solve, financePence } from "./engine.js";
import { moneyExact, money } from "./format.js";
import { describeAsk } from "./text.js";

const P = 100;
export const DEFAULTS = { lagDays: 0, waitWeeks: 1, maxDepositPct: 30, ratePct: 4 };

export const SAMPLE = {
  valuePence: 24000 * P,
  cashPence: 18600 * P,
  floorPence: 1000 * P,
  upfrontPence: 6000 * P,
  weeks: 4,
  weeklyPence: 1500 * P,
  netPence: 600 * P,
  termDays: 30,
  planningDay: 60,
  ...DEFAULTS,
};

export const STUDIO = {
  ...SAMPLE,
  valuePence: 8000 * P,
  cashPence: 5000 * P,
  floorPence: 500 * P,
  upfrontPence: 1000 * P,
  weeks: 6,
  weeklyPence: 400 * P,
  netPence: 250 * P,
};

const TINY = {
  ...SAMPLE,
  valuePence: 20000 * P,
  cashPence: 1500 * P,
  upfrontPence: 0,
  weeks: 1,
  weeklyPence: 0,
  planningDay: 30,
};

export const CASES = [
  { name: "Sample contract, customer pays by day 60", input: SAMPLE, expect: ["£2,200", "£2,880 up front · £27.77", "three invoices on 21-day terms · £47.34"] },
  { name: "Sample contract, day 90", input: { ...SAMPLE, planningDay: 90 }, expect: ["£4,600", "£5,280 up front · £68.28", "three invoices on 7-day terms · £84.16 · £1,000 uncovered"] },
  { name: "Design studio, £8,000 over six weeks", input: STUDIO, expect: ["£2,650", "£1,920 up front, then the rest in three invoices · £30.79", "four invoices on 7-day terms · £33.75 · £650 uncovered"] },
  { name: "Balance lands exactly on the floor", input: { ...SAMPLE, planningDay: 30, cashPence: 18400 * P }, expect: ["£0", "none", "none"] },
  { name: "Deposit arrives at once", input: { ...SAMPLE, waitWeeks: 0 }, expect: ["£2,200", "£2,400 up front · £23.15", "three invoices on 21-day terms · £47.34"] },
  { name: "Deposit takes two weeks", input: { ...SAMPLE, waitWeeks: 2 }, expect: ["£2,200", "£3,600 up front · £34.72", "three invoices on 21-day terms · £47.34"] },
  { name: "Two options cost the same", input: { ...SAMPLE, termDays: 21, cashPence: 20200 * P }, expect: ["£600", "£1,200 up front · £11.57", "14-day terms instead of 21 · £18.41"] },
  { name: "No option closes the gap", input: TINY, expect: ["£3,100", "£3,600 up front · £14.60 · £100 uncovered", "7-day terms instead of 30 · £50.41 · £700 uncovered"] },
  { name: "Contract value with odd pence", input: { ...SAMPLE, valuePence: 2400055 }, expect: ["£2,200", "£2,880.06 up front · £27.77", "three invoices on 21-day terms · £47.34"] },
];

export function actual(input) {
  const r = solve(input);
  const show = (o) =>
    o
      ? `${describeAsk(input, o)} · ${moneyExact(financePence(o.costUnits, input.ratePct))}${o.shortfallPence ? ` · ${money(o.shortfallPence)} uncovered` : ""}`
      : "none";
  return [money(r.planned.gapPence), show(r.a), show(r.b)];
}
