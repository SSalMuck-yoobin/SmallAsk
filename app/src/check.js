import { cashChart } from "./chart.js";
import { SAMPLE } from "./cases.js";
import { examples, exampleRules, loadCompanies, search } from "./data.js";
import { fill, h, table } from "./dom.js";
import { financePence, planningDay, solve } from "./engine.js";
import { count, date, money, moneyExact, parseMoney } from "./format.js";
import * as text from "./text.js";

const MONEY_FIELDS = [
  ["valuePence", "Contract value", "From the draft contract, without VAT"],
  ["cashPence", "Cash in the bank", "Today’s balance in your bank app"],
  ["floorPence", "Never go below", "The balance you want to keep whatever happens"],
  ["upfrontPence", "Costs to get started", "Materials and set-up, from your quote. Paid in week 1"],
  ["weeklyPence", "Weekly cost of the job", "Extra spending in each week of the work, from your quote"],
  ["netPence", "Other weekly outgoings", "Rent, wages and bills minus other income. Take the last three months, average them, divide by 4.3"],
];
const NUMBER_FIELDS = [
  ["weeks", "Weeks to deliver", "From the draft contract", 1, 40],
  ["termDays", "Payment terms offered, in days", "Days after your invoice, from the draft contract", 1, 120],
];
const ADVANCED_FIELDS = [
  ["waitWeeks", "Weeks until a deposit clears", "Work starts when it does", 0, 8],
  ["lagDays", "Days until they log your invoice", "Terms often count from receipt", 0, 60],
  ["ratePct", "Customer’s annual cost of money, %", "Bank Rate was about 4% in December 2026. Many firms pay more", 0, 30],
  ["maxDepositPct", "Largest deposit you would ask for, %", "", 0, 90],
];
const NUMERIC = [...NUMBER_FIELDS, ...ADVANCED_FIELDS];
const RULE_OUT = [
  ["deposit", "a deposit"],
  ["splits", "splitting the invoice"],
  ["term", "shorter terms"],
];
const EXAMPLES = ["thirty", "clean", "deposit", "ninety"];

export function checkPage() {
  const state = {
    contract: { ...SAMPLE },
    raw: {},
    errors: {},
    filing: examples.clean,
    excluded: [],
    lead: "a",
    own: false,
  };

  const customer = h("section.customer", { "aria-labelledby": "customer-title" });
  const result = h("section.result", { "aria-labelledby": "result-title" });
  const lines = h("div.lines", { "aria-live": "polite" });
  const chartBox = h("div.chart-box");
  const asks = h("div.asks");
  const more = h("div.more");
  const form = contractForm();
  result.append(
    h("h2.visually-hidden", { id: "result-title" }, "Result"),
    lines,
    chartBox,
    asks,
    more,
  );
  const page = h("div.check", null, h("h1", null, "Will your cash last until this customer pays?"), customer, h("div.split", null, result, form));

  let current;
  let drawnWidth = 0;
  const observer = new ResizeObserver(() => {
    const width = Math.floor(chartBox.clientWidth);
    if (width && width !== drawnWidth && current && !chartBox.inert) drawChart();
  });
  observer.observe(chartBox);

  drawCustomer();
  update();
  return page;

  // Customer -----------------------------------------------------------------

  function pick(filing) {
    state.filing = filing;
    state.lead = "a";
    if (filing) state.contract.planningDay = planningDay(filing.p30, filing.p60);
    delete state.errors.planningDay;
    delete state.raw.planningDay;
    drawCustomer();
    update();
  }

  function drawCustomer() {
    const f = state.filing;
    const buttons = EXAMPLES.map((key) => {
      const e = examples[key];
      const on = f?.number === e.number;
      return h(
        "button.example",
        { type: "button", "aria-pressed": String(on), onclick: () => pick(e), "data-example": key },
        h("span", null, text.customerName(e)),
        h("small", null, askFor(e)),
      );
    });
    const focused = document.activeElement?.dataset?.example;
    fill(customer, 
      h("h2.visually-hidden", { id: "customer-title" }, "Your customer"),
      h(
        "div.pick",
        null,
        searchBox(),
        h("div", null, h("p.examples-title", { id: "examples-title" }, "Or see how the ask changes with the customer"), h("div.examples", { role: "group", "aria-labelledby": "examples-title" }, buttons)),
      ),
      f ? record(f) : unlisted(),
    );
    if (focused) customer.querySelector(`[data-example="${focused}"]`)?.focus();
  }

  /** What the contract on screen would need from another customer. */
  function askFor(f) {
    const c = { ...state.contract, planningDay: planningDay(f.p30, f.p60) };
    const { a } = solve(c, state.excluded);
    if (!a) return "No change needed";
    return a.shortfallPence > 0 ? `Still ${money(a.shortfallPence)} short` : capital(text.describeAsk(c, a));
  }

  function planReason() {
    const f = state.filing;
    if (!f) return "Enter the day you expect to be paid, for example from past invoices.";
    const day = planningDay(f.p30, f.p60);
    return state.contract.planningDay === day ? text.planningReason(f, day) : `You changed this. The filing points to day ${day}.`;
  }

  function record(f) {
    const old = (Date.now() - Date.parse(f.end)) / 86400000 > 730;
    return h(
      "div.record",
      null,
      h("p.record-line", null, h("strong", null, text.customerName(f)), " told the government: ", text.recordLine(f)),
      h(
        "p.plan",
        null,
        planningField(),
        h("span.plan-reason", null, planReason()),
      ),
      f.newer !== 0 &&
        h("p.note", null, "This company has filed again since, but we could not use that filing because its figures are missing or contradict each other. ", sourceLink(f.newer)),
      old && h("p.note", null, `This filing is old: its period ended on ${date(f.end)}. Payment habits may have changed since.`),
      h(
        "details",
        null,
        h("summary", null, "Payment record"),
        h(
          "dl.facts",
          null,
          fact("Filed name", `${f.name} (${f.number})`),
          fact("Period", `${date(f.start)} to ${date(f.end)}, filed ${date(f.filed)}`),
          fact("Paid within 30 days", `${f.p30}% of invoices`),
          fact("Paid in 31 to 60 days", `${f.p60}%`),
          fact("Paid after 60 days", `${f.p61}%`),
          fact("By value of invoices", f.value30 === null ? "Not stated" : `${f.value30}% within 30 days, ${f.value60}% within 60`),
          fact("Average time to pay", `${f.avg} days`),
          fact("Not paid within agreed terms", f.late === null ? "Not stated" : `${f.late}%`),
          fact("Standard terms", f.longTerm && f.longTerm !== f.shortTerm ? `${f.shortTerm} to ${f.longTerm} days` : `${f.shortTerm} days`),
          fact("Longest agreed terms", f.maxTerm === null ? "Not stated" : `${f.maxTerm} days`),
        ),
        h(
          "p.note",
          null,
          "The planning day counts invoices, not pounds. The company reports these figures itself. They describe past invoices, not the odds for yours. ",
          sourceLink(f.report),
        ),
      ),
    );
  }

  function unlisted() {
    return h(
      "div.record",
      null,
      h(
        "p.record-line",
        null,
        "No usable filing for this customer. Only large businesses have to report, and we leave out filings with missing or contradictory figures, so this says nothing about how they pay.",
      ),
      h("p.plan", null, planningField(), h("span.plan-reason", null, planReason())),
    );
  }

  function planningField() {
    const id = "planningDay";
    const input = h("input", { id, inputmode: "numeric", autocomplete: "off", value: state.raw[id] ?? String(state.contract[id]), size: "3" });
    const error = h("span.error", { id: `${id}-error`, role: "alert" });
    input.addEventListener("input", () => {
      readNumber(id, input.value, 1, 180);
      showError(input, error, id);
      if (!state.errors[id]) customer.querySelector(".plan-reason").textContent = planReason();
      update();
    });
    return h("span.planning", null, h("label", { for: id }, "Plan for payment on day"), input, "after your invoice", error);
  }

  function sourceLink(report) {
    return h(
      "a",
      { href: `https://check-payment-practices.service.gov.uk/report/${report}/`, target: "_blank", rel: "noopener" },
      `Read filing ${report} on GOV.UK`,
    );
  }

  function searchBox() {
    const list = h("ul.matches", { id: "matches", role: "listbox", "aria-label": "Matching companies", hidden: true });
    const status = h("p.search-status", { role: "status" });
    const input = h("input", {
      id: "company",
      type: "text",
      role: "combobox",
      autocomplete: "off",
      spellcheck: "false",
      placeholder: "Company name or number",
      "aria-expanded": "false",
      "aria-controls": "matches",
      "aria-autocomplete": "list",
    });
    let matches = [];
    let active = -1;
    const close = () => {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      active = -1;
    };
    const choose = (f) => {
      close();
      pick(f);
      customer.querySelector("#company").focus();
    };
    const highlight = (i) => {
      active = i;
      [...list.children].forEach((li, n) => li.setAttribute("aria-selected", String(n === i)));
      input.setAttribute("aria-activedescendant", `match-${i}`);
      list.children[i].scrollIntoView({ block: "nearest" });
    };
    const run = async () => {
      const query = input.value;
      if (query.trim().length < 2) {
        fill(status);
        return close();
      }
      let file;
      try {
        file = await loadCompanies();
      } catch {
        fill(status, "The company list did not load. Check your connection and type again, or use an example.");
        return;
      }
      if (query !== input.value || document.activeElement !== input) return;
      matches = search(file, query);
      fill(list, 
        ...matches.map((f, i) =>
          h(
            "li",
            { id: `match-${i}`, role: "option", "aria-selected": "false", onmousedown: (e) => e.preventDefault(), onclick: () => choose(f) },
            h("span", null, f.name),
            h("small", null, `${f.number}, filed ${date(f.filed)}`),
          ),
        ),
      );
      active = -1;
      input.removeAttribute("aria-activedescendant");
      list.hidden = matches.length === 0;
      input.setAttribute("aria-expanded", String(matches.length > 0));
      fill(status, 
        ...(matches.length
          ? []
          : [
              "No usable filing under that name. Try the legal name, or ",
              h(
                "button.link",
                {
                  type: "button",
                  onclick: () => {
                    pick(null);
                    customer.querySelector("#planningDay").focus();
                  },
                },
                "enter the payment day yourself",
              ),
              ".",
            ]),
      );
    };
    input.addEventListener("focus", () => loadCompanies().catch(() => {}), { once: true });
    input.addEventListener("input", run);
    input.addEventListener("blur", close);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") return close();
      if (list.hidden) return;
      if (e.key === "ArrowDown") highlight((active + 1) % matches.length);
      else if (e.key === "ArrowUp") highlight(active <= 0 ? matches.length - 1 : active - 1);
      else if (e.key === "Enter") choose(matches[Math.max(active, 0)]);
      else return;
      e.preventDefault();
    });
    return h("div.search", null, h("label", { for: "company" }, "Your customer"), input, list, status);
  }

  // Contract -----------------------------------------------------------------

  function contractForm() {
    const field = ([id, label, hint, min, max]) => {
      const isMoney = min === undefined;
      const current = state.contract[id];
      const input = h("input", {
        id,
        inputmode: isMoney ? "decimal" : "numeric",
        autocomplete: "off",
        value: isMoney ? money(current).slice(1) : String(current),
        "aria-describedby": `${hint ? `${id}-hint ` : ""}${id}-error`,
      });
      const error = h("span.error", { id: `${id}-error`, role: "alert" });
      input.addEventListener("input", () => {
        if (isMoney) readMoney(id, input.value);
        else readNumber(id, input.value, min, max);
        showError(input, error, id);
        update();
      });
      return h(
        "div.field",
        null,
        h("label", { for: id }, label),
        h(isMoney ? "span.money" : "span", null, input),
        hint && h("span.hint", { id: `${id}-hint` }, hint),
        error,
      );
    };
    const ruleOut = h(
      "fieldset",
      null,
      h("legend", null, "I will not ask for"),
      RULE_OUT.map(([key, label]) =>
        h(
          "label.tick-box",
          null,
          h("input", {
            type: "checkbox",
            onchange: (e) => {
              state.excluded = e.target.checked ? [...state.excluded, key] : state.excluded.filter((x) => x !== key);
              update();
            },
          }),
          label,
        ),
      ),
    );
    const [value, ...rest] = MONEY_FIELDS;
    return h(
      "form.contract",
      { "aria-labelledby": "contract-title", onsubmit: (e) => e.preventDefault(), novalidate: true },
      h("h2", { id: "contract-title" }, "Your contract"),
      h("p.note", null, "Filled in with a made-up job: a four-week website rebuild. Replace it with yours."),
      field(value),
      NUMBER_FIELDS.map(field),
      rest.map(field),
      h("details", null, h("summary", null, "More settings"), ADVANCED_FIELDS.map(field), ruleOut),
    );
  }

  function readMoney(id, value) {
    const pence = parseMoney(value);
    if (pence === null) {
      state.errors[id] = value.trim() === "" ? "Enter an amount, or 0" : /^\s*-/.test(value) ? "Enter 0 or more" : /^\d{10,}/.test(value.replace(/[£,\s]/g, "")) ? "Enter less than £1 billion" : "Use numbers only, like 24000 or 24,000.50";
    } else if (id === "valuePence" && pence < 100) state.errors[id] = "Enter at least £1";
    else {
      delete state.errors[id];
      state.contract[id] = pence;
    }
  }

  function readNumber(id, value, min, max) {
    state.raw[id] = value;
    const decimals = id === "ratePct" ? /^\d+(\.\d+)?$/ : /^\d+$/;
    const n = Number(value.trim());
    if (!decimals.test(value.trim()) || n < min || n > max) state.errors[id] = `Enter a ${id === "ratePct" ? "" : "whole "}number from ${min} to ${max}`;
    else {
      delete state.errors[id];
      delete state.raw[id];
      state.contract[id] = n;
    }
  }

  function showError(input, box, id) {
    const message = state.errors[id];
    input.setAttribute("aria-invalid", String(Boolean(message)));
    box.textContent = message ?? "";
  }

  // Result -------------------------------------------------------------------

  /** Old results stay visible but dimmed while a field is wrong, and cannot be used. */
  function setStale(on) {
    result.classList.toggle("stale", on);
    for (const box of [chartBox, asks, more]) box.inert = on;
  }

  function update() {
    const broken = Object.keys(state.errors);
    setStale(broken.length > 0);
    if (broken.length) {
      const label = [...MONEY_FIELDS, ...NUMERIC, ["planningDay", "Plan for payment on day"]].find(([id]) => id === broken[0])[1];
      fill(lines, 
        h("p.first", null, "Fix one field to see the result"),
        h("p.second", null, h("button.link", { type: "button", onclick: () => document.getElementById(broken[0])?.focus() }, label), `: ${state.errors[broken[0]]}`),
      );
      return;
    }
    const c = state.contract;
    const weeks = Math.ceil((c.weeks * 7 + c.lagDays + Math.max(c.termDays, c.planningDay)) / 7);
    if (weeks > 52) {
      setStale(true);
      fill(lines, 
        h("p.first", null, "This contract runs past one year"),
        h("p.second", null, `The last payment would land in week ${weeks}. SmallAsk covers up to 52 weeks, so shorten the job or split it into stages.`),
      );
      return;
    }
    current = solve(c, state.excluded);
    for (const key of EXAMPLES) customer.querySelector(`[data-example="${key}"] small`).textContent = askFor(examples[key]);
    if (state.lead === "b" && (!current.b || current.b.shortfallPence > 0)) state.lead = "a";
    drawResult();
  }

  function leadAsk() {
    return current[state.lead];
  }

  /** When nothing works within the user's limits, the ask that would work without them, or null. */
  function beyondLimits() {
    if (!current.a || current.a.shortfallPence === 0) return null;
    const c = state.contract;
    const { a } = solve({ ...c, maxDepositPct: Math.max(c.maxDepositPct, 90) });
    return a.shortfallPence === 0 ? a : null;
  }

  function drawResult() {
    const c = state.contract;
    const r = current;
    const ask = leadAsk();
    fill(lines, 
      h(
        "p.job",
        null,
        `A ${money(c.valuePence)} job, ${c.weeks} ${c.weeks === 1 ? "week" : "weeks"}, ${c.termDays}-day terms. `,
        h("button.link", { type: "button", onclick: () => document.getElementById("valuePence").focus() }, "Change it"),
      ),
      h("p.first", null, text.outcomeLine(c, r).split(/(?<=\.) (?=Paid)/).flatMap((x, i) => [i ? " " : null, h("span", null, x)])),
      h("p.second", null, text.askLine(c, r, ask, beyondLimits())),
      r.slip === 0 && state.filing && c.termDays > c.planningDay
        ? h("p.note", null, "The terms offered are longer than this customer’s planning day, so the agreed date is the plan.")
        : r.slip > 0 && r.onTime.gapPence > 0
          ? h(
              "p.note",
              null,
              r.onTime.gapPence === r.planned.gapPence
                ? "You are short by the same amount either way, so the wait for payment is not what causes this gap."
                : "You are short even if they pay on time, so late payment is only part of the problem.",
            )
          : null,
    );
    drawChart();
    drawAsks();
    drawMore();
  }

  function drawChart() {
    drawnWidth = Math.floor(chartBox.clientWidth) || 720;
    const open = chartBox.querySelector("details")?.open;
    fill(chartBox, cashChart(state.contract, current, leadAsk(), drawnWidth));
    if (open) chartBox.querySelector("details").open = true;
  }

  function ownWords(f) {
    const quote = (label, words) => h("div.quote", null, h("p", null, label), h("blockquote", null, words));
    return h(
      "div.words",
      null,
      f.deposit !== 0 && quote("In this customer’s own words, on paying early", f.deposit),
      f.small !== 0 && quote("On small suppliers", f.small),
      h("p.note", null, f.deposit ? null : "We found no mention of advance payments in this filing. ", `Period: ${date(f.start)} to ${date(f.end)}. `, sourceLink(f.report)),
    );
  }

  /** A slow customer may be slow with the deposit too, so say what one more week would take. */
  function slowDeposit(o) {
    const c = { ...state.contract, waitWeeks: state.contract.waitWeeks + 1 };
    const { a, levers } = solve(c, state.excluded);
    const late = `If the deposit takes ${c.waitWeeks * 7} days to arrive`;
    if (a.shortfallPence > 0) return `${late}, no ask closes the gap.`;
    // Compare like with like: a deposit on its own stays one while that still works.
    const alone = o.changes === 1 && levers.deposit?.shortfallPence === 0;
    const ask = text.describeAsk(c, alone ? levers.deposit : a);
    if (ask === text.describeAsk(c, o)) return `${late}, this is still enough.`;
    return alone ? `${late}, you would need ${ask}.` : `${late}, the simple ask becomes ${ask}.`;
  }

  /** Warn when the ask is for faster terms than the customer says it gives anyone as standard. */
  function shorterThanStandard(o) {
    const f = state.filing;
    if (!f || o.termDays >= state.contract.termDays || o.termDays >= f.shortTerm) return false;
    return `This customer’s standard terms start at ${f.shortTerm} days, so ${o.termDays} days would be an exception.`;
  }

  function askCard(key, title, subtitle, o) {
    const c = state.contract;
    const works = o.shortfallPence === 0;
    const on = state.lead === key && works;
    return h(
      `article.ask${on ? ".on" : ""}`,
      { "aria-labelledby": `ask-${key}` },
      h("h3", { id: `ask-${key}` }, title),
      h("p.note", null, subtitle),
      h("p.what", null, works ? capital(text.describeAsk(c, o)) : `Still ${money(o.shortfallPence)} short`),
      !works &&
        h(
          "p.closest",
          null,
          `${key === "b" ? "No deposit-free option" : "No option"}${state.excluded.length || beyondLimits() ? " within your limits" : ""} closes this gap. The closest is ${text.describeAsk(c, o)}.`,
        ),
      h(
        "dl.facts",
        null,
        fact("Costs your customer", `${moneyExact(financePence(o.costUnits, c.ratePct))} to finance`),
        fact("Paid before delivery is complete", money(o.beforeDeliveryPence)),
        fact("Your lowest balance", `${money(o.lowPence)}, week ${o.lowWeek}`),
        o.splits > 1 && fact("Billing", text.invoiceDays(o)),
        o.depositPct > 0 && c.waitWeeks > 0 && fact("Start date", `Work starts ${c.waitWeeks * 7} days later`),
      ),
      works && o.depositPct > 0 && h("p.note", null, slowDeposit(o)),
      works && shorterThanStandard(o) && h("p.note", null, shorterThanStandard(o)),
      works &&
        h(
          "button.lead",
          {
            type: "button",
            "aria-pressed": String(on),
            onclick: () => {
              state.lead = key;
              drawResult();
              asks.querySelector(`#ask-${key}`).parentElement.querySelector("button").focus();
            },
          },
          on ? "Leading with this ask" : "Lead with this ask",
        ),
    );
  }

  function drawAsks() {
    const c = state.contract;
    const r = current;
    if (!r.a) {
      const f = state.filing;
      fill(asks, ...(f && (f.deposit || f.small) ? [h("h2", null, "What this customer says"), ownWords(f)] : []));
      return;
    }
    const same = text.sameAsk(r.a, r.b);
    const early = r.b.beforeDeliveryPence;
    const cards = [
      askCard("a", "Simple, low-cost ask", "The fewest changes within 2% of the lowest cost", r.a),
      !same &&
        askCard(
          "b",
          "Nothing paid up front",
          early > 0 ? `For customers who refuse deposits, though ${money(early)} still falls due before you finish` : "For customers who refuse deposits",
          r.b,
        ),
    ];
    fill(asks, 
      h("h2", null, same || r.b.shortfallPence > 0 ? "What to ask for" : "Two ways to ask"),
      state.filing && ownWords(state.filing),
      h(`div.cards${same ? ".single" : ""}`, null, cards.filter(Boolean)),
      same && r.a.shortfallPence === 0 && h("p.note", null, "The simplest ask already needs nothing up front, so there is only one."),
      leadAsk().shortfallPence === 0 && letter(),
    );
  }

  function letter() {
    const body = text.email(state.contract, current, leadAsk(), state.filing);
    const status = h("span.note", { role: "status" });
    const copy = h(
      "button.primary",
      {
        type: "button",
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(body);
            status.textContent = "Copied";
          } catch {
            const range = document.createRange();
            range.selectNodeContents(paper);
            getSelection().removeAllRanges();
            getSelection().addRange(range);
            status.textContent = "Your browser blocked copying. The text is selected, so press Ctrl or Cmd and C";
          }
        },
      },
      "Copy email",
    );
    const paper = h("div.paper", null, body.split("\n\n").map((p) => h("p", null, p)));
    return h("section.letter", { "aria-labelledby": "letter-title" }, h("h2", { id: "letter-title" }, "The email"), paper, h("p.actions", null, copy, status));
  }

  function drawMore() {
    const c = state.contract;
    const r = current;
    const title = (d) => d.querySelector("summary").textContent;
    const open = new Set([...more.querySelectorAll("details[open]")].map(title));
    const options =
      r.a &&
      h(
        "details",
        null,
        h("summary", null, "See all options"),
        r.options.length
          ? table(
              ["Ask", "Costs your customer", "If they pay on time", "Before delivery"],
              r.options
                .slice(0, 5)
                .map((o) => [
                  capital(text.describeAsk(c, o)),
                  moneyExact(financePence(o.costUnits, c.ratePct)),
                  moneyExact(financePence(o.otherCostUnits, c.ratePct)),
                  money(o.beforeDeliveryPence),
                ]),
              "The cheapest working version of each kind of ask, up to five",
            )
          : h("p", null, "No combination closes the gap within your limits."),
        h("h3", null, "One change on its own"),
        h("ul.levers", null, text.leverLines(c, r).map((l) => h("li", null, h("strong", null, l.name), `: ${l.text}`))),
      );
    fill(more, options, howItWorks());
    for (const d of more.querySelectorAll("details")) d.open = open.has(title(d));
  }

  function sensitivity() {
    const c = state.contract;
    const days = [c.termDays, ...[30, 60, 90].filter((d) => d > c.termDays)];
    const row = (label, change) => {
      const input = { ...c, ...change };
      const r = solve(input, state.excluded);
      const show = (o) => (!o ? "No change needed" : o.shortfallPence ? `${money(o.shortfallPence)} uncovered` : capital(text.describeAsk(input, o)));
      return [label, money(r.planned.gapPence), show(r.a)];
    };
    return table(
      ["If", "You are short", "Simple ask"],
      [
        ...days.map((d) => row(`Paid on day ${d}`, { planningDay: d })),
        ...[0, 1, 2].map((w) => row(w === 0 ? "Deposit clears at once" : `Deposit takes ${w} week${w > 1 ? "s" : ""}`, { waitWeeks: w })),
      ],
      "How much the two main assumptions matter",
    );
  }

  function howItWorks() {
    return h(
      "details",
      null,
      h("summary", null, "How we calculate"),
      sensitivity(),
      h(
        "ul",
        null,
        [
          "Day 0 is the day work starts. Each week’s costs leave before that week’s income arrives, so the balance shown is a cautious low.",
          "You are short by the largest amount your balance falls under your floor, from week 0 to the week the original invoice would be paid.",
          "Late means late for your terms too: if the planning day is 60 and you were offered 30, we assume 30 days of delay on any new terms.",
          "The original terms are one invoice at the end, on the days offered, counted from when the customer logs it.",
          "We try every deposit from 0% to your limit, one to four equal invoices, and terms of 7, 14, 21, 30, 45 or 60 days where those are shorter than the terms offered.",
          "A deposit, a split invoice and shorter terms each count as one change. Options within 2% of the lowest cost are treated as equal, and the one with the fewest changes wins. If every option leaves you short, we show the one that leaves the least, even when that is no change at all.",
          "Cost to your customer is each payment, times the days it moves forward, times their cost of money. It does not price the risk of paying before the work is done, which is why that amount has its own line.",
          "Planning days come from three bands because filings only give 30-day and 60-day shares. Day 90 is our assumption for the open band.",
        ].map((x) => h("li", null, x)),
      ),
      h(
        "p.note",
        null,
        `${text.customerName(examples.thirty)} and ${text.customerName(examples.ninety)} were picked by rule, not by hand: the 2026 filing closest to the middle of its group (${count(exampleRules.thirty.companies)} companies with planning day 30, ${count(exampleRules.ninety.companies)} with day 90). We chose ${text.customerName(examples.clean)} because its longest agreed terms are 30 days, and ${text.customerName(examples.deposit)} because it writes about advance payments.`,
      ),
    );
  }
}

const fact = (term, value) => h("div", null, h("dt", null, term), h("dd", null, value));
const capital = (x) => x.charAt(0).toUpperCase() + x.slice(1);
