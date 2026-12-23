import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { actual, CASES, SAMPLE } from "../src/cases.js";
import { planningDay, solve } from "../src/engine.js";
import { parseMoney } from "../src/format.js";
import { askLine, depositReason, describeAsk, email, outcomeLine, recordLine } from "../src/text.js";

const examples = JSON.parse(readFileSync(new URL("../src/examples.json", import.meta.url)));
const shaw = Object.fromEntries(examples.fields.map((f, i) => [f, examples.rows.clean[i]]));

for (const k of CASES) test(`worked example: ${k.name}`, () => assert.deepEqual(actual(k.input), k.expect));

test("one pound under the floor is a one pound gap", () => {
  const base = { ...SAMPLE, planningDay: 30 };
  assert.equal(solve({ ...base, cashPence: 1839900 }).planned.gapPence, 100);
  assert.equal(solve({ ...base, cashPence: 1840000 }).planned.gapPence, 0);
});

test("the recommended deposit is the smallest that works", () => {
  const r = solve(SAMPLE);
  assert.equal(r.a.depositPct, 12);
  assert.ok(solve({ ...SAMPLE, maxDepositPct: 11 }, ["splits", "term"]).a.shortfallPence > 0);
});

test("ruling out a change removes it from every option", () => {
  for (const [key, bad] of [
    ["deposit", (o) => o.depositPct > 0],
    ["splits", (o) => o.splits > 1],
    ["term", (o) => o.termDays !== SAMPLE.termDays],
  ]) {
    const r = solve(SAMPLE, [key]);
    assert.ok(![r.a, r.b, ...r.options].some(bad), key);
  }
});

test("planning day follows the 80% rule and never adds days to longer agreed terms", () => {
  assert.equal(planningDay(80, 0), 30);
  assert.equal(planningDay(79, 1), 60);
  assert.equal(planningDay(40, 39), 90);
  assert.equal(solve({ ...SAMPLE, termDays: 90, planningDay: 60 }).planned.payDay, 90);
});

test("sentences match the numbers on the sample contract", () => {
  const r = solve(SAMPLE);
  assert.equal(outcomeLine(SAMPLE, r), "Paid on day 30, you are fine. Paid on day 60, you are £2,200 short in week 13.");
  assert.equal(
    askLine(SAMPLE, r, r.a),
    "Ask for £2,880 up front: the £2,200 gap plus £600 of costs while you wait a week for it, rounded up to 12% of the contract. It costs your customer about £28 to finance.",
  );
  assert.match(email(SAMPLE, r, r.b, null), /could we change two terms: the £24,000 billed in three equal invoices .* 21-day terms/);
});

test("the email quotes the filing only when the filing supports the planning day", () => {
  const r = solve(SAMPLE);
  assert.match(email(SAMPLE, r, r.a, shaw), /report for 1 Mar 2026 to 31 Aug 2026 shows 65% of invoices paid within 30 days and 94% within 60, so I need to plan for day 60/);
  assert.doesNotMatch(email(SAMPLE, r, r.a, shaw), /cash|short/);
  const typed = { ...SAMPLE, planningDay: 90 };
  const late = solve(typed);
  assert.doesNotMatch(email(typed, late, late.a, shaw), /report|65%/);
});

test("the payment record never calls slow payments on time or hides unclear terms", () => {
  assert.match(recordLine(shaw), /longest agreed terms are 30 days, and it reports 35% of payments late/);
  assert.match(recordLine({ ...shaw, maxTerm: 90, late: 100 }), /slow is not always late; it reports 100% late/);
  assert.match(recordLine({ ...shaw, maxTerm: 0, longTerm: 60 }), /terms are unclear/);
  assert.match(recordLine({ ...shaw, p30: 60, p60: 41 }), /100% within 60/);
});

test("the deposit sum is only explained when it adds up", () => {
  const r = solve({ ...SAMPLE, weeks: 6, valuePence: 800000, cashPence: 500000, floorPence: 50000, upfrontPence: 100000, weeklyPence: 40000, netPence: 25000 });
  assert.ok(r.a.depositPct > 0 && r.a.splits > 1);
  assert.equal(depositReason(SAMPLE, r, r.a), null);
});

test("a contract that needs no change says so, and one nobody can fix says that", () => {
  const fine = { ...SAMPLE, planningDay: 30 };
  assert.equal(outcomeLine(fine, solve(fine)), "No change needed on this contract");
  const tiny = CASES.find((k) => k.name === "No option closes the gap").input;
  assert.match(askLine(tiny, solve(tiny), solve(tiny).a), /leaves £100 uncovered/);
  const none = solve(tiny, ["deposit", "splits", "term"]);
  assert.equal(describeAsk(tiny, none.a), "no change");
  assert.equal(none.a.shortfallPence, 310000);
});

test("money input accepts what people paste and rejects the rest", () => {
  assert.equal(parseMoney("£24,000.50"), 2400050);
  assert.equal(parseMoney("24000.5"), 2400050);
  for (const bad of ["", "-1", "abc", "1.234", "1e5"]) assert.equal(parseMoney(bad), null, bad);
});
