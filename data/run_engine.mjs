// Runs the app engine on a JSON array of contracts from stdin, for data/check_engine.py.
import { readFileSync } from "node:fs";
import { solve } from "../app/src/engine.js";

const slim = (o) =>
  o && {
    depositPct: o.depositPct,
    splits: o.splits,
    termDays: o.termDays,
    costUnits: o.costUnits,
    shortfallPence: o.shortfallPence,
    lowPence: o.lowPence,
    beforeDeliveryPence: o.beforeDeliveryPence,
  };

const cases = JSON.parse(readFileSync(0, "utf8"));
const out = cases.map((c) => {
  const r = solve(c);
  return {
    gapPence: r.planned.gapPence,
    onTimeGapPence: r.onTime.gapPence,
    lowPence: r.planned.lowPence,
    a: slim(r.a),
    b: slim(r.b),
  };
});
process.stdout.write(JSON.stringify(out));
