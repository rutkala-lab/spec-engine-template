"""The rules of ../RULES.md in Python, written apart from src/, and the test cases they give.

  python cases/make.py          compares the stored answers with these functions and with SciPy and statsmodels
  python cases/make.py write    writes the cases anew, by hand, when a rule changes

Needs numpy, scipy and statsmodels. A product that writes the rules itself needs only the two kinds of data files.
"""

import csv
import json
import math
import sys
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from scipy import stats
from scipy.linalg import toeplitz
from statsmodels.tsa.seasonal import seasonal_decompose
from statsmodels.tsa.stattools import acf

HERE = Path(__file__).parent
STILL = 1e-10


def flat(x):
    return max(x) - min(x) <= STILL * max(abs(max(x)), abs(min(x)))


def correlation(a, b):
    pairs = [(x, y) if x is not None and y is not None else (np.nan, np.nan) for x, y in zip(a, b)]
    x, y = np.array(pairs, dtype=float).reshape(-1, 2).T
    there = ~np.isnan(x)
    n = int(there.sum())
    if n < 4 or flat(x[there]) or flat(y[there]):
        return None
    r = float(stats.pearsonr(x[there], y[there]).statistic)
    last = len(x) - 1
    # acf(): how much a series resembles itself k periods later; a place without a pair counts for nothing.
    ra, rb = (acf(s, nlags=last, adjusted=False, fft=False, missing="conservative") for s in (x, y))
    couples = np.array([(there[: len(there) - k] & there[k:]).sum() for k in range(last + 1)])
    share = 1 + 2 * float((couples[1:] / n * ra[1:] * rb[1:]).sum())
    independent = n / share if share > 1 else float(n)
    if independent <= 2:
        return {"r": r, "n": n, "independent": independent, "p": 1.0}
    t = math.inf if abs(r) >= 1 - 1e-15 else abs(r) * math.sqrt((independent - 2) / (1 - r * r))
    return {"r": r, "n": n, "independent": independent, "p": float(2 * stats.t.sf(t, independent - 2))}


def change(x, lag):
    return [None if i < lag or x[i] is None or x[i - lag] is None else x[i] - x[i - lag] for i in range(len(x))]


def direction(v, m):
    v, n, t = np.array(v, dtype=float), len(v), np.arange(len(v))
    columns = [t, np.ones(n)] + [t % m == j for j in range(m - 1) if m > 1 and n >= 2 * m]
    x = np.column_stack(columns).astype(float)
    if n < x.shape[1] + 3:
        return {"slope": 0.0, "p": 1.0, "carryOver": 1.0}
    e = sm.OLS(v, x).fit().resid
    likely = min(1, max(-0.99, (n * (e[1:] @ e[:-1]) / (e[:-1] @ e[:-1]) + 2) / (n - 4)))
    carry = likely + 2 * math.sqrt((1 - likely**2) / n)
    if n < 15 or carry > 1 - (1 + 12 / n) / math.sqrt(n):
        carry = 1.0
        fit = sm.OLS(np.diff(v), np.delete(np.diff(x, axis=0), 1, axis=1)).fit()
        reach = next(k for k in range(1, n) if k**3 >= n - 1)
        likeness = [
            (fit.resid[j:] @ fit.resid[: n - 1 - j]) / (fit.resid @ fit.resid) for j in range(reach + 1)
        ]
        widen = max(1.0, 1 + 2 * sum((1 - j / (reach + 1)) * likeness[j] for j in range(1, reach + 1)))
    else:
        # Errors that carry over by a fixed share, given to generalised least squares as a table of likenesses.
        fit, widen = sm.GLS(v, x, sigma=toeplitz(carry ** np.arange(n))).fit(), 1.0
    slope, error = float(fit.params[0]), float(fit.bse[0]) * math.sqrt(widen)
    return {"slope": slope, "p": float(2 * stats.t.sf(abs(slope / error), fit.df_resid)), "carryOver": float(carry)}


def trend(y, m, level):
    log = level and min(y) > 0
    v = np.log(y) if log else np.array(y, dtype=float)
    if flat(y):
        return {"kind": "log" if log else "linear", "perYear": 0.0, "r2": 0.0, "p": 1.0, "carryOver": 1.0}
    f = stats.linregress(np.arange(len(v)), v)
    d = direction(v, m)
    year = math.exp(f.slope * m) - 1 if log else f.slope * m
    return {"kind": "log" if log else "linear", "perYear": float(year), "r2": float(f.rvalue**2), "p": 1.0 if d["slope"] * f.slope < 0 else d["p"], "carryOver": d["carryOver"]}


def strength(y, m):
    d = seasonal_decompose(np.array(y, dtype=float), model="additive", period=m)
    inside = ~np.isnan(d.trend)
    around = (np.array(y) - d.trend)[inside]
    if around.std(ddof=1) <= STILL * np.abs(y).max():
        return 0.0
    return float(max(0.0, 1 - d.resid[inside].var(ddof=1) / around.var(ddof=1)))


def inputs():
    dice = np.random.default_rng(2026)

    def noise(n):
        return [round(float(v), 2) for v in dice.normal(size=n)]

    def walk(n):
        return [round(100 + float(v), 1) for v in np.cumsum(dice.normal(size=n))]

    def carried(n, share):
        out = [float(dice.normal())]
        for v in dice.normal(size=n - 1):
            out.append(share * out[-1] + float(v))
        return [round(v, 2) for v in out]

    one, two = walk(120), walk(120)
    base, other = noise(40), noise(40)
    linked = [round(0.8 * v + 0.6 * w, 2) for v, w in zip(base, other)]
    hole = [None if i in (7, 8, 20) else v for i, v in enumerate(linked)]
    late = [0.0, 0.0, *(round(v + 0.3 * w, 2) for v, w in zip(base[:-2], other[2:]))]
    line = [round(100 + 0.1 * i, 1) for i in range(40)]
    wave = [round(100 + 10 * math.sin(i * math.pi / 6), 2) for i in range(48)]
    c, t, s = [], [], []
    c.append(["unrelated noise", base, other])
    c.append(["linked, neighbours do not resemble each other", base, linked])
    c.append(["linked the other way round", base, [-v for v in linked]])
    c.append(["periods without a value keep their place", base, hole])
    c.append(["two unrelated walks, change against a year ago", change(one, 12), change(two, 12)])
    c.append(["two unrelated walks, levels", one, two])
    c.append(["two straight lines are worth few pairs", line, [2 * v + (i % 2) for i, v in enumerate(line)]])
    c.append(["a series that never changes", base, [5.75] * 40])
    c.append(["equal but for rounding", base, change(line, 12)])
    c.append(["three pairs are too few", [1, 2, 3], [2, 1, 3]])
    c.append(["four pairs", [1, 2, 3, 5], [2, 1, 3, 4]])
    t.append(["flat rate", [5.75] * 24, 12, False])
    t.append(["flat level", [5.75] * 24, 12, True])
    t.append(["flat level, other rounding", [0.1] * 37, 12, True])
    t.append(["flat at zero", [0.0] * 12, 4, True])
    t.append(["rising level", [round(5000 * 1.005**i + 40 * v, 2) for i, v in enumerate(noise(48))], 12, True])
    t.append(["falling rate", [round(9 - 0.1 * i + 0.3 * v, 2) for i, v in enumerate(noise(32))], 4, False])
    t.append(["noise", noise(30), 1, False])
    t.append(["a line in noise", [round(0.1 * i + v, 2) for i, v in enumerate(noise(60))], 12, False])
    t.append(["a walk, monthly", walk(120), 12, False])
    t.append(["a walk, quarterly", walk(48), 4, False])
    t.append(["a walk that drifts", [round(v + 0.5 * i, 1) for i, v in enumerate(walk(96))], 12, True])
    t.append(["half is carried over", carried(120, 0.5), 12, False])
    t.append(["nine tenths are carried over", carried(120, 0.9), 12, False])
    t.append(["a season and a line", [round(50 + 0.2 * i + 9 * math.sin(i * math.pi / 6) + v, 2) for i, v in enumerate(noise(72))], 12, True])
    t.append(["eight years", [round(10 + i + 0.5 * v, 2) for i, v in enumerate(noise(8))], 1, True])
    t.append(["shorter than two years", [round(10 + i + v, 2) for i, v in enumerate(noise(20))], 12, False])
    s.append(["flat", [5.75] * 36, 12])
    s.append(["straight line", line, 12])
    s.append(["clear season", wave, 12])
    s.append(["noise", noise(48), 12])
    return {
        "correlation": [{"name": n, "a": a, "b": b} for n, a, b in c],
        "crossCorrelation": [{"name": "b follows a by 2 periods", "a": base, "b": late, "maxLag": 4}],
        "trend": [{"name": n, "y": y, "m": m, "asLevel": level} for n, y, m, level in t],
        "seasonStrength": [{"name": n, "y": y, "m": m} for n, y, m in s],
    }


def answers(cases):
    for q in cases["correlation"]:
        q["expect"] = correlation(q["a"], q["b"])
    for q in cases["crossCorrelation"]:
        lags = range(-q["maxLag"], q["maxLag"] + 1)
        b = q["b"]
        q["expect"] = [
            {"lag": k, **correlation(q["a"], [b[i + k] if 0 <= i + k < len(b) else None for i in range(len(q["a"]))])}
            for k in lags
        ]
    for q in cases["trend"]:
        q["expect"] = trend(q["y"], q["m"], q["asLevel"])
    for q in cases["seasonStrength"]:
        q["expect"] = strength(q["y"], q["m"])
    return cases


def same(a, b):
    if isinstance(a, dict):
        return a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    if isinstance(a, float) or isinstance(b, float):
        return math.isclose(a, b, rel_tol=1e-6, abs_tol=1e-9)
    return a == b


def unrelated(rows):
    out = []
    for i in range(0, len(rows), 2):
        c = correlation(change(rows[i], 12), change(rows[i + 1], 12))
        plain = 2 * stats.t.sf(abs(c["r"]) * math.sqrt((c["n"] - 2) / (1 - c["r"] ** 2)), c["n"] - 2)
        out.append([i // 2 + 1, c["r"], c["independent"], c["p"], float(plain)])
    return out


def main():
    data, wanted = HERE / "unrelated-monthly.csv", HERE / "unrelated-monthly.expected.csv"
    if "write" in sys.argv:
        steps = np.random.default_rng(7).normal(size=(400, 120)) * 10
        rows = (1000 + np.cumsum(steps, axis=1)).round().astype(int).tolist()
        data.write_text("".join(",".join(map(str, r)) + "\n" for r in rows))
        lines = [",".join([str(r[0]), *(f"{v:.10g}" for v in r[1:])]) for r in unrelated(rows)]
        wanted.write_text("pair,r,independent,p,p_without_the_rule\n" + "\n".join(lines) + "\n")
        (HERE / "cases.json").write_text(json.dumps(answers(inputs()), indent=1) + "\n")
    stored = json.loads((HERE / "cases.json").read_text())
    faults = []
    for kind, group in answers(json.loads(json.dumps(stored))).items():
        for now, was in zip(group, stored[kind]):
            if not same(now["expect"], was["expect"]):
                faults.append(f"{kind}: {now['name']}: {now['expect']}, stored {was['expect']}")
    rows = [[int(v) for v in r] for r in csv.reader(data.open())]
    was = [[float(v) for v in r] for r in list(csv.reader(wanted.open()))[1:]]
    now = unrelated(rows)
    faults += [f"unrelated pair {n[0]}" for n, w in zip(now, was, strict=True) if not same([float(v) for v in n], w)]
    print("\n".join(faults) or "all cases hold")
    for name, col in (("with the rule", 3), ("without it", 4)):
        print(f"{name}: {sum(r[col] < 0.05 for r in now)} of {len(now)} unrelated pairs have p below 0.05")
    return bool(faults)


if __name__ == "__main__":
    sys.exit(main())
