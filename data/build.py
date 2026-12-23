"""Build app/public/companies.json from the official export.

Usage: python data/build.py [--sample-quotes N]
"""

import json
import random
import sys

import pandas as pd

from common import DEPOSIT, PUBLIC, ROOT, SMALL, TEXT, add_planning_day, add_value_shares, as_int, clean, load_raw, planning_day, quote

SHAW, LEONARDO = "09067175", "02426132"


def latest_filings(df):
    return df.sort_values(["number", "end", "filed", "report"]).drop_duplicates("number", keep="last")


def newer_unused(raw, latest):
    """Company number -> report id of a later filing that the cleaning rules left out."""
    ends = latest.set_index("number").end
    dated = raw[(raw.start < raw.end) & (raw.end <= raw.filed)]
    later = dated[dated.end > dated.number.map(ends)]
    return later.sort_values(["number", "end", "filed", "report"]).drop_duplicates("number", keep="last").set_index("number").report.to_dict()


def nearest_median(latest, day):
    """The rule-based example: latest filing ends in 2026, 30-day share closest to that group's median."""
    group = latest[(latest.end.dt.year == 2026) & (latest.plan == day)]
    median = group.p30.median()
    pick = group.assign(gap=(group.p30 - median).abs()).sort_values(["gap", "number"]).iloc[0]
    return pick.number, {"day": day, "median_p30": float(median), "companies": len(group)}


def main():
    raw, source = load_raw()
    df, excluded = clean(raw)
    add_planning_day(df)
    latest = add_value_shares(latest_filings(df))
    newer = newer_unused(raw, latest)

    cutoff = pd.Timestamp(source["downloaded"]) - pd.DateOffset(months=24)
    recent = latest[latest.end >= cutoff]

    ninety, ninety_rule = nearest_median(latest, 90)
    thirty, thirty_rule = nearest_median(latest, 30)

    rows, deposit_hits, small_hits, texts_for_check = [], 0, 0, []
    for r in latest.itertuples(index=False):
        texts = [getattr(r, c) for c in TEXT]
        dep, small = quote(texts, DEPOSIT), quote(texts, SMALL)
        is_recent = r.end >= cutoff
        if is_recent:
            deposit_hits += dep is not None
            small_hits += small is not None
            for kind, q in (("deposit", dep), ("small", small)):
                if q:
                    texts_for_check.append((r.report, r.name, kind, q[0]))
        rows.append(
            [
                r.name,
                r.number,
                r.report,
                f"{r.start:%Y-%m-%d}",
                f"{r.end:%Y-%m-%d}",
                f"{r.filed:%Y-%m-%d}",
                as_int(r.p30),
                as_int(r.p60),
                as_int(r.p61),
                as_int(r.avg),
                as_int(r.late),
                as_int(r.short_term),
                as_int(r.long_term),
                as_int(r.max_term),
                dep[0] if dep else 0,
                small[0] if small else 0,
                int(newer.get(r.number, 0)),
                as_int(round(r.by_value30, 0)),
                as_int(round(r.by_value60, 0)),
            ]
        )

    either = sum(1 for row in rows if (row[14] or row[15]) and pd.Timestamp(row[4]) >= cutoff)
    slow = recent[recent.plan > 30]
    valued = recent[recent.by_value30.notna()]
    value_plan = [planning_day(a, b - a) for a, b in zip(valued.by_value30, valued.by_value60)]
    stats = {
        "companies": len(latest),
        "recent": len(recent),
        "recent_since": f"{cutoff:%Y-%m-%d}",
        "plan_share": {str(k): int(v) for k, v in recent.plan.value_counts().sort_index().items()},
        "slow": len(slow),
        "slow_max_term_30": int((slow[["max_term", "long_term", "short_term"]].max(axis=1) <= 30).sum()),
        "slow_max_term_known": int(slow.max_term.notna().sum()),
        "newer_unused": len(newer),
        "value_known": len(valued),
        "value_later": int((value_plan > valued.plan).sum()),
        "value_earlier": int((value_plan < valued.plan).sum()),
        "quote_deposit": deposit_hits,
        "quote_small": small_hits,
        "quote_either": either,
    }
    fields = "name number report start end filed p30 p60 p61 avg late shortTerm longTerm maxTerm deposit small newer value30 value60".split()
    out = {
        "source": source,
        "excluded": excluded,
        "used": len(df),
        "stats": stats,
        "examples": {"clean": SHAW, "deposit": LEONARDO, "ninety": ninety, "thirty": thirty},
        "exampleRules": {"ninety": ninety_rule, "thirty": thirty_rule},
        "fields": fields,
        "rows": rows,
    }
    PUBLIC.mkdir(parents=True, exist_ok=True)
    # The four example companies ship inside the bundle so the first screen never waits for the full file.
    chosen = {k: next(row for row in rows if row[1] == n) for k, n in out["examples"].items()}
    examples = {"downloaded": source["downloaded"], "fields": fields, "rules": out["exampleRules"], "rows": chosen}
    (ROOT / "app" / "src" / "examples.json").write_text(json.dumps(examples, ensure_ascii=False, indent=1))
    target = PUBLIC / "companies.json"
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(json.dumps({k: out[k] for k in ("source", "excluded", "used", "stats", "examples", "exampleRules")}, indent=1))
    print("bytes", target.stat().st_size)
    print("missing in recent filings (%):", (recent[["avg", "late", "short_term", "long_term", "max_term"]].isna().mean() * 100).round(1).to_dict())
    for number in out["examples"].values():
        print(next(row for row in rows if row[1] == number))

    if "--sample-quotes" in sys.argv:
        n = int(sys.argv[sys.argv.index("--sample-quotes") + 1])
        seed = int(sys.argv[sys.argv.index("--seed") + 1]) if "--seed" in sys.argv else 20261223
        picks = random.Random(seed).sample(sorted(texts_for_check), n)
        lines = [f"{i + 1}\t{rid}\t{kind}\t{text}" for i, (rid, _, kind, text) in enumerate(picks)]
        (ROOT / ".cache" / "quotes.tsv").write_text("\n".join(lines) + "\n")
        every_deposit = [f"{rid}\t{text}" for rid, _, kind, text in sorted(texts_for_check) if kind == "deposit"]
        (ROOT / ".cache" / "deposit-quotes.tsv").write_text("\n".join(every_deposit) + "\n")


if __name__ == "__main__":
    main()
