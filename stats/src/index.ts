// Statistics for time series and regions: pure functions on arrays of numbers, no dates, no screens, no dependencies.
// Every method is a textbook one that can be explained in one paragraph and checked by hand in a spreadsheet.
export { change, comparable, flat, mean, quantile, sd, variance } from "./basics";
export { beforeAfter, type BeforeAfter } from "./before-after";
export { betaConvergence, dispersion, type BetaConvergence } from "./convergence";
export { correlation, crossCorrelation, type Correlation } from "./correlation";
export { direction, type Direction } from "./direction";
export { forecast, type Backtest, type Forecast, type Limits } from "./forecast";
export { changeParts, constantPrices, gini, scenario, similar, yearlyRate, type Pair } from "./measures";
export { decompose, type Decomposition } from "./season";
export { stl, type Stl } from "./stl";
export { tPValue } from "./student";
export { ols, trend, type Fit, type Trend } from "./trend";
