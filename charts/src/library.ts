import { COMPARISONS } from "./catalogue/compare";
import { PARTS_AND_MAPS } from "./catalogue/parts";
import { TIME_AND_COLUMNS } from "./catalogue/time";
import type { ChartOptions, ChartType } from "./types";

export const CHART_STYLES = ["standard", "business", "scientific", "editorial"] as const;

export type ChartStyle = (typeof CHART_STYLES)[number];

/** What a chart answers (FT Visual Vocabulary). */
export const CHART_FUNCTIONS = [
  "time",
  "magnitude",
  "rank",
  "part",
  "distribution",
  "correlation",
  "deviation",
  "spatial",
  "flow",
] as const;

export type ChartFunction = (typeof CHART_FUNCTIONS)[number];

/** Groups of types in the picker. */
export const PICKER_GROUPS = ["compare", "time", "part", "distribution", "relation", "maps", "tables"] as const;

export type PickerGroup = (typeof PICKER_GROUPS)[number];

/** What a variant needs from the data beyond measures and dimensions (a variant without it is not available). */
export type VariantNeed =
  | "uncertainty"
  | "projection"
  | "flows"
  | "target"
  | "categories"
  | "hierarchy"
  | "regions"
  | "two-periods"
  | "previous-year"
  | "three-measures"
  | "additive";

export type ChartVariant = {
  /** "type.variant", stable: used in URLs, saved views and dashboard YAML. */
  id: string;
  type: TypeId;
  pl: string;
  en: string;
  chart: ChartType;
  opts?: ChartOptions;
  functions: ChartFunction[];
  styles: ChartStyle[];
  needs?: VariantNeed[];
  /** Data transform applied by the caller before drawing. */
  transform?: "index" | "share";
  usePl: string;
  useEn: string;
};

export type TypeId =
  | "line"
  | "column"
  | "bar"
  | "area"
  | "combo"
  | "scatter"
  | "bubble"
  | "dot"
  | "dumbbell"
  | "slope"
  | "bump"
  | "pyramid"
  | "histogram"
  | "boxplot"
  | "strip"
  | "fan"
  | "waterfall"
  | "pareto"
  | "bullet"
  | "pie"
  | "treemap"
  | "waffle"
  | "heatmap"
  | "choropleth"
  | "symbols"
  | "tiles"
  | "sankey"
  | "table"
  | "matrix"
  | "kpi"
  | "sparkline";

export type ChartTypeDef = { id: TypeId; pl: string; en: string; group: PickerGroup; core: boolean; variants: ChartVariant[] };

export const LIBRARY: ChartTypeDef[] = [...TIME_AND_COLUMNS, ...COMPARISONS, ...PARTS_AND_MAPS];

export const VARIANTS: ChartVariant[] = LIBRARY.flatMap((t) => t.variants);

export const VARIANT_BY_ID: Record<string, ChartVariant> = Object.fromEntries(VARIANTS.map((v) => [v.id, v]));

export const STYLE_INFO: Record<ChartStyle, { pl: string; en: string; notePl: string; noteEn: string }> = {
  standard: {
    pl: "Standard (statystyka publiczna)",
    en: "Standard (official statistics)",
    notePl: "Domyślny język wykresów: jeden wniosek na wykres, wytyczne ONS, Eurostatu i Our World in Data.",
    noteEn: "The default: one message per chart, ONS, Eurostat and Our World in Data guidance.",
  },
  business: {
    pl: "Biznesowy (IBCS)",
    en: "Business (IBCS)",
    notePl:
      "Notacja IBCS (Zebra BI to jej wdrożenie): AC wykonanie, PY rok poprzedni, PL plan, FC prognoza; odchylenia na wykresie; zielony i czerwony tylko dla ocenianych odchyleń.",
    noteEn:
      "IBCS notation (Zebra BI implements it): AC actual, PY previous year, PL plan, FC forecast; variances on the chart; green and red only for judged variances.",
  },
  scientific: {
    pl: "Naukowy",
    en: "Scientific",
    notePl: "Niepewność i rozkłady: przedziały ufności, wachlarze projekcji, rozrzut jednostek.",
    noteEn: "Uncertainty and distributions: confidence intervals, projection fans, the spread of units.",
  },
  editorial: {
    pl: "Redakcyjny (FT, The Economist)",
    en: "Editorial (FT, The Economist)",
    notePl: "Bohater i kontekst, bezpośrednie etykiety, rankingi i luki pokazane kropkami i nachyleniem.",
    noteEn: "Hero and context, direct labels, ranks and gaps told with dots and slopes.",
  },
};

export const FUNCTION_INFO: Record<ChartFunction, { pl: string; en: string }> = {
  time: { pl: "Zmiana w czasie", en: "Change over time" },
  magnitude: { pl: "Wielkość", en: "Magnitude" },
  rank: { pl: "Ranking", en: "Ranking" },
  part: { pl: "Część całości", en: "Part of a whole" },
  distribution: { pl: "Rozkład", en: "Distribution" },
  correlation: { pl: "Zależność", en: "Correlation" },
  deviation: { pl: "Odchylenie", en: "Deviation" },
  spatial: { pl: "Przestrzeń", en: "Spatial" },
  flow: { pl: "Przepływ", en: "Flow" },
};

export const GROUP_INFO: Record<PickerGroup, { pl: string; en: string }> = {
  compare: { pl: "Porównanie", en: "Comparison" },
  time: { pl: "Czas", en: "Time" },
  part: { pl: "Część całości", en: "Part of a whole" },
  distribution: { pl: "Rozkład", en: "Distribution" },
  relation: { pl: "Zależności i wzory", en: "Relationships and patterns" },
  maps: { pl: "Mapy", en: "Maps" },
  tables: { pl: "Tabele i karty", en: "Tables and cards" },
};

export const NEED_INFO: Record<VariantNeed, { pl: string; en: string }> = {
  uncertainty: { pl: "Wymaga przedziałów ufności, których ta miara nie ma.", en: "Needs confidence intervals, which this measure lacks." },
  projection: {
    pl: "Wymaga projekcji lub prognozy, której ta miara nie ma.",
    en: "Needs a projection or forecast, which this measure lacks.",
  },
  flows: { pl: "Wymaga danych o przepływach (skąd → dokąd).", en: "Needs flow data (from → to)." },
  target: { pl: "Wymaga celu dla tej miary.", en: "Needs a target for this measure." },
  regions: { pl: "Wymaga danych dla regionów mapy.", en: "Needs data for the regions of a map." },
  "two-periods": { pl: "Wymaga co najmniej dwóch okresów.", en: "Needs at least two periods." },
  "previous-year": { pl: "Wymaga co najmniej dwóch lat danych.", en: "Needs at least two years of data." },
  categories: {
    pl: "Wymaga miary z kategoriami (typów), a nie wartości liczbowych.",
    en: "Needs a measure of categories (types), not numbers.",
  },
  hierarchy: {
    pl: "Wymaga podziału z grupami (np. sekcje i działy PKD).",
    en: "Needs a breakdown with groups (e.g. NACE sections and divisions).",
  },
  "three-measures": { pl: "Wybierz co najmniej trzy miary.", en: "Choose at least three measures." },
  additive: {
    pl: "Wymaga miary, której części się sumują (liczby, kwoty), nie średniej, stopy ani udziału.",
    en: "Needs a measure whose parts add up (counts, amounts), not an average, rate or share.",
  },
};
