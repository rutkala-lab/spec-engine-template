"""Works out the values of reference.json with SciPy and statsmodels, independent of the code in src/.

  npm run inputs && python tests/reference.py     (needs scipy and statsmodels, see "made_with" in the file)

By hand, when a method is added or changed; the tests only read the file.
"""

import itertools
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import scipy
import statsmodels
from scipy import stats
from statsmodels.tsa.exponential_smoothing.ets import ETSModel
from statsmodels.tsa.seasonal import STL, seasonal_decompose

here = Path(__file__).parent
given = json.loads((here / "inputs.json").read_text())


def line(x, y):
    f = stats.linregress(x, y)
    return {"slope": f.slope, "intercept": f.intercept, "r2": f.rvalue**2, "se": f.stderr, "p": f.pvalue}


def season(y, m):
    d = seasonal_decompose(np.array(y), model="additive", period=m)
    inside = ~np.isnan(d.trend)
    rest, swing = d.resid[inside], (np.array(y) - d.trend)[inside]
    strength = max(0.0, 1 - rest.var(ddof=1) / swing.var(ddof=1))
    return {"seasonal": list(d.seasonal[:m]), "trend": list(d.trend[inside]), "strength": strength}


def smoothing(y, m, h):
    """Damped additive smoothing over the same grid of weights and from the same first state, by statsmodels."""
    y = np.array(y)
    if m > 1:
        slope = (y[m : 2 * m].mean() - y[:m].mean()) / m
        line = y[:m].mean() + slope * (np.arange(m) - (m - 1) / 2)
        level, rest, first = line[-1], y[m:], y[:m] - line
    else:
        level, slope, rest, first = y[0], y[1] - y[0], y[1:], None
    # statsmodels has its own model for a slope that is not damped; its formula for the damped one divides by 1 - phi.
    models = {
        damped: ETSModel(
            pd.Series(rest), error="add", trend="add", damped_trend=damped, seasonal="add" if m > 1 else None,
            seasonal_periods=m if m > 1 else None, initialization_method="known", initial_level=level,
            initial_trend=slope, initial_seasonal=first,
        )
        for damped in (True, False)
    }
    best = None
    grid = itertools.product(
        [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9], [0.01, 0.05, 0.1, 0.2, 0.4],
        [0.05, 0.1, 0.2, 0.4] if m > 1 else [None], [0.85, 0.95, 1.0],
    )
    for alpha, beta, gamma, phi in grid:
        weights = [alpha, alpha * beta] + ([gamma] if m > 1 else []) + ([phi] if phi < 1 else [])
        fit = models[phi < 1].smooth(weights)
        sse = float(np.sum(np.asarray(fit.resid) ** 2))
        if best is None or sse < best[0]:
            best = (sse, fit)
    sse, fit = best
    ahead = fit.get_prediction(start=len(rest), end=len(rest) + h - 1)
    sigma = math.sqrt(sse / (len(rest) - 3))
    spread = np.sqrt(np.asarray(ahead.forecast_variance) / fit.scale) * sigma
    return {"mean": list(np.asarray(ahead.predicted_mean)), "sd": list(spread), "sigma": sigma}


out = {"made_with": f"SciPy {scipy.__version__}, statsmodels {statsmodels.__version__}, Python {sys.version.split()[0]}"}
out["t"] = [[t, df, 2 * stats.t.sf(abs(t), df)] for t in (0.1, 0.7, 1.5, 2.228, 5, 12) for df in (1, 2, 5, 10, 33, 200, 5000)]
out["series"] = {}
for name, s in given["series"].items():
    y, m = s["y"], s["m"]
    one = {"sd": float(np.std(y, ddof=1)), "quantiles": [float(np.quantile(y, q)) for q in (0.1, 0.25, 0.5, 0.9)]}
    one["line"] = line(range(len(y)), y)
    if min(y) > 0:
        one["log"] = line(range(len(y)), np.log(y))
    if m > 1:
        one["season"] = season(y, m)
    if m > 1 and len(y) >= 3 * m:
        f = STL(np.array(y), period=m, seasonal_deg=0, robust=True).fit()
        one["stl"] = {"trend": list(f.trend), "seasonal": list(f.seasonal), "weights": list(f.weights)}
    one["smoothing"] = smoothing(y, m, m if m > 1 else 3) if name in given["smoothed"] else None
    out["series"][name] = one
out["pairs"] = []
for a, b in given["pairs"]:
    x, y = given["series"][a]["y"], given["series"][b]["y"]
    n = min(len(x), len(y))
    r = stats.pearsonr(x[:n], y[:n])
    out["pairs"].append({"a": a, "b": b, "r": r.statistic})
panel = np.array(given["panel"])
start, growth = np.log(panel[:, 0]), np.log(panel[:, -1] / panel[:, 0]) / 10
out["regions"] = {
    "variation": list(stats.variation(panel, axis=0)), "spread": list(panel.std(axis=0)), "line": line(start, growth),
}
(here / "reference.json").write_text(json.dumps(out, indent=1) + "\n")
