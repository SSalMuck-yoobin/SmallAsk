// Weekly low balances: on time, on the planning day, and with the chosen ask.
import { h, table } from "./dom.js";
import { money, moneyShort } from "./format.js";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs, ...children) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
};

function niceStep(span) {
  const raw = span / 4;
  const base = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * base).find((x) => x >= raw);
}

export function cashChart(c, r, ask, width) {
  const narrow = width < 560;
  const height = narrow ? 280 : 340;
  const pad = { left: narrow ? 56 : 64, right: 16, top: 28, bottom: 36 };
  const weeks = r.planned.horizon;
  const before = r.planned.lows;
  const after = ask ? ask.lows : null;
  // The agreed-date line leaves the top of the chart once the money arrives; that is the point of it.
  const paidWeek = r.onTime.horizon;
  const onTime = r.slip > 0 ? r.onTime.lows : null;

  const all = [...before, ...(after ?? []), c.floorPence, 0];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const step = niceStep(Math.max(max - min, 100));
  const lo = Math.floor(min / step) * step;
  const hi = Math.max(Math.ceil(max / step) * step, lo + step);
  const x = (w) => pad.left + (w / Math.max(weeks, 1)) * (width - pad.left - pad.right);
  const y = (p) => pad.top + ((hi - p) / (hi - lo)) * (height - pad.top - pad.bottom);
  const path = (lows) => lows.map((p, w) => `${w ? "L" : "M"}${x(w).toFixed(1)} ${y(p).toFixed(1)}`).join("");

  const svg = s("svg", { viewBox: `0 0 ${width} ${height}`, width, height, class: "chart", "aria-hidden": "true" });
  svg.append(
    s(
      "defs",
      {},
      s("pattern", { id: "short", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, s("path", { d: "M0 0V6", class: "hatch" })),
    ),
  );
  for (let v = lo; v <= hi + 1; v += step) {
    svg.append(s("path", { d: `M${pad.left} ${y(v)}H${width - pad.right}`, class: "grid" }));
    svg.append(s("text", { x: pad.left - 8, y: y(v) + 4, "text-anchor": "end", class: "tick" }, moneyShort(v)));
  }
  const every = Math.max(1, Math.ceil(weeks / (narrow ? 5 : 9)));
  for (let w = 0; w <= weeks; w += every) {
    if (w !== weeks && weeks - w < every * 0.6) continue;
    svg.append(s("text", { x: x(w), y: height - 12, "text-anchor": w === 0 ? "start" : "middle", class: "tick" }, w === 0 ? "Week 0" : String(w)));
  }
  if (weeks % every && weeks > 0) svg.append(s("text", { x: x(weeks), y: height - 12, "text-anchor": "end", class: "tick" }, String(weeks)));

  if (r.planned.gapPence > 0) {
    // Area between the floor and the line, only where the line is under the floor.
    const pts = [];
    for (let w = 0; w <= weeks; w++) {
      if (w > 0 && before[w] < c.floorPence !== before[w - 1] < c.floorPence) {
        const t = (c.floorPence - before[w - 1]) / (before[w] - before[w - 1]);
        pts.push([w - 1 + t, c.floorPence]);
      }
      pts.push([w, Math.min(before[w], c.floorPence)]);
    }
    const area = pts.map(([w, p], i) => `${i ? "L" : "M"}${x(w).toFixed(1)} ${y(p).toFixed(1)}`).join("");
    svg.append(s("path", { d: `${area}L${x(weeks)} ${y(c.floorPence)}L${x(0)} ${y(c.floorPence)}Z`, fill: "url(#short)" }));
  }
  const floorY = y(c.floorPence);
  svg.append(s("path", { d: `M${pad.left} ${floorY}H${width - pad.right}`, class: "floor" }));
  svg.append(s("text", { x: pad.left + 4, y: floorY - 8, class: "floor-label" }, `Your ${money(c.floorPence)} floor`));

  if (onTime) {
    const from = onTime.slice(0, paidWeek + 1);
    const jump = Math.min(weeks, paidWeek + 1);
    svg.append(s("path", { d: `${path(from)}L${x(jump)} ${pad.top - 12}`, class: "line on-time" }));
    svg.append(
      s("text", { x: x(jump) + (narrow ? -6 : 8), y: pad.top - 8, "text-anchor": narrow ? "end" : "start", class: "tick" }, `Paid on day ${c.termDays}`),
    );
  }
  svg.append(s("path", { d: path(before), class: r.planned.gapPence > 0 ? "line before" : "line after" }));
  if (after) svg.append(s("path", { d: path(after), class: "line after" }));

  const mark = (lows, week, cls, above) => {
    const px = x(week);
    svg.append(s("circle", { cx: px, cy: y(lows[week]), r: 4.5, class: `dot ${cls}` }));
    const end = px > width - 120;
    svg.append(
      s(
        "text",
        { x: px + (end ? -10 : 10), y: y(lows[week]) + (above ? -16 : 18), "text-anchor": end ? "end" : "start", class: `value ${cls}` },
        money(lows[week]),
      ),
    );
  };
  if (r.planned.gapPence > 0) mark(before, r.planned.lowWeek, "before", false);
  else mark(before, r.planned.lowWeek, "after", true);
  if (after) mark(after, ask.lowWeek, "after", true);

  const key = (cls, text) => h("li", null, h(`span.swatch.${cls}`, null), text);
  const summary =
    r.planned.gapPence > 0
      ? `Lowest balance ${money(r.planned.lowPence)} in week ${r.planned.lowWeek} if paid on day ${r.planned.payDay}${
          after ? `; ${money(ask.lowPence)} with the ask` : ""
        }.`
      : `Lowest balance ${money(r.planned.lowPence)} in week ${r.planned.lowWeek}.`;
  const cell = (lows, w) => (lows && w < lows.length ? money(lows[w]) : "Paid");
  return h(
    "figure.cash",
    null,
    h(
      "figcaption",
      null,
      h("strong", null, "Lowest balance each week"),
      h("span.visually-hidden", null, ` ${summary}`),
      h(
        "ul.key",
        null,
        onTime && key("on-time", `Paid on day ${c.termDays}`),
        key(r.planned.gapPence > 0 ? "before" : "after", `Paid on day ${r.planned.payDay}`),
        after && key("after", `Day ${r.planned.payDay}, with your ask`),
      ),
    ),
    svg,
    h(
      "details",
      null,
      h("summary", null, "Show the numbers"),
      table(
        ["Week", ...(onTime ? [`Paid on day ${c.termDays}`] : []), `Paid on day ${r.planned.payDay}`, ...(after ? ["With your ask"] : [])],
        before.map((_, w) => [String(w), ...(onTime ? [cell(onTime, w)] : []), money(before[w]), ...(after ? [money(after[w])] : [])]),
        "Lowest balance in each week, before that week’s income",
      ),
    ),
  );
}
