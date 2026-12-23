#!/usr/bin/env python3
"""SmallAsk 계산 엔진 독립 검산 (SPEC.md '계산 규칙' 1~11, 표 3, 3-1, 4, 5, 6).

app/ 폴더의 JS 엔진 코드는 읽지 않는다. SPEC만 근거로 작성했다.

실행:
  python3 data/check_engine.py --self   # 기대값 시험만
  python3 data/check_engine.py          # 기대값 시험 + node JS 엔진 비교
"""
from __future__ import annotations

import json
import os
import random
import shutil
import subprocess
import sys

TERMS = (7, 14, 21, 30, 45, 60)


def ceil_div(a: int, b: int) -> int:
    return -(-a // b)


def week_of(day: int) -> int:
    """d일째 입금 = ceil(d/7)주 차. 0일째 = 0주 차."""
    return ceil_div(day, 7) if day > 0 else 0


def solve(c: dict) -> dict:
    valuePence = c["valuePence"]
    cashPence = c["cashPence"]
    floorPence = c["floorPence"]
    upfrontPence = c["upfrontPence"]
    weeks = c["weeks"]
    weeklyPence = c["weeklyPence"]
    netPence = c["netPence"]
    termDays = c["termDays"]
    planningDay = c["planningDay"]
    lagDays = c["lagDays"]
    waitWeeks = c["waitWeeks"]
    maxDepositPct = c["maxDepositPct"]

    D = weeks * 7
    slip = max(0, planningDay - termDays)  # 밀림: 기한을 줄여도 그대로
    origDay = D + lagDays + termDays + slip  # 원래 조건 지급일 (계획일 기준)
    origDay0 = D + lagDays + termDays        # 원래 조건 지급일 (밀림 0)

    def exp_cum(w: int) -> int:
        """1~w주 차 지출 합: 착수비(1주 차), 납품 중 비용(1~weeks주), 순유출(매주)."""
        if w <= 0:
            return 0
        return upfrontPence + weeklyPence * min(w, weeks) + netPence * w

    def min_weekly_low(start: int, pays: list, horizon: int) -> int:
        """pays: (지급 주, 금액). w주 차 최저 = 시작현금 + (w-1)주 차까지 입금
        - w주 차까지 지출 (보수적). 0주 차 최저 = 시작 현금(선금 들어오기 직전)."""
        by_week: dict[int, int] = {}
        for wk, amt in pays:
            by_week[wk] = by_week.get(wk, 0) + amt
        best = start
        s = 0
        for w in range(1, horizon + 1):
            s += by_week.get(w - 1, 0)
            bal = start + s - exp_cum(w)
            if bal < best:
                best = bal
        return best

    def orig_low(horizon: int) -> int:
        best = cashPence
        for w in range(1, horizon + 1):
            bal = cashPence - exp_cum(w)
            if bal < best:
                best = bal
        return best

    horizonP = week_of(origDay)
    horizon0 = week_of(origDay0)
    lowPence = orig_low(horizonP)
    gapPence = max(0, floorPence - lowPence)
    onTimeGapPence = max(0, floorPence - orig_low(horizon0))

    def eval_option(pct: int, n: int, newTerm: int) -> dict:
        dep = valuePence * pct // 100
        W = waitWeeks if pct >= 1 else 0  # 선금 대기는 선금 1% 이상만
        start = cashPence - netPence * W
        pays = []  # (지급일, 금액)
        if dep:
            pays.append((0, dep))  # 선금: 0일째, 청구 지연·밀림 없음
        rest = valuePence - dep
        base = rest // n
        for i in range(1, n + 1):
            amt = base + (rest - base * n if i == n else 0)
            bill = ceil_div(D * i, n) + lagDays
            pay = bill + newTerm + slip
            pays.append((pay, amt))
        pay_weeks = [(week_of(p), a) for p, a in pays]
        low = min_weekly_low(start, pay_weeks, horizonP)
        gap = max(0, floorPence - low)
        cost = sum(a * (origDay - p) for p, a in pays)
        before = sum(a for p, a in pays if (p - slip) < D)  # 밀림 없는 새 기한
        changes = (1 if pct > 0 else 0) + (1 if n > 1 else 0) + (1 if newTerm < termDays else 0)
        return {
            "depositPct": pct,
            "splits": n,
            "termDays": newTerm,
            "costUnits": cost,
            "shortfallPence": gap,
            "lowPence": low,
            "beforeDeliveryPence": before,
            "_changes": changes,
        }

    terms = [termDays] + [t for t in TERMS if t < termDays]
    pctMax = min(maxDepositPct, 100)
    opts = [
        eval_option(pct, n, t)
        for pct in range(0, pctMax + 1)
        for n in (1, 2, 3, 4)
        for t in terms
    ]
    feasible = [o for o in opts if o["shortfallPence"] == 0]

    def pick(pool: list, deposit_free_only: bool = False) -> dict:
        # 규칙 10: 가능한 조합이 없으면 부족액이 가장 작은 조합들 안에서 규칙 9
        if not pool:
            base = [o for o in opts
                    if (o["depositPct"] == 0 if deposit_free_only else True)]
            minGap0 = min(o["shortfallPence"] for o in base)
            pool = [o for o in base if o["shortfallPence"] == minGap0]
        minGap = min(o["shortfallPence"] for o in pool)
        pool = [o for o in pool if o["shortfallPence"] == minGap]
        # 규칙 9 근소 차이: 100*비용 <= 102*최소비용
        minCost = min(o["costUnits"] for o in pool)
        pool = [o for o in pool if 100 * o["costUnits"] <= 102 * minCost]
        # ① 바꾸는 조건 수 ② 비용 ③ 선금 비율 ④ 분할 횟수 ⑤ 새 기한이 긴 것
        pool.sort(key=lambda o: (o["_changes"], o["costUnits"], o["depositPct"],
                                 o["splits"], -o["termDays"]))
        return pool[0]

    def pub(o: dict) -> dict:
        return {k: v for k, v in o.items() if not k.startswith("_")}

    if gapPence == 0:
        a = b = None
    else:
        a = pub(pick(feasible))
        b = pub(pick([o for o in feasible if o["depositPct"] == 0], True))
    return {
        "gapPence": gapPence,
        "onTimeGapPence": onTimeGapPence,
        "lowPence": lowPence,
        "a": a,
        "b": b,
    }

# ---------------------------------------------------------------------------
# 기대값 (SPEC 표 3, 3-1, 4, 5, 6 에서 상수로 옮김). 고급 입력 기본값:
# lagDays 0, waitWeeks 1, maxDepositPct 30.
#
# 표 3-1/표 4/표 5의 "금액×일수"는 £ 단위(예: A 2,880×88 = 253,440 £·일),
# 비용 £ = 그 값×4%÷365. solve()의 costUnits는 펜스·일 정수이므로 기대값은
# £·일×100으로 적는다. 디자인 스튜디오 A "약 280,960"£·일은 £ 근사이고
# 펜스·일 정확값 = 192,000×102 + 202,666×28 + 202,666×14 + 202,668×0
# = 28,095,972(= £·일 280,959.72 → £30.79, 표의 "£30.79"와 일치)로 적는다.
# ---------------------------------------------------------------------------

# 표본 계약: 4주 웹사이트 재구축, £24,000 / 현금 £18,600 / 최소 £1,000 /
# 착수비 £6,000 / 주당 £1,500 / 순유출 £600 / 제안 기한 30일.
SAMPLE = {
    "valuePence": 2_400_000,
    "cashPence": 1_860_000,
    "floorPence": 100_000,
    "upfrontPence": 600_000,
    "weeks": 4,
    "weeklyPence": 150_000,
    "netPence": 60_000,
    "termDays": 30,
    "planningDay": 60,
    "lagDays": 0,
    "waitWeeks": 1,
    "maxDepositPct": 30,
}

# 디자인 스튜디오 (표 5 정상 3)
STUDIO = {
    "valuePence": 800_000,
    "cashPence": 500_000,
    "floorPence": 50_000,
    "upfrontPence": 100_000,
    "weeks": 6,
    "weeklyPence": 40_000,
    "netPence": 25_000,
    "termDays": 30,
    "planningDay": 60,
    "lagDays": 0,
    "waitWeeks": 1,
    "maxDepositPct": 30,
}

# 경계 4: £20,000 / 현금 £1,500 / 최소 £1,000 / 착수비·주당 £0 / 1주 /
# 순유출 £600 / 기한·계획일 30일. 대기 중 잔액 £900 → 어떤 안도 없음.
EDGE4 = {
    "valuePence": 2_000_000,
    "cashPence": 150_000,
    "floorPence": 100_000,
    "upfrontPence": 0,
    "weeks": 1,
    "weeklyPence": 0,
    "netPence": 60_000,
    "termDays": 30,
    "planningDay": 30,
    "lagDays": 0,
    "waitWeeks": 1,
    "maxDepositPct": 30,
}


def _ask(pct, splits, term, costPence, shortPence, lowPence, beforePence):
    return {
        "depositPct": pct,
        "splits": splits,
        "termDays": term,
        "costUnits": costPence,
        "shortfallPence": shortPence,
        "lowPence": lowPence,
        "beforeDeliveryPence": beforePence,
    }


# (라벨, 입력, 기대값). 기대값에서 없는 키는 대조하지 않는다.
# costPence는 표기 단위 환산: 표 3-1은 펜스·일, 표 5 정상 3은 £·일 근사(280,960)
# 이므로 펜스·일 28,095,972로 환산해 기대 (£30.79 = ×4%÷365).
EXPECTED = [
    # 표 5 정상 1: 표본, 계획일 60일 (표 3, 3-1, 4, 6과 동일 계약)
    ("정상 1 (표본, 계획일 60일)", SAMPLE, {
        "gapPence": 220_000,
        "onTimeGapPence": 0,
        "lowPence": -120_000,               # 표 3: 13주 차 −£1,200
        "a": _ask(12, 1, 30, 25_344_000, 0, 108_000, 288_000),  # 표 3-1 A, 표 6 £1,080
        "b": _ask(0, 3, 21, 43_200_000, 0, 120_000, 0),         # 표 3-1 B, 표 6 £1,200
    }),
    # 표 5 정상 2: 표본, 계획일 90일 → B 카드 "없음" + 가장 가까운 B(3회+7일):
    # "£1,000 남고 £84.16", "납품 완료 전 £16,000" = shortfall 100,000, before 1,600,000
    ("정상 2 (표본, 계획일 90일)", {**SAMPLE, "planningDay": 90}, {
        "gapPence": 460_000,
        "onTimeGapPence": 0,
        "lowPence": -360_000,               # 표 6: −£3,600
        "a": _ask(22, 1, 30, 62_304_000, 0, 108_000, 528_000),  # 표 4, 표 6 £1,080
        "b": _ask(0, 3, 7, 76_800_000, 100_000, 0, 1_600_000),  # £84.16
    }),
    # 표 5 정상 3: 디자인 스튜디오, 계획일 60일
    ("정상 3 (디자인 스튜디오, 계획일 60일)", STUDIO, {
        "gapPence": 265_000,
        "onTimeGapPence": 165_000,          # "약정대로도 £1,650 부족"
        "lowPence": -215_000,               # 표 6: −£2,150
        "a": _ask(24, 3, 30, 28_095_972, 0, 52_000, 192_000),  # £30.79, 표 6 £520
        # "B 없음: 4회+7일이면 £650 남고 £33.75" → closest = {0, 4, 7, 30,800,000}
        "b": _ask(0, 4, 7, 30_800_000, 65_000, -15_000, 600_000),
    }),
    # 표 5 경계 1: 계획일 30일, 현금 £18,400 → 9주 차 최저가 정확히 £1,000
    ("경계 1 (현금 £18,400)", {**SAMPLE, "planningDay": 30, "cashPence": 1_840_000}, {
        "gapPence": 0,
        "onTimeGapPence": 0,
        "lowPence": 100_000,
        "a": None,
        "b": None,
    }),
    # 표 5 경계 1: 현금 £18,399 → 부족액 £1 = 100펜스 (9주 차 최저 £999)
    ("경계 1 (현금 £18,399)", {**SAMPLE, "planningDay": 30, "cashPence": 1_839_900}, {
        "gapPence": 100,
        "lowPence": 99_900,
    }),
    # 표 5 경계 2: 선금 대기 0주 / 2주
    ("경계 2 (선금 대기 0주)", {**SAMPLE, "waitWeeks": 0}, {
        "a": _ask(10, 1, 30, 21_120_000, 0, 120_000, 240_000),  # £23.15
    }),
    ("경계 2 (선금 대기 2주)", {**SAMPLE, "waitWeeks": 2}, {
        "a": _ask(15, 1, 30, 31_680_000, 0, 120_000, 360_000),  # £34.72
    }),
    # 표 5 경계 3: 제안 기한 21일, 현금 £20,200
    ("경계 3 (기한 21일, 현금 £20,200)", {**SAMPLE, "termDays": 21, "cashPence": 2_020_000}, {
        "gapPence": 60_000,
        "onTimeGapPence": 0,
        "lowPence": 40_000,
        "a": _ask(5, 1, 21, 10_560_000, 0, 100_000, 120_000),  # £11.57
        "b": _ask(0, 1, 14, 16_800_000, 0, 100_000, 0),        # £18.41, 분할 적은 기한 14일
    }),
    # 표 5 경계 4: 어떤 안도 없음 → 부족액이 가장 작은 closest 안들
    ("경계 4 (대기 중 £900, 어떤 안도 없음)", EDGE4, {
        "gapPence": 310_000,
        "lowPence": -210_000,
        "a": _ask(18, 1, 30, 13_320_000, 10_000, 90_000, 360_000),  # £100 남고, £14.60
        "b": _ask(0, 1, 7, 46_000_000, 70_000, 30_000, 0),         # £700 남고, £50.41
    }),
    # 표 5 경계 5: 계약액 £24,000.55 → 선금 12% = £2,880.06 (내림)
    ("경계 5 (계약액 £24,000.55)", {**SAMPLE, "valuePence": 2_400_055}, {
        "gapPence": 220_000,
        "a": _ask(12, 1, 30, 25_344_528, 0, 108_006, 288_006),  # £27.77, 선금 £2,880.06
        "b": _ask(0, 3, 21, 43_200_981, 0, 120_000, 0),
    }),
]


def run_self() -> int:
    failures = 0
    for label, case, expected in EXPECTED:
        got = solve(case)
        diffs = []
        for key, want in expected.items():
            have = got[key]
            if key in ("a", "b"):
                if want is None:
                    if have is not None:
                        diffs.append(f"{key}: 기대 None, 계산 {have}")
                    continue
                if have is None:
                    diffs.append(f"{key}: 기대 {_ask_str(want)}, 계산 None")
                    continue
                for ak, av in want.items():
                    if have[ak] != av:
                        diffs.append(f"{key}.{ak}: 기대 {av}, 계산 {have[ak]}")
            elif have != want:
                diffs.append(f"{key}: 기대 {want}, 계산 {have}")
        if diffs:
            failures += 1
            print(f"[FAIL] {label}")
            for d in diffs:
                print(f"  - {d}")
        else:
            print(f"[ok] {label}")
    if failures:
        print(f"\n기대값 불일치 {failures}건")
        return 1
    print(f"\n표기 기댓값 {len(EXPECTED)}건 전부 일치")
    return 0


def _ask_str(a: dict) -> str:
    return (f"{a['depositPct']}%/{a['splits']}회/{a['termDays']}일/"
            f"cost={a['costUnits']}/short={a['shortfallPence']}/"
            f"low={a['lowPence']}/before={a['beforeDeliveryPence']}")

# ---------------------------------------------------------------------------
# 무작위 계약 생성 (seed 20261223) + JS 비교
# ---------------------------------------------------------------------------

# 표 5의 8건 (행당 대표 1건): 정상 1~3, 경계 1~5
TABLE5_ROWS = [0, 1, 2, 3, 5, 7, 8, 9]


def _gen_case(rng: random.Random) -> dict:
    value = rng.randint(50_000, 8_000_000)          # £500 ~ £80,000, 펜스 임의값
    weeks = rng.randint(1, 16)                      # 납품 1~16주
    upfront = rng.randint(0, value * 40 // 100)     # 착수비 0~계약액 40%
    floor = rng.randint(0, 300_000)                 # 최소 잔액 0 ~ £3,000
    # 총지출(착수비+주당비용×weeks+순유출×막주)이 계약액의 0.3~1.2배가 되게
    target = max(1, int(value * rng.uniform(0.3, 1.2)))
    rest = max(0, target - upfront)
    horizon = weeks + rng.randint(8, 16)            # 원래 조건의 마지막 입금주 추정
    weekly = max(0, int(rest * rng.uniform(0.4, 0.9) / weeks))
    net = max(0, (rest - weekly * weeks) // horizon)
    # 보유 현금: 공백(현금 충분)·해 있음·해 없음이 고르게 나오도록 3구간
    r = rng.random()
    if r < 0.40:
        cash = rng.randint(value * 3 // 4, value)   # 현금 넉넉 → 공백 후보
    elif r < 0.75:
        cash = rng.randint(value // 4, value // 2)  # 중간 → 해 있음 후보
    else:
        cash = rng.randint(0, value // 4)           # 현금 부족 → 해 없음 후보
    return {
        "valuePence": value,
        "cashPence": cash,
        "floorPence": floor,
        "upfrontPence": upfront,
        "weeks": weeks,
        "weeklyPence": weekly,
        "netPence": net,
        "termDays": rng.choice([7, 14, 21, 30, 45, 60, 90]),
        "planningDay": rng.choice([30, 60, 90]),
        "lagDays": rng.randint(0, 10),
        "waitWeeks": rng.randint(0, 2),
        "maxDepositPct": rng.choice([10, 20, 30, 50]),
    }


def _classify(c: dict) -> str:
    r = solve(c)
    if r["gapPence"] == 0:
        return "none"                      # 공백 없음
    # 해 없음 = 부족액 0인 조합이 하나도 없는 경우 (규칙 10: 가장 가까운 안)
    if r["a"] is None or r["a"]["shortfallPence"] > 0:
        return "no_solution"
    return "solvable"                      # 해 있음


def make_cases(n: int = 1000, seed: int = 20261223):
    """표 5의 8건 + 무작위 계약 n건. 반환: (cases, counts)"""
    rng = random.Random(seed)
    cases = []
    for i in TABLE5_ROWS:
        label, case, _ = EXPECTED[i]
        cases.append({**case, "_label": f"표5 {label}"})
    counts = {"none": 0, "no_solution": 0, "solvable": 0}
    # 표 5 8건의 분류도 함께 세되, 무작위 n건이 각 부류 ≥100이 되도록 보충
    extra = []
    for _ in range(n):
        extra.append(_gen_case(rng))
    # 분류
    pool = {"none": [], "no_solution": [], "solvable": []}
    for c in extra:
        pool[_classify(c)].append(c)
    # 각 부류가 100건 이상 나오도록 시드를 바꿔 보충한다
    while min(len(v) for v in pool.values()) < 100:
        c = _gen_case(rng)
        pool[_classify(c)].append(c)
    # 총 n건에 맞추되 각 부류는 최소 100건 유지: 큰 부류부터 잘라 낸다
    order = ("none", "no_solution", "solvable")
    take = {k: list(pool[k]) for k in order}
    total = sum(len(v) for v in take.values())
    while total > n:
        k = max(order, key=lambda k: len(take[k]))
        if len(take[k]) <= 100:
            break
        take[k].pop()
        total -= 1
    while total < n:
        c = _gen_case(rng)
        k = _classify(c)
        take[k].append(c)
        total += 1
    for k in order:
        for c in take[k]:
            cases.append(c)
            counts[k] += 1
    return cases, counts


def _node_bin() -> str:
    env = os.environ.get("NODE")
    if env:
        return env
    found = shutil.which("node")
    if found:
        return found
    fallback = os.path.expanduser("~/.nvm/versions/node/v24.22.1/bin/node")
    if os.path.exists(fallback):
        return fallback
    raise SystemExit("node 실행 파일을 찾을 수 없다 (NODE/PATH/~/.nvm/versions/node/v24.22.1/bin/node)")


def run_js_compare(cases) -> int:
    runner = os.path.join(os.path.dirname(os.path.abspath(__file__)), "run_engine.mjs")
    if not os.path.exists(runner):
        print(f"[skip] JS 비교 파일 없음: {runner}")
        return 0
    keys = ["gapPence", "onTimeGapPence", "lowPence", "a", "b"]
    stdin_data = json.dumps([
        {k: v for k, v in c.items() if k != "_label"} for c in cases
    ])
    proc = subprocess.run(
        [_node_bin(), runner],
        input=stdin_data, capture_output=True, text=True, timeout=600,
    )
    if proc.returncode != 0:
        print(f"[FAIL] run_engine.mjs 종료 코드 {proc.returncode}")
        if proc.stderr:
            print(proc.stderr.strip()[:2000])
        return 1
    try:
        outs = json.loads(proc.stdout)
    except json.JSONDecodeError:
        print("[FAIL] run_engine.mjs 표준출력이 JSON이 아니다")
        print(proc.stdout[:2000])
        return 1
    if len(outs) != len(cases):
        print(f"[FAIL] 출력 건수 불일치: 기대 {len(cases)}, 실제 {len(outs)}")
        return 1
    mismatches = 0
    shown = 0
    for c, out in zip(cases, outs):
        mine = solve(c)
        diffs = []
        for key in keys:
            wv, hv = mine[key], out.get(key)
            if isinstance(wv, dict) or isinstance(hv, dict):
                wv = wv or {}
                hv = hv or {}
                for ak in ("depositPct", "splits", "termDays", "costUnits",
                           "shortfallPence", "lowPence", "beforeDeliveryPence"):
                    if wv.get(ak) != hv.get(ak):
                        diffs.append(f"{key}.{ak}: Python {wv.get(ak)} / JS {hv.get(ak)}")
            elif wv != hv:
                diffs.append(f"{key}: Python {wv} / JS {hv}")
        if diffs:
            mismatches += 1
            if shown < 5:
                shown += 1
                label = c.get("_label", "?")
                print(f"[JS-MISMATCH] {label} ({json.dumps({k: v for k, v in c.items() if k != '_label'}, ensure_ascii=False)[:300]})")
                for d in diffs:
                    print(f"  - {d}")
    if mismatches:
        print(f"\nJS 비교: 불일치 {mismatches}건 (앞 5건 출력됨, 총 {len(cases)}건 비교)")
        return 1
    print(f"\nJS 비교: {len(cases)}건 전부 일치")
    return 0


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------

def main(argv) -> int:
    self_only = "--self" in argv[1:]
    print(f"기대값 검산: {len(EXPECTED)}건")
    rc = run_self()
    if self_only:
        return rc
    print("\n무작위 계약 생성 (seed 20261223, 표 5의 8건 + 1,000건)")
    cases, counts = make_cases(1000)
    print(f"분포: 공백(gap=0) {counts['none']}건 / "
          f"해 없음(후보 0) {counts['no_solution']}건 / "
          f"해 있음 {counts['solvable']}건  (표 5 포함 {len(cases)}건)")
    rc2 = run_js_compare(cases)
    return 1 if (rc or rc2) else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))