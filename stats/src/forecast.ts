// Forecast: exponential smoothing against the naive benchmark.

import { mean } from "./basics";
import { direction } from "./direction";

export type Forecast = {
  method: "smoothing" | "naive";
  /** Point forecasts for horizons 1..h. */
  mean: number[];
  /** Standard deviation of the forecast error at each horizon, wider for a short series that carries over. */
  sd: number[];
  /** The 80% range: 1.2816 times the uncertainty on both sides, within the limits. */
  low: number[];
  high: number[];
  /** One-step in-sample residual standard deviation. */
  sigma: number;
};

/** What the values can't pass, such as 0 for an amount or 100 for a share in per cent. */
export type Limits = { min?: number; max?: number };

type Plain = Omit<Forecast, "low" | "high">;
type Params = { alpha: number; beta: number; gamma: number; phi: number };

/** Additive damped-trend smoothing (Holt; Holt-Winters when m > 1): fitted one-step errors and the final state. */
function smooth(y: number[], m: number, p: Params) {
  const seasonalOn = m > 1;
  let level: number;
  let slope: number;
  const season: number[] = [];
  let start: number;
  if (seasonalOn) {
    const first = mean(y.slice(0, m));
    const second = mean(y.slice(m, 2 * m));
    slope = (second - first) / m;
    // The growth within the first year is growth, not season: the season starts from the line through that year.
    const line = (i: number) => first + slope * (i - (m - 1) / 2);
    level = line(m - 1);
    for (let i = 0; i < m; i++) season.push(y[i]! - line(i));
    start = m;
  } else {
    level = y[0]!;
    slope = y[1]! - y[0]!;
    start = 1;
  }
  let sse = 0;
  let count = 0;
  for (let t = start; t < y.length; t++) {
    const s = seasonalOn ? season[t - m]! : 0;
    const pred = level + p.phi * slope + s;
    const e = y[t]! - pred;
    sse += e * e;
    count++;
    const prev = level;
    level = prev + p.phi * slope + p.alpha * e;
    slope = p.phi * slope + p.alpha * p.beta * e;
    if (seasonalOn) season.push(s + p.gamma * e);
  }
  return { level, slope, season, sse, count };
}

function smoothingForecast(y: number[], m: number, h: number): Plain | null {
  const seasonalOn = m > 1;
  if (y.length < (seasonalOn ? 2 * m + 2 : 6)) return null;
  let best: { p: Params; fit: ReturnType<typeof smooth> } | null = null;
  for (const alpha of [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9])
    for (const beta of [0.01, 0.05, 0.1, 0.2, 0.4])
      for (const gamma of seasonalOn ? [0.05, 0.1, 0.2, 0.4] : [0])
        for (const phi of [0.85, 0.95, 1]) {
          const p = { alpha, beta, gamma, phi };
          const fit = smooth(y, m, p);
          if (!best || fit.sse < best.fit.sse) best = { p, fit };
        }
  if (!best) return null;
  const { p, fit } = best;
  const sigma = Math.sqrt(fit.sse / Math.max(1, fit.count - 3));
  const out: number[] = [];
  const sds: number[] = [];
  let damp = 0;
  let acc = 0;
  for (let k = 1; k <= h; k++) {
    damp += p.phi ** k;
    const s = seasonalOn ? fit.season[fit.season.length - m + ((k - 1) % m)]! : 0;
    out.push(fit.level + damp * fit.slope + s);
    // Forecast variance of the additive damped model: σ² (1 + Σ c_j²), j = 1..k−1.
    sds.push(sigma * Math.sqrt(1 + acc));
    let dj = 0;
    for (let i = 1; i <= k; i++) dj += p.phi ** i;
    const c = p.alpha + p.alpha * p.beta * dj + (seasonalOn && k % m === 0 ? p.gamma : 0);
    acc += c * c;
  }
  return { method: "smoothing", mean: out, sd: sds, sigma };
}

/** Seasonal naive: the same period a season earlier (m = 1: the last value). */
function naiveForecast(y: number[], m: number, h: number): Plain | null {
  if (y.length < m + 2) return null;
  const errs = y.slice(m).map((v, i) => v - y[i]!);
  const sigma = Math.sqrt(errs.reduce((a, e) => a + e * e, 0) / errs.length);
  const out: number[] = [];
  const sds: number[] = [];
  for (let k = 1; k <= h; k++) {
    out.push(y[y.length - m + ((k - 1) % m)]!);
    sds.push(sigma * Math.sqrt(Math.floor((k - 1) / m) + 1));
  }
  return { method: "naive", mean: out, sd: sds, sigma };
}

export type Backtest = {
  /** Mean absolute error of each method over the test forecasts. */
  mae: { smoothing: number | null; naive: number | null };
  /** Mean absolute percentage error of the chosen method; null when the series is not strictly positive. */
  mape: number | null;
  /** Number of test forecasts (origins × horizons). */
  tests: number;
};

/**
 * Forecast h periods ahead. Two methods compete on the series' own past (rolling origin: forecast from an earlier
 * point, compare with what happened): exponential smoothing and the naive "same as a season ago". The one with the
 * smaller error is used, so a model is never preferred to common sense without earning it.
 *
 * `limits`: forecast and range stay within them. A limit that the series itself has passed is not one, and is ignored.
 */
export function forecast(y: number[], m: number, h: number, limits: Limits = {}): { forecast: Forecast; backtest: Backtest } | null {
  // Too little history for any honest forecast: two seasons, or eight points without a season.
  if (y.length < (m > 1 ? 2 * m : 8)) return null;
  const min = limits.min !== undefined && y.every((v) => v >= limits.min!) ? limits.min : -Infinity;
  const max = limits.max !== undefined && y.every((v) => v <= limits.max!) ? limits.max : Infinity;
  const within = (v: number) => Math.min(max, Math.max(min, v));
  // Room for testing on the past: what is left after the shortest history smoothing needs.
  const room = y.length - Math.max(2 * m + 2, 6);
  const hb = Math.min(h, Math.max(0, room));
  const origins = hb > 0 ? Math.min(8, room - hb + 1) : 0;
  const err = { smoothing: [] as number[], naive: [] as number[] };
  const pct: Record<"smoothing" | "naive", number[]> = { smoothing: [], naive: [] };
  const positive = y.every((v) => v > 0);
  for (let o = 0; o < origins; o++) {
    const cut = y.length - hb - o;
    const past = y.slice(0, cut);
    const actual = y.slice(cut, cut + hb);
    for (const [name, f] of [
      ["smoothing", smoothingForecast(past, m, hb)],
      ["naive", naiveForecast(past, m, hb)],
    ] as const) {
      if (!f) continue;
      actual.forEach((a, i) => {
        err[name].push(Math.abs(a - within(f.mean[i]!)));
        if (positive) pct[name].push(Math.abs((a - within(f.mean[i]!)) / a) * 100);
      });
    }
  }
  const mae = { smoothing: err.smoothing.length ? mean(err.smoothing) : null, naive: err.naive.length ? mean(err.naive) : null };
  const s = smoothingForecast(y, m, h);
  const nv = naiveForecast(y, m, h);
  // Smoothing has to beat the naive method on the past to be used; untested or tied, the simpler one stays.
  const useSmoothing = s && (!nv || (mae.smoothing !== null && mae.naive !== null && mae.smoothing < mae.naive));
  // The past of a short series shows too little of how far a series that carries over can wander.
  const wider = 1 + ((0.7 * m + 2) / y.length) * Math.max(0, direction(y, m).carryOver) ** 2;
  // A range that lies beyond a limit as a whole would be cut to one point, "0 for certain". Then the smoothing has run on
  // too far, and the values of a year ago, which are within the limits, are the better guess.
  const beyond = s?.mean.some((v, i) => v + 1.2816 * wider * s.sd[i]! <= min || v - 1.2816 * wider * s.sd[i]! >= max);
  const chosen = useSmoothing && !(beyond && nv) ? s : (nv ?? s);
  if (!chosen) return null;
  const sd = chosen.sd.map((v) => v * wider);
  const which = chosen.method;
  return {
    forecast: {
      ...chosen,
      mean: chosen.mean.map(within),
      sd,
      low: chosen.mean.map((v, i) => within(v - 1.2816 * sd[i]!)),
      high: chosen.mean.map((v, i) => within(v + 1.2816 * sd[i]!)),
    },
    backtest: { mae, mape: positive && pct[which].length ? mean(pct[which]) : null, tests: err[which].length },
  };
}
