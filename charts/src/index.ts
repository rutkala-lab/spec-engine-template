// Everything a product needs to draw charts. The samples are a separate entry (samples.ts), so that a page with charts
// does not carry them; a map is loaded only by who imports it (maps/).
export { Chart, DEFAULT_WIDTH, PHONE_WIDTH, buildScene } from "./Chart";
export { boxStats } from "./draw/boxplot";
export { squarify } from "./draw/treemap";
export { CHART_FAMILY, FAMILY_INFO } from "./families";
export { fmtDiff, fmtNum, fmtSigned, fmtTick, fmtVal, periodLabel } from "./format";
export { Legend, legendItems } from "./legend";
export * from "./library";
export { regionKey, regionSeries, regionValues, type Region, type RegionMap } from "./regions";
export { PALETTE, seriesColor } from "./scene";
export { toTable } from "./table";
export * from "./types";
