import { actual, CASES, SAMPLE, STUDIO } from "./cases.js";
import { loadBacktest, loadCompanies } from "./data.js";
import { h, table } from "./dom.js";
import { financePence, solve } from "./engine.js";
import { count, date, money, moneyExact } from "./format.js";
import quoteCheck from "./quote-check.json";
import { describeAsk } from "./text.js";

const pct = (x) => `${Math.round(x)}%`;
const share = (n, total) => `${((n / total) * 100).toFixed(1)}%`;

/** Lowest balance with the original terms and with the ask, all paid on the planning day. */
function beforeAfter() {
  const rows = [
    ["£24,000 website job, customer on day 60", SAMPLE, "a"],
    ["Same job, nothing up front", SAMPLE, "b"],
    ["Same job, customer on day 90", { ...SAMPLE, planningDay: 90 }, "a"],
    ["£8,000 design job, customer on day 60", STUDIO, "a"],
  ];
  return rows.map(([name, input, key]) => {
    const r = solve(input);
    return [name, describeAsk(input, r[key]), money(r.planned.lowPence), money(r[key].lowPence), money(input.floorPence)];
  });
}

/** Asking for half up front on the sample contract, for scale. */
function halfUpFront() {
  const r = solve(SAMPLE);
  const half = SAMPLE.valuePence / 2;
  const daysEarlier = SAMPLE.weeks * 7 + r.planned.payDay;
  const deposit = Math.floor((SAMPLE.valuePence * r.a.depositPct) / 100);
  return `In one UK survey of tradespeople, taking half up front was the most common protection against late payment (39%). On the sample job that is ${money(half)}, costing the customer ${moneyExact(
    financePence(half * daysEarlier, SAMPLE.ratePct),
  )} to finance. SmallAsk’s ${money(deposit)} closes the same gap for ${moneyExact(financePence(r.a.costUnits, SAMPLE.ratePct))}.`;
}

const VERDICT = {
  useful: "A company’s last filing is a useful guide to its next one",
  weak: "A company’s last filing is a weak guide to its next one",
  none: "A company’s last filing did not predict its next one",
};
const METHODS = {
  last: "Its own last filing (what we use)",
  stated: "Its own stated longest terms",
  all30: "Day 30 for everyone",
  all60: "Day 60 for everyone",
  all90: "Day 90 for everyone",
};

export function evidencePage() {
  const page = h("div.evidence", null, h("h1", null, "How well does this hold up?"), h("p.note", { role: "status" }, "Loading the results"));
  Promise.all([loadBacktest(), loadCompanies()]).then(
    ([b, c]) => page.replaceChildren(...content(b, c)),
    () => page.replaceChildren(h("h1", null, "How well does this hold up?"), h("p", null, "The results did not load. Check your connection and reload the page.")),
  );
  return page;
}

function bar(label, r) {
  const parts = [
    ["enough", r.enough, "enough"],
    ["short", r.short, "too short"],
    ["unknown", r.unknown, "cannot tell"],
  ].filter(([, v]) => v >= 0.5);
  return h(
    "div.bar-row",
    null,
    h("p", null, label, h("small", null, ` ${count(r.pairs)} pairs`)),
    h("div.bar", { "aria-hidden": "true" }, parts.map(([cls, v]) => h(`span.${cls}`, { style: `flex-grow:${v}` }))),
    h("p.bar-text", null, parts.map(([, v, name]) => `${pct(v)} ${name}`).join(", ")),
  );
}

function content(b, c) {
  const s = c.stats;
  const n = s.recent;
  const plan = s.plan_share;
  const results = CASES.map((k) => ({ ...k, got: actual(k.input) }));
  const matched = results.filter((k) => k.got.join() === k.expect.join()).length;
  return [
    h("h1", null, "How well does this hold up?"),
    h(
      "section",
      null,
      h("h2.verdict", null, VERDICT[b.verdict]),
      h(
        "p.lead",
        null,
        `Of filings where at least 80% of invoices were paid within 30 days, ${pct(b.lift.after30)} were followed by another like it. After any other filing, only ${pct(
          b.lift.afterOther,
        )} were. The gap is ${Math.round(b.lift.diff)} points (95% interval ${b.lift.low.toFixed(1)} to ${b.lift.high.toFixed(1)}, ${count(b.lift.companies)} companies).`,
      ),
      h("p", null, "We took every pair of back-to-back usable filings from the same company and asked: if you had planned around the first, would the second have proved you right?"),
      h("h3", null, "Planning day from the last filing, checked against the next"),
      [30, 60, 90].map((d) => bar(`Day ${d}`, b.byDay[d])),
      h(
        "p.note",
        null,
        "Day 90 is mostly “cannot tell” because filings put everything after 60 days in one open band. For those customers, treat our day 90 as an assumption, not a measurement.",
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "Better than using one number for everyone?"),
      h("p", null, "A longer day is less often too short, but it makes you ask for money you do not need. So we show both errors and do not blend them into a score."),
      table(
        ["Planning day from", "Enough", "Too short", "Cannot tell", "Days longer than needed"],
        Object.entries(METHODS).map(([key, name]) => {
          const m = b.methods[key];
          return [name, pct(m.enough), pct(m.short), pct(m.unknown), m.extraDays.toFixed(1)];
        }),
        `Five ways to choose, on the same ${count(b.pairs)} pairs`,
      ),
      h(
        "p.note",
        null,
        `The result does not hang on the 80% line. At 70% and 90% the gap is ${Math.round(b.sensitivity[70].lift.diff)} and ${Math.round(
          b.sensitivity[90].lift.diff,
        )} points. For filings since 2024 it is ${Math.round(b.recent.lift.diff)}.`,
      ),
      h(
        "p.note",
        null,
        `We use the share of invoices, not their value. For the ${count(s.value_known)} recent filings with usable amounts, using value would make the planning day later for ${count(s.value_later)} companies and earlier for ${count(s.value_earlier)}.`,
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "Same contract, every customer"),
      h("p", null, `We ran the sample £24,000 contract against all ${count(n)} companies that filed for a period ending since ${date(s.recent_since)}.`),
      table(
        ["Planning day", "Companies", "Share", "Up-front ask"],
        [
          ["Day 30", count(plan[30]), share(plan[30], n), "None needed"],
          ["Day 60", count(plan[60]), share(plan[60], n), "£2,880"],
          ["Day 90", count(plan[90]), share(plan[90], n), "£5,280"],
        ],
        "How the customer changes the ask",
      ),
      h(
        "p",
        null,
        `Slow is not always late. Of the ${count(s.slow)} companies with a planning day of 60 or 90, only ${share(s.slow_max_term_30, s.slow)} say their longest agreed terms are 30 days or less. For the rest, some of the slow payments were agreed, so we never call them late beyond what the company reports.`,
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "Does the ask keep you above your floor?"),
      table(["Made-up contract", "Ask", "Lowest before", "Lowest after", "Floor"], beforeAfter(), "Lowest balance if the customer pays on its planning day"),
      h(
        "p",
        null,
        halfUpFront(),
        " ",
        h("a", { href: "https://www.credit-connect.co.uk/news/commercial-credit-management/two-thirds-of-tradespeople-chasing-late-payments/" }, "Survey report, January 2026"),
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "In their own words is rare"),
      h(
        "p",
        null,
        `Only ${count(s.quote_deposit)} of those ${count(n)} filings (${share(s.quote_deposit, n)}) mention deposits, stage payments or paying in advance, and ${count(s.quote_small)} (${share(
          s.quote_small,
          n,
        )}) mention small suppliers. When there is a sentence we quote it as written. We do not interpret it.`,
      ),
      h(
        "p",
        null,
        `We find these by keyword, so we read them: ${quoteCheck.deposit.onTopic} of all ${quoteCheck.deposit.read} advance-payment quotes, and ${quoteCheck.sample.onTopic} of ${quoteCheck.sample.read} drawn at random from both groups, were really about payment terms. The reading was done by an AI assistant.`,
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "Is the arithmetic right?"),
      h(
        "p",
        null,
        `These answers were fixed in our plan before the app was written. Your browser has just recalculated them: ${matched} of ${results.length} match. A second program, written separately in Python from the rules alone, also agrees with the app on 1,000 random contracts.`,
      ),
      table(
        ["Case", "Short by", "Simple ask", "Nothing up front", "Match"],
        results.map((k) => [k.name, ...k.got, k.got.join() === k.expect.join() ? "Yes" : `No, expected ${k.expect.join("; ")}`]),
        "Worked examples, calculated now",
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "What this cannot tell you"),
      h(
        "ul",
        null,
        [
          "Whether your customer will agree. We found no data on how often large customers accept these asks.",
          "When your invoice will be paid. Filings describe all of a company’s suppliers, not small ones or you.",
          "Whether the filing is right. Companies report on themselves.",
          "Anything about a company that has not filed. Only large businesses must.",
          "How it goes in real use. No supplier has tested SmallAsk on a real contract yet.",
        ].map((x) => h("li", null, x)),
      ),
      h("h3", null, "Filings left out"),
      table(
        ["Reason", "Filings"],
        [...Object.entries(b.excluded).map(([k, v]) => [k.charAt(0).toUpperCase() + k.slice(1), count(v)]), ["Used", count(c.used)]],
        `From ${count(b.source.rows)} filings downloaded on ${date(b.source.downloaded)}`,
      ),
      h("p.note", null, "Source file: ", h("a", { href: b.source.url }, "GOV.UK export"), `, SHA-256 ${b.source.sha256.slice(0, 16)}…`),
    ),
  ];
}
