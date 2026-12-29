"""The rules of ../RULES.md in Python, written apart from src/, and the test cases they give.

  python cases/make.py          compares the stored answers with these functions and with SciPy and statsmodels
  python cases/make.py write    writes the cases anew, by hand, when a rule changes

Needs numpy, scipy and statsmodels. A product that writes the rules itself needs only the two kinds of data files.
"""

import csv
import json
import math
import sys
from itertools import product
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from scipy import stats
from statsmodels.tsa.seasonal import seasonal_decompose
from statsmodels.tsa.stattools import acf

HERE = Path(__file__).parent
STILL = 1e-10


def flat(x):
    return max(x) - min(x) <= STILL * max(abs(max(x)), abs(min(x)))


def link(x, y, taken):
    """r and p of two arrays with nan where there is no pair; `taken`: figures taken out before, besides the mean."""
    there = ~np.isnan(x)
    n = int(there.sum())
    r = float(stats.pearsonr(x[there], y[there]).statistic)
    last = len(x) - 1
    # acf(): how much a series resembles itself k periods later; a place without a pair counts for nothing.
    ra, rb = (acf(s, nlags=last, adjusted=False, fft=False, missing="conservative") for s in (x, y))
    couples = np.array([(there[: len(there) - k] & there[k:]).sum() for k in range(last + 1)])
    share = 1 + 2 * float((couples[1:] / n * ra[1:] * rb[1:]).sum())
    independent = n / share if share > 1 else float(n)
    free = independent * (1 - taken / n) - 2
    if free <= 0:
        return {"r": r, "independent": independent, "p": 1.0}
    t = math.inf if abs(r) >= 1 - 1e-15 else abs(r) * math.sqrt(free / (1 - r * r))
    return {"r": r, "independent": independent, "p": float(2 * stats.t.sf(t, free))}


def steps(x):
    """Steps from value to value for each period between them, less a curve of the second degree; None if smooth."""
    at = np.flatnonzero(~np.isnan(x))
    step = np.diff(x[at]) / np.diff(at)
    left = step - np.polynomial.Polynomial.fit(at[1:], step, 2)(at[1:])
    if np.abs(left).max() <= STILL * np.abs(x[at]).max():
        return None
    out = np.full(len(x), np.nan)
    out[at[1:]] = left
    return out


def correlation(a, b):
    pairs = [(x, y) if x is not None and y is not None else (np.nan, np.nan) for x, y in zip(a, b)]
    x, y = np.array(pairs, dtype=float).reshape(-1, 2).T
    there = ~np.isnan(x)
    n = int(there.sum())
    if n < 4 or flat(x[there]) or flat(y[there]):
        return None
    whole = link(x, y, 0)
    u, v = steps(x), steps(y)
    small = None if u is None or v is None else link(u, v, 2)
    p = max(whole["p"], small["p"]) if small and small["r"] * whole["r"] > 0 else 1.0
    return {"r": whole["r"], "n": n, "independent": whole["independent"], "p": p, "steps": small}


def change(x, lag):
    return [None if i < lag or x[i] is None or x[i - lag] is None else x[i] - x[i - lag] for i in range(len(x))]


def comparable(x, m, kind):
    if kind == "change":
        return x
    # A year earlier, period by period; nan marks a period without a value.
    now = np.array([np.nan if v is None else v for v in x], dtype=float)
    then = np.concatenate([np.full(m, np.nan), now[: len(now) - m]])
    out = now - then if kind == "rate" else 100 * (now / then - 1)
    return [None if np.isnan(v) else float(v) for v in out]


def design(at, m):
    """Place, ones and a column for each time of the year that has a value, but the last."""
    times = sorted({t % m for t in at})[:-1] if m > 1 and len(at) >= 2 * m else []
    return np.column_stack([at, np.ones(len(at)), *(at % m == j for j in times)]).astype(float)


def direction(y, m):
    at = np.array([t for t, v in enumerate(y) if v is not None])
    v, n, x = np.array([y[t] for t in at], dtype=float), len(at), design(at, m)
    if n < x.shape[1] + 3:
        return {"slope": 0.0, "p": 1.0, "carryOver": 1.0}
    e = sm.OLS(v, x).fit().resid
    near = np.flatnonzero(np.diff(at) == 1)
    seen = (e[near + 1] @ e[near]) / (e[near] @ e[near]) if np.abs(e).max() > STILL * np.abs(v).max() and e[near] @ e[near] > 0 else 1
    likely = min(1, max(-0.99, (n * seen + 2) / (n - 4)))
    carry = likely + 2 * math.sqrt((1 - likely**2) / n)
    if n < 15 or carry > 1 - (1 + 12 / n) / math.sqrt(n):
        carry = 1.0
        # The step over a gap of g periods is g steps of a walk: least squares weighed by 1/g.
        gap = np.diff(at)
        fit = sm.WLS(np.diff(v), np.delete(np.diff(x, axis=0), 1, axis=1), weights=1 / gap).fit()
        u = fit.resid / np.sqrt(gap)
        reach = next(k for k in range(1, n) if k**3 >= n - 1)
        likeness = [(u[j:] @ u[: n - 1 - j]) / (u @ u) if u @ u > 0 else 0 for j in range(reach + 1)]
        widen = max(1.0, 1 + 2 * sum((1 - j / (reach + 1)) * likeness[j] for j in range(1, reach + 1)))
    else:
        # Two values resemble each other by carry to the power of the periods between them.
        fit, widen = sm.GLS(v, x, sigma=carry ** np.abs(at[:, None] - at[None, :])).fit(), 1.0
    slope, error = float(fit.params[0]), float(fit.bse[0]) * math.sqrt(widen)
    p = 0.0 if error == 0 else float(2 * stats.t.sf(abs(slope / error), fit.df_resid))
    return {"slope": slope, "p": p, "carryOver": float(carry)}


def trend(y, m, level):
    at = np.array([t for t, v in enumerate(y) if v is not None])
    known = [y[t] for t in at]
    log = level and min(known) > 0
    if flat(known):
        return {"kind": "log" if log else "linear", "perPeriod": 0.0, "perYear": 0.0, "r2": 0.0, "p": 1.0, "carryOver": 1.0}
    v = np.log(known) if log else np.array(known, dtype=float)
    slope = float(sm.OLS(v, design(at, m)).fit().params[0])
    r2 = max(0.0, 1 - ((v - v.mean() - slope * (at - at.mean())) ** 2).sum() / ((v - v.mean()) ** 2).sum())
    d = direction([None if x is None else math.log(x) for x in y] if log else y, m)
    period, year = (math.exp(slope) - 1, math.exp(slope * m) - 1) if log else (slope, slope * m)
    return {
        "kind": "log" if log else "linear",
        "perPeriod": period,
        "perYear": year,
        "r2": float(r2),
        "p": 1.0 if d["slope"] * slope < 0 else d["p"],
        "carryOver": d["carryOver"],
    }


def smoothing(y, m, h):
    if len(y) < (2 * m + 2 if m > 1 else 6):
        return None
    y = np.array(y, dtype=float)
    if m > 1:
        first = y[:m].mean()
        slope0 = (y[m : 2 * m].mean() - first) / m
        line = first + slope0 * (np.arange(m) - (m - 1) / 2)
        level0, season0, begin = line[-1], y[:m] - line, m
    else:
        level0, slope0, season0, begin = y[0], y[1] - y[0], np.zeros(1), 1
    grid = product((0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9), (0.01, 0.05, 0.1, 0.2, 0.4), (0.05, 0.1, 0.2, 0.4) if m > 1 else (0,), (0.85, 0.95, 1))
    # All weights at once: one place in each array for each choice of weights.
    alpha, beta, gamma, phi = np.array(list(grid)).T
    level, slope, season = level0 + 0 * alpha, slope0 + 0 * alpha, [s + 0 * alpha for s in season0]
    sse = 0 * alpha
    for t in range(begin, len(y)):
        e = y[t] - level - phi * slope - season[t % m]
        sse = sse + e * e
        level = level + phi * slope + alpha * e
        slope = phi * slope + alpha * beta * e
        season[t % m] = season[t % m] + gamma * e
    i = int(np.argmin(sse))
    sigma = math.sqrt(sse[i] / max(1, len(y) - begin - 3))
    damp = np.cumsum(phi[i] ** np.arange(1, h + 1))
    ahead = [float(level[i] + damp[k] * slope[i] + season[(len(y) + k) % m][i]) for k in range(h)]
    c = [alpha[i] * (1 + beta[i] * damp[k]) + (gamma[i] if (k + 1) % m == 0 else 0) for k in range(h)]
    return {"method": "smoothing", "mean": ahead, "sd": [sigma * math.sqrt(1 + sum(x * x for x in c[:k])) for k in range(h)]}


def naive(y, m, h):
    if len(y) < m + 2:
        return None
    off = math.sqrt(np.mean((np.array(y[m:]) - np.array(y[:-m])) ** 2))
    return {"method": "naive", "mean": [float(y[len(y) - m + k % m]) for k in range(h)], "sd": [off * math.sqrt(k // m + 1) for k in range(h)]}


def forecast(y, m, h, least=None, most=None):
    n = len(y)
    if n < (2 * m if m > 1 else 8):
        return None
    # A limit that the series itself has passed is ignored.
    least = -np.inf if least is None or min(y) < least else least
    most = np.inf if most is None or max(y) > most else most
    room = n - max(2 * m + 2, 6)
    ahead = min(h, max(0, room))
    miss = {"smoothing": [], "naive": []}
    for o in range(min(8, room - ahead + 1) if ahead else 0):
        cut = n - ahead - o
        for f in (smoothing(y[:cut], m, ahead), naive(y[:cut], m, ahead)):
            if f:
                miss[f["method"]] += [abs(a - b) for a, b in zip(y[cut : cut + ahead], np.clip(f["mean"], least, most))]
    mae = {k: float(np.mean(v)) if v else None for k, v in miss.items()}
    better = None not in mae.values() and mae["smoothing"] < mae["naive"]
    wider = 1 + (0.7 * m + 2) / n * max(0, direction(y, m)["carryOver"]) ** 2
    chosen = smoothing(y, m, h) if better else naive(y, m, h)
    # A range that lies beyond a limit as a whole would be cut to one point.
    reach = 1.2816 * wider * np.array(chosen["sd"])
    if (np.array(chosen["mean"]) + reach <= least).any() or (np.array(chosen["mean"]) - reach >= most).any():
        chosen = naive(y, m, h)
    middle, sd = np.array(chosen["mean"]), wider * np.array(chosen["sd"])
    low, high, middle = (np.clip(v, least, most).tolist() for v in (middle - 1.2816 * sd, middle + 1.2816 * sd, middle))
    return {"method": chosen["method"], "mean": middle, "sd": sd.tolist(), "low": low, "high": high, "mae": mae}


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
    # A season that is high at the end: without taking it out, the series would seem to grow.
    swing = [3, 5, -2, -4, 1, 0, 6, -7, 2, -3, -5, 4]
    t.append(["60 months, 1 more each month, and a season", [100 + i + swing[i % 12] for i in range(60)], 12, False])
    t.append(["40 months, no growth, ends in the high season", [round(100 + 10 * math.sin((i - 1) * math.pi / 6) + 0.1 * v, 2) for i, v in enumerate(noise(40))], 12, True])
    holes = lambda y, *out: [None if i in out else v for i, v in enumerate(y)]
    t.append(["a line with gaps keeps its pace", holes([2.0 * i + (i % 3) for i in range(30)], 5, 6, 7, 8, 20), 1, False])
    t.append(["a walk with gaps", holes(walk(80), 0, 10, 11, 12, 40, 79), 12, False])
    t.append(["half is carried over, with gaps", holes([round(100 + v, 2) for v in carried(120, 0.5)], *range(30, 42), 77), 12, True])
    t.append(["every August is empty", holes([round(50 + swing[i % 12] + 0.3 * i + v, 2) for i, v in enumerate(noise(60))], *range(7, 60, 12)), 12, True])
    t.append(["four values are too few to say", holes([1.0, 2.0, 3.0, 4.5, 5.0], 2), 1, False])
    # Jobs follow growth in the same year. Changing the growth once more would show a link that is not there.
    growth = [round(3 + v, 1) for v in carried(25, 0.5)]
    jobs = [1000.0]
    for g, v in zip(growth[1:], noise(24)):
        jobs.append(round(jobs[-1] * (1 + (0.6 * (g - 3) + 0.3 * v) / 100), 2))
    k = [
        ["an amount: per cent", jobs, 1, "level"],
        ["a rate: the difference", [round(9 - 0.1 * i, 1) for i in range(20)], 4, "rate"],
        ["already a change against a year ago: as it is", growth, 1, "change"],
        ["a period without a value", [100.0, 110.0, None, 120.0, 126.0], 1, "level"],
    ]
    c.append(["growth, already a change, and the change of jobs", growth, comparable(jobs, 1, "level")])
    # Both grow, and that alone is no link. A dice of their own, so that the cases above keep their numbers.
    own = np.random.default_rng(186)

    def bumps(n, size):
        return [float(v) for v in own.normal(size=n) * size]

    def yearly(y):
        return comparable(y, 12, "level")

    up, up2 = ([round(100 * (1 + rise * i / 119) * (1 + v), 2) for i, v in enumerate(bumps(120, 0.005))] for rise in (1, 1.3))
    slow, slow2 = ([round(100 * (2 - math.exp(-fast * i / 60)) * (1 + v), 2) for i, v in enumerate(bumps(60, 0.005))] for fast in (1.5, 2))
    c.append(["two unrelated amounts on straight lines, in per cent", yearly(up), yearly(up2)])
    c.append(["two unrelated amounts that both slow down, in per cent", yearly(slow), yearly(slow2)])
    c.append(["an amount on a straight line and a rate that falls ever slower", yearly(up), comparable([round(3 + 9 * math.exp(-2 * i / 119) + v, 2) for i, v in enumerate(bumps(120, 0.05))], 12, "rate")])
    shared, walks = np.cumsum(bumps(120, 0.01)), [np.cumsum(bumps(120, 0.006)) for _ in range(2)]
    both = [[round(100 * (1 + rise * i / 119) * math.exp(shared[i] + w[i]), 2) for i in range(120)] for rise, w in zip((1, 1.3), walks)]
    c.append(["two linked amounts that both grow, in per cent", yearly(both[0]), yearly(both[1])])
    c.append(["two exact straight lines say nothing", [float(i) for i in range(30)], [5 - 2.0 * i for i in range(30)]])
    third = lambda y: [v if i % 3 == 0 else None for i, v in enumerate(y)]
    c.append(["a value every third month", third(yearly(both[0])), third(yearly(both[1]))])
    c.append(["five pairs are too few for the steps", [1, 2, 3, 5, 4], [2, 1, 3, 4, 5]])
    f = [
        ["a line and a season go on", [100 + i + swing[i % 12] for i in range(48)], 12, 12],
        ["noise and a season", [round(50 + swing[i % 12] + v, 2) for i, v in enumerate(noise(60))], 12, 12],
        ["a walk, 36 months", walk(36), 12, 12],
        ["a walk, 48 months, three years ahead", walk(48), 12, 36],
        ["quarters", [round(20 + 0.3 * i + 3 * (i % 4 == 3) + v, 2) for i, v in enumerate(noise(24))], 4, 4],
        ["ten years", [round(10 + i + 0.5 * v, 2) for i, v in enumerate(noise(10))], 1, 3],
        ["exactly two years", walk(24), 12, 12],
        ["never changes", [5.75] * 36, 12, 3],
        ["23 months are too few", walk(23), 12, 12],
        ["falls towards zero, which it can't pass", [round(max(0.1, 6 - 0.55 * i + 0.3 * v), 2) for i, v in enumerate(noise(11))], 1, 3, 0],
        ["a share close to 100", [round(min(100, 90 + 0.8 * i + 0.5 * v), 1) for i, v in enumerate(noise(12))], 1, 3, 0, 100],
        ["a steady fall that would run on far below zero", [9.0, 8.0, 6.9, 6.0, 4.8, 3.9, 3.0, 2.1, 1.2, 0.4], 1, 3, 0],
        ["a limit that the series has passed is ignored", [round(v, 2) for v in carried(20, 0.5)], 1, 3, 0],
    ]
    s.append(["flat", [5.75] * 36, 12])
    s.append(["straight line", line, 12])
    s.append(["clear season", wave, 12])
    s.append(["noise", noise(48), 12])
    return {
        "correlation": [{"name": n, "a": a, "b": b} for n, a, b in c],
        "comparable": [{"name": n, "y": y, "m": m, "kind": kind} for n, y, m, kind in k],
        "crossCorrelation": [
            {"name": "growth and jobs move together", "a": growth, "b": comparable(jobs, 1, "level"), "maxLag": 2},
            {"name": "b follows a by 2 periods", "a": base, "b": late, "maxLag": 4},
            {"name": "14 pairs are too few to name a lead", "a": base[:16], "b": late[:16], "maxLag": 4},
            {"name": "nothing leads", "a": base, "b": other, "maxLag": 4},
        ],
        "trend": [{"name": n, "y": y, "m": m, "asLevel": level} for n, y, m, level in t],
        "forecast": [dict(zip(("name", "y", "m", "h", "min", "max"), q)) for q in f],
        "seasonStrength": [{"name": n, "y": y, "m": m} for n, y, m in s],
    }


def answers(cases):
    for q in cases["comparable"]:
        q["expect"] = comparable(q["y"], q["m"], q["kind"])
    for q in cases["correlation"]:
        q["expect"] = correlation(q["a"], q["b"])
    for q in cases["crossCorrelation"]:
        lags = range(-q["maxLag"], q["maxLag"] + 1)
        b = q["b"]
        q["expect"] = [
            {"lag": k, **correlation(q["a"], [b[i + k] if 0 <= i + k < len(b) else None for i in range(len(q["a"]))])}
            for k in lags
        ]
        best = max(q["expect"], key=lambda c: abs(c["r"]))
        q["leads"] = best["lag"] if best["lag"] and best["n"] >= 15 and best["p"] * len(lags) < 0.05 else None
    for q in cases["trend"]:
        q["expect"] = trend(q["y"], q["m"], q["asLevel"])
    for q in cases["forecast"]:
        q["expect"] = forecast(q["y"], q["m"], q["h"], q.get("min"), q.get("max"))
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
        out.append([i // 2 + 1, c["r"], c["independent"], c["p"], c["steps"]["p"], float(plain)])
    return out


def main():
    data, wanted = HERE / "unrelated-monthly.csv", HERE / "unrelated-monthly.expected.csv"
    if "write" in sys.argv:
        steps = np.random.default_rng(7).normal(size=(400, 120)) * 10
        rows = (1000 + np.cumsum(steps, axis=1)).round().astype(int).tolist()
        data.write_text("".join(",".join(map(str, r)) + "\n" for r in rows))
        lines = [",".join([str(r[0]), *(f"{v:.10g}" for v in r[1:])]) for r in unrelated(rows)]
        wanted.write_text("pair,r,independent,p,p_of_the_steps,p_without_the_rule\n" + "\n".join(lines) + "\n")
        (HERE / "cases.json").write_text(json.dumps(answers(inputs()), indent=1) + "\n")
    stored = json.loads((HERE / "cases.json").read_text())
    faults = []
    for kind, group in answers(json.loads(json.dumps(stored))).items():
        for now, was in zip(group, stored[kind]):
            if not same(now["expect"], was["expect"]) or now.get("leads") != was.get("leads"):
                faults.append(f"{kind}: {now['name']}: {now['expect']}, stored {was['expect']}")
    rows = [[int(v) for v in r] for r in csv.reader(data.open())]
    was = [[float(v) for v in r] for r in list(csv.reader(wanted.open()))[1:]]
    now = unrelated(rows)
    faults += [f"unrelated pair {n[0]}" for n, w in zip(now, was, strict=True) if not same([float(v) for v in n], w)]
    print("\n".join(faults) or "all cases hold")
    for name, col in (("with the rule", 3), ("without it", 5)):
        print(f"{name}: {sum(r[col] < 0.05 for r in now)} of {len(now)} unrelated pairs have p below 0.05")
    return bool(faults)


if __name__ == "__main__":
    sys.exit(main())
