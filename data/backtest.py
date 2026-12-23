"""Did a company's last filing say anything about its next one?

Compares five ways of choosing a planning day on the same pairs of consecutive filings
and writes app/public/backtest.json. Claims and thresholds were fixed in the plan before measuring.
"""

import json

import numpy as np

from common import PUBLIC, add_planning_day, clean, load_raw

SEED, ROUNDS = 20261223, 2000


def round_up(term):
    return 30 if term <= 30 else 60 if term <= 60 else 90


def judge(p, q):
    """Shares over every pair: enough, short, cannot tell (the 61+ band has no upper limit)."""
    unknown = (p == 90) & (q == 90)
    short = p < q
    enough = ~unknown & ~short
    known = q < 90
    return {
        "enough": float(enough.mean() * 100),
        "short": float(short.mean() * 100),
        "unknown": float(unknown.mean() * 100),
        "extraDays": float(np.maximum(0, p[known] - q[known]).mean()),
    }


def pairs_for(df, threshold):
    add_planning_day(df, threshold)
    nxt = df.groupby("number").plan.shift(-1)
    pairs = df.assign(next_plan=nxt, term=df.long_term.fillna(df.short_term))
    pairs = pairs[pairs.next_plan.notna() & pairs.term.notna()].copy()
    pairs["next_plan"] = pairs.next_plan.astype(int)
    return pairs


def lift(pairs):
    """P(next = 30 | last = 30) - P(next = 30 | last > 30), with a company-level bootstrap interval."""
    last30, next30 = (pairs.plan == 30).to_numpy(), (pairs.next_plan == 30).to_numpy()
    _, company = np.unique(pairs.number.to_numpy(), return_inverse=True)
    n = company.max() + 1
    cells = np.stack(
        [np.bincount(company, mask, n) for mask in (last30 & next30, last30, ~last30 & next30, ~last30)], axis=1
    )

    def diff(t):
        return (t[..., 0] / t[..., 1] - t[..., 2] / t[..., 3]) * 100

    rng = np.random.default_rng(SEED)
    boot = np.array([diff(np.bincount(rng.integers(0, n, n), minlength=n) @ cells) for _ in range(ROUNDS)])
    total = cells.sum(axis=0)
    low, high = np.percentile(boot, [2.5, 97.5])
    return {
        "after30": float(total[0] / total[1] * 100),
        "afterOther": float(total[2] / total[3] * 100),
        "diff": float(diff(total)),
        "low": float(low),
        "high": float(high),
        "companies": int(n),
    }


def verdict(low):
    return "useful" if low > 10 else "weak" if low > 0 else "none"


def analyse(pairs):
    q = pairs.next_plan.to_numpy()
    last = pairs.plan.to_numpy()
    methods = {
        "last": last,
        "all30": np.full(len(q), 30),
        "all60": np.full(len(q), 60),
        "all90": np.full(len(q), 90),
        "stated": pairs.term.map(round_up).to_numpy(),
    }
    by_day = {}
    for day in (30, 60, 90):
        mask = last == day
        by_day[str(day)] = {"pairs": int(mask.sum()), **judge(last[mask], q[mask])}
        by_day[str(day)]["next"] = {str(k): float((q[mask] == k).mean() * 100) for k in (30, 60, 90)}
    return {"pairs": len(q), "methods": {k: judge(v, q) for k, v in methods.items()}, "byDay": by_day}


def main():
    raw, source = load_raw()
    df, excluded = clean(raw)
    df = df.sort_values(["number", "end", "filed", "report"])

    pairs = pairs_for(df, 80)
    main_result = analyse(pairs)
    stat = lift(pairs)
    recent = pairs[pairs.end >= "2024-01-01"]
    out = {
        "source": source,
        "excluded": excluded,
        "threshold": 80,
        **main_result,
        "lift": stat,
        "verdict": verdict(stat["low"]),
        "caution": [int(d) for d in ("30", "60") if main_result["byDay"][d]["enough"] < 80],
        "sensitivity": {},
        "recent": {"since": "2024-01-01", **analyse(recent), "lift": lift(recent)},
        "byRegime": {},
    }
    for regime, group in pairs.groupby("regime"):
        out["byRegime"][regime] = {"pairs": len(group), "last": judge(group.plan.to_numpy(), group.next_plan.to_numpy())}
    for threshold in (70, 90):
        other = pairs_for(df, threshold)
        s = lift(other)
        out["sensitivity"][str(threshold)] = {
            "last": judge(other.plan.to_numpy(), other.next_plan.to_numpy()),
            "lift": s,
            "verdict": verdict(s["low"]),
        }
    text = json.dumps(out, indent=1, default=float)
    (PUBLIC / "backtest.json").write_text(text)
    print(text)


if __name__ == "__main__":
    main()
