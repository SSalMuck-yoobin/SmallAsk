// Every sentence that depends on a result. No DOM here, so the wording can be tested.
import { financePence, planningDay } from "./engine.js";
import { about, date, money, shortName, word } from "./format.js";

const joinList = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export function describeAsk(c, o) {
  const deposit = o.depositPct > 0 ? `${money(Math.floor((c.valuePence * o.depositPct) / 100))} up front` : "";
  const split = o.splits > 1;
  const faster = o.termDays < c.termDays;
  if (deposit) {
    if (split) return `${deposit}, then the rest in ${word(o.splits)} invoices${faster ? ` on ${o.termDays}-day terms` : ""}`;
    return faster ? `${deposit}, then ${o.termDays}-day terms on the rest` : deposit;
  }
  if (split) return `${word(o.splits)} invoices ${faster ? `on ${o.termDays}-day terms` : "instead of one"}`;
  return faster ? `${o.termDays}-day terms instead of ${c.termDays}` : "no change";
}

export const sameAsk = (x, y) => x.depositPct === y.depositPct && x.splits === y.splits && x.termDays === y.termDays;

/** First result line: what happens on the agreed day and on the planning day. */
export function outcomeLine(c, r) {
  const { planned, onTime, slip } = r;
  if (planned.gapPence === 0) return "No change needed on this contract";
  const short = `${money(planned.gapPence)} short in week ${planned.lowWeek}`;
  if (slip === 0) return `Even paid on time, on day ${c.termDays}, you are ${short}.`;
  if (onTime.gapPence === 0) return `Paid on day ${c.termDays}, you are fine. Paid on day ${planned.payDay}, you are ${short}.`;
  return `Paid on day ${c.termDays}, you are ${money(onTime.gapPence)} short. Paid on day ${planned.payDay}, you are ${short}.`;
}

/** Why a deposit-only ask is bigger than the gap. Null when the sum does not explain the amount. */
export function depositReason(c, r, o) {
  if (o.shortfallPence > 0 || o.depositPct === 0 || o.changes !== 1) return null;
  const wait = c.netPence * c.waitWeeks;
  const need = r.planned.gapPence + wait;
  const deposit = Math.floor((c.valuePence * o.depositPct) / 100);
  if (deposit < need || deposit - need > Math.ceil(c.valuePence / 100)) return null;
  const parts = [`the ${money(r.planned.gapPence)} gap`];
  if (wait > 0) parts.push(`${money(wait)} of costs while you wait ${c.waitWeeks === 1 ? "a week" : `${c.waitWeeks} weeks`} for it`);
  return `${parts.join(" plus ")}${deposit > need ? `, rounded up to ${o.depositPct}% of the contract` : ""}`;
}

/** Second result line: what to ask for. `beyond` is an ask outside the user's limits that would work, if any. */
export function askLine(c, r, o, beyond) {
  if (r.planned.gapPence === 0) {
    return `Your lowest balance is ${money(r.planned.lowPence)} in week ${r.planned.lowWeek}, ${
      r.planned.lowPence === c.floorPence ? "exactly at" : "above"
    } your ${money(c.floorPence)} floor.`;
  }
  if (r.a.shortfallPence > 0 && beyond) {
    return `Nothing within your limits closes this gap: the closest leaves ${money(r.a.shortfallPence)} uncovered. Without those limits, ${describeAsk(c, beyond)} would work.`;
  }
  if (r.a.shortfallPence > 0) {
    return `No change in payment terms closes this gap. The closest option leaves ${money(
      r.a.shortfallPence,
    )} uncovered. Consider the price, the start date or outside funding.`;
  }
  const cost = `It costs your customer ${about(financePence(o.costUnits, c.ratePct))} to finance.`;
  const reason = depositReason(c, r, o);
  if (reason) return `Ask for ${describeAsk(c, o)}: ${reason}. ${cost}`;
  if (o.depositPct === 0) return `Ask for ${describeAsk(c, o)}. Nothing is paid up front. ${cost}`;
  return `Ask for ${describeAsk(c, o)}. ${cost}`;
}

const REPORTED = "of its invoices were paid within 30 days";

/** Rounded shares can add up to 101. */
const within60 = (f) => Math.min(100, f.p30 + f.p60);

/** A few filings give standard terms longer than their "longest agreed terms". The longer figure is the safe reading. */
export const longestTerm = (f) => Math.max(f.maxTerm, f.longTerm ?? 0, f.shortTerm ?? 0);

/** How to read the filed shares, given the longest terms the company says it agrees. */
export function recordLine(f) {
  const shares = `${f.p30}% ${REPORTED}, ${within60(f)}% within 60.`;
  if (f.maxTerm === null || f.late === null) return `${shares} The filing does not state its longest agreed terms.`;
  const longest = longestTerm(f);
  if (longest > f.maxTerm) {
    return `${shares} It gives its longest agreed terms as ${f.maxTerm} days but its standard terms as ${longest}, so the terms are unclear; it reports ${f.late}% late.`;
  }
  if (longest <= 30) return `${shares} Its longest agreed terms are ${longest} days, and it reports ${f.late}% of payments late.`;
  return `${shares} Its agreed terms run up to ${longest} days, so slow is not always late; it reports ${f.late}% late.`;
}

export function planningReason(f, day) {
  if (day === 90) return "Fewer than 80% of its invoices were paid within 60 days, and filings give no upper limit after that, so we assume day 90.";
  return `Planning day ${day}: the day by which at least 80% of this customer’s invoices had been paid.`;
}

function askTerms(c, o) {
  const deposit = Math.floor((c.valuePence * o.depositPct) / 100);
  const rest = c.valuePence - deposit;
  const faster = o.termDays < c.termDays;
  const terms = faster ? `${o.termDays}-day terms` : `the ${c.termDays}-day terms you proposed`;
  const invoices = `${word(o.splits)} equal invoices as the work progresses`;
  if (deposit > 0) {
    const when = c.waitWeeks > 0 ? `within ${c.waitWeeks * 7} days of signing` : "on signing";
    const remainder = o.splits > 1 ? `the remaining ${money(rest)} in ${invoices}, each on ${terms}` : `the remaining ${money(rest)} on ${terms}`;
    return `${money(deposit)} (${o.depositPct}%) payable ${when}, with ${remainder}? Work starts when the first payment clears.`;
  }
  if (o.splits > 1) {
    return `the ${money(c.valuePence)} billed in ${invoices}, each on ${terms}, instead of one invoice at the end? Nothing is payable up front.`;
  }
  return `payment within ${o.termDays} days of the invoice instead of ${c.termDays}? Nothing is payable up front.`;
}

export function email(c, r, o, filing) {
  const n = o.changes;
  const first = `Hello,\n\nThanks for the draft agreement. Before we sign, could we change ${word(n)} ${n === 1 ? "term" : "terms"}: ${askTerms(c, o)}`;

  const why = [];
  if (r.slip === 0) {
    why.push("I pay for this work before your payment arrives, which is why I am asking for it sooner.");
  } else {
    why.push("I plan each job around when payment usually arrives.");
    const plan = `I need to plan for day ${r.planned.payDay} as well.`;
    // The filed shares only support the day they point to, so a day the user typed gets no figures.
    if (filing && planningDay(filing.p30, filing.p60) === c.planningDay) {
      why.push(
        `Your payment practices report for ${date(filing.start)} to ${date(filing.end)} shows ${filing.p30}% of invoices paid within 30 days and ${within60(filing)}% within 60, so ${plan}`,
      );
      if (longestTerm(filing) > 30) why.push("I understand some of those invoices may have been on longer agreed terms.");
    } else {
      why.push(`Payments can take longer than agreed, so ${plan}`);
    }
  }
  const costs = [o.otherCostUnits, o.costUnits].map((u) => Math.round(financePence(u, c.ratePct) / 100));
  const [low, high] = costs;
  const range = high < 1 ? "less than £1" : low < 1 ? `up to about £${high.toLocaleString("en-GB")}` : low === high ? `about £${high.toLocaleString("en-GB")}` : `roughly £${low.toLocaleString("en-GB")} to £${high.toLocaleString("en-GB")}`;
  why.push(`At a ${c.ratePct}% annual cost of money, the earlier payment costs you ${range}.`);
  return `${first}\n\n${why.join(" ")}\n\nKind regards,`;
}

/** Why one change on its own does or does not close the gap. */
export function leverLines(c, r) {
  if (!r.levers) return [];
  const names = { deposit: "Deposit only", splits: "Splitting the invoice only", term: "Shorter terms only" };
  return Object.entries(r.levers).map(([key, o]) => {
    if (!o) return { name: names[key], ok: false, text: key === "term" ? "No shorter standard term to offer, or you ruled it out" : "You ruled it out" };
    if (o.shortfallPence === 0) return { name: names[key], ok: true, text: `Works: ${describeAsk(c, o)}` };
    return { name: names[key], ok: false, text: `Not enough: even ${describeAsk(c, o)} leaves ${money(o.shortfallPence)} uncovered` };
  });
}

export function invoiceDays(o) {
  const days = o.payments.filter((p) => !p.deposit).map((p) => p.invoiced);
  return days.length > 1 ? `Invoices go out on days ${joinList(days.map(String))}` : `Invoice goes out on day ${days[0]}`;
}

export const customerName = (f) => shortName(f.name);
