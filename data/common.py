"""Shared loading and cleaning rules for the UK payment practices export."""

import hashlib
import math
import re
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / ".cache" / "payment-practices.csv"
PUBLIC = ROOT / "app" / "public"
SOURCE_URL = "https://check-payment-practices.service.gov.uk/export/csv/"

RENAME = {
    "Report Id": "report",
    "Policy Regime": "regime",
    "Start date": "start",
    "End date": "end",
    "Filing date": "filed",
    "Company": "name",
    "Company number": "number",
    "Average time to pay": "avg",
    "% Invoices paid within 30 days": "p30",
    "% Invoices paid between 31 and 60 days": "p60",
    "% Invoices paid later than 60 days": "p61",
    "Total value invoices paid within 30 days": "value30",
    "Total value invoices paid between 31 and 60 days": "value60",
    "Total value invoices paid later than 60 days": "value61",
    "% Invoices not paid within agreed terms": "late",
    "Shortest (or only) standard payment period": "short_term",
    "Longest standard payment period": "long_term",
    "Maximum contractual payment period": "max_term",
    "Standard payment terms": "text_terms",
    "Maximum contractual payment period information": "text_max",
    "Other information payment terms": "text_other",
}
VALUES = ["value30", "value60", "value61"]
NUMERIC = ["avg", "p30", "p60", "p61", *VALUES, "late", "short_term", "long_term", "max_term"]
TEXT = ["text_terms", "text_max", "text_other"]


def load_raw():
    digest = hashlib.sha256(RAW.read_bytes()).hexdigest()
    raw = pd.read_csv(RAW, dtype=str, keep_default_na=False, usecols=list(RENAME)).rename(columns=RENAME)
    for col in NUMERIC:
        raw[col] = pd.to_numeric(raw[col], errors="coerce")
    for col in ("start", "end", "filed"):
        raw[col] = pd.to_datetime(raw[col], errors="coerce", format="%Y-%m-%d")
    raw["report"] = raw["report"].astype(int)
    downloaded = datetime.fromtimestamp(RAW.stat().st_mtime, timezone.utc)
    return raw, {
        "url": SOURCE_URL,
        "sha256": digest,
        "downloaded": downloaded.strftime("%Y-%m-%d"),
        "rows": len(raw),
    }


def clean(raw):
    """Apply the exclusion rules in SPEC order and count what each one removes."""
    counts = {}

    def drop(df, bad, label):
        counts[label] = int(bad.sum())
        return df[~bad]

    df = drop(raw, raw[["p30", "p60", "p61"]].isna().any(axis=1), "no payment figures")
    df = drop(df, ((df.p30 + df.p60 + df.p61) - 100).abs() > 2, "bands do not add up to 100% (±2)")
    bad_dates = df[["start", "end", "filed"]].isna().any(axis=1) | (df.start >= df.end) | (df.end > df.filed)
    df = drop(df, bad_dates, "impossible dates")
    # Lowest average the reported bands allow, giving each percentage half a point of rounding.
    floor = 31 * (df.p60 - 0.5).clip(lower=0) / 100 + 61 * (df.p61 - 0.5).clip(lower=0) / 100
    df = drop(df, df.avg < floor - 1, "average contradicts the bands")
    df = df.sort_values(["number", "start", "end", "filed", "report"])
    df = drop(df, df.duplicated(["number", "start", "end"], keep="last"), "duplicate period")
    return df, counts


def planning_day(p30, p60, threshold=80):
    if p30 >= threshold:
        return 30
    return 60 if p30 + p60 >= threshold else 90


def add_planning_day(df, threshold=80, column="plan"):
    df[column] = [planning_day(a, b, threshold) for a, b in zip(df.p30, df.p60)]
    return df


def add_value_shares(df):
    """Share of invoice value paid within 30 and within 60 days. Empty when the filing gives no usable amounts."""
    total = df[VALUES].sum(axis=1, skipna=False).where((df[VALUES] >= 0).all(axis=1))
    total = total.where(total > 0)
    df["by_value30"] = df.value30 / total * 100
    df["by_value60"] = (df.value30 + df.value60) / total * 100
    return df



DEPOSIT = re.compile(
    r"\b(advanced? payments?|payments? in advance|paid in advance|pay in advance|in advance of (?:supplier )?delivery"
    r"|(?<!agreed )up[- ]?front|pro[- ]?forma|pre-?pay(?:ment|ments|ing)?|deposits?|milestones?|stage(?:d)? payments?)\b",
    re.I,
)
SMALL = re.compile(
    r"\b(small(?:er)? (?:and medium(?:[- ]sized)? )?(?:suppliers?|business(?:es)?|compan(?:y|ies)|enterprises?)"
    r"|SMEs?|(?:fewer|less) than 50 (?:employees|staff|people))\b",
    re.I,
)
SPLIT = re.compile(r"(?<=[.!?;])\s+(?=[A-Z0-9“\"'(•\-])|\s*[\r\n]+\s*|\s+[•·]\s+")
QUOTE_LIMIT = 400


def sentences(text):
    return [s.strip(" •·\t-–") for s in SPLIT.split(text) if s.strip(" •·\t-–")]


def quote(texts, pattern):
    """First run of consecutive matching sentences, verbatim. Returns (quote, was_cut) or None."""
    for text in texts:
        run = []
        for s in sentences(text):
            # A line ending in ":" only makes sense with what follows; very short fragments say nothing alone.
            if (pattern.search(s) and len(s.split()) >= 5) or (run and run[-1].endswith(":")):
                run.append(s)
            elif run:
                break
        if run:
            joined = re.sub(r"\s+", " ", " ".join(run))
            if len(joined) <= QUOTE_LIMIT:
                return joined, False
            # Keep the window that holds the first match, cut on word boundaries.
            at = pattern.search(joined).start()
            begin = max(0, at - 160)
            piece = joined[begin : begin + QUOTE_LIMIT]
            if begin:
                piece = "… " + piece.split(" ", 1)[-1]
            if begin + QUOTE_LIMIT < len(joined):
                piece = piece.rsplit(" ", 1)[0] + " …"
            return piece, True
    return None


def as_int(value):
    return None if value is None or (isinstance(value, float) and math.isnan(value)) else int(value)
