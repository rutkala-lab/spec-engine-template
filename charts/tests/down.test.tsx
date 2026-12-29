// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Chart, buildScene } from "../src/Chart";
import { CHART_SAMPLES } from "../src/samples";
import { EXTRA_VARIANT_SAMPLES, VARIANT_SAMPLES } from "../src/samples";
import type { ChartProps, ChartSample, DownStep, MarkKey } from "../src/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const YEARS: ChartProps = {
  type: "columns",
  lang: "en",
  ariaLabel: "Growth",
  width: 640,
  unit: { symbol: "%", isRate: true, decimals: 1 },
  series: [
    {
      id: "gdp",
      label: "GDP",
      points: [
        { x: "2023", y: 1 },
        { x: "2024", y: 2 },
        { x: "2025", y: 3 },
      ],
    },
  ],
};

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (p: ChartProps) => act(() => root.render(<Chart {...p} />));
const svg = () => host.querySelector<SVGSVGElement>("svg.zc-plot")!;
const items = () => [...host.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
const spoken = () => host.querySelector("[aria-live]")!.textContent;
/** A key as the browser sends it: Enter also presses the button that has the focus, unless the page forbids it. */
const key = (k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    const on = document.activeElement as HTMLElement;
    const go = on.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
    if (go && k === "Enter" && on.tagName === "BUTTON") on.click();
  });
const clickAt = (x: number, y = 100) =>
  act(() => void svg().dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y })));
const press = (el: Element) => act(() => void el.dispatchEvent(new Event("pointerdown", { bubbles: true })));
const focus = () => act(() => svg().focus());

const setup = (labels = ["By quarter"], only?: string) => {
  const go = vi.fn();
  const down = (mark: MarkKey): DownStep[] => (only && mark.x !== only ? [] : labels.map((label) => ({ label, go })));
  show({ ...YEARS, down });
  return go;
};

describe("one level down", () => {
  it("by keyboard: 2025, Enter, Enter takes the step once and the focus is back on the chart", () => {
    const go = setup();
    focus();
    expect(spoken()).toBe("2025: GDP 3.0%. Enter: By quarter");
    key("Enter");
    expect(document.activeElement).toBe(items()[0]);
    key("Enter");
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith("2025", { x: "2025" });
    expect(items()).toHaveLength(0);
    expect(document.activeElement).toBe(svg());
  });

  it("a held Enter opens the menu and takes no step", () => {
    const go = setup();
    focus();
    key("Enter");
    key("Enter", { repeat: true });
    expect(go).not.toHaveBeenCalled();
    expect(items()).toHaveLength(1);
  });

  it("arrows, Home and End move in the menu, Escape goes back to the same mark", () => {
    const go = setup(["By quarter", "By voivodeship", "By age"]);
    focus();
    key("ArrowLeft");
    key("Enter");
    const at = () => document.activeElement?.textContent;
    key("ArrowDown");
    expect(at()).toBe("By voivodeship");
    key("End");
    expect(at()).toBe("By age");
    key("ArrowDown");
    expect(at()).toBe("By quarter");
    key("ArrowUp");
    expect(at()).toBe("By age");
    key("Home");
    expect(at()).toBe("By quarter");
    key("Escape");
    expect(items()).toHaveLength(0);
    expect(document.activeElement).toBe(svg());
    expect(spoken()).toContain("2024");
    expect(go).not.toHaveBeenCalled();
  });

  it("by click or touch: the mark under the finger opens, the same mark again closes", () => {
    const go = setup();
    const x = buildScene(YEARS, 640).stops[0]!.x;
    clickAt(x);
    expect(host.querySelector(".zc-tip")!.textContent).toContain("2023");
    clickAt(x);
    expect(items()).toHaveLength(0);
    clickAt(x);
    act(() => items()[0]!.click());
    expect(go).toHaveBeenCalledWith("2023", { x: "2023" });
    expect(host.querySelector(".zc-tip")).toBeNull();
  });

  it("a press outside closes the menu, the pointer over other marks does not move it", () => {
    setup();
    const [a, , b] = buildScene(YEARS, 640).stops;
    clickAt(a!.x);
    act(() => void svg().dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: b!.x, clientY: 100 })));
    expect(host.querySelector(".zc-tip")!.textContent).toContain("2023");
    press(items()[0]!);
    expect(items()).toHaveLength(1);
    press(document.body);
    expect(items()).toHaveLength(0);
  });

  it("a mark without steps only shows its value, and closes an open menu", () => {
    setup(["By quarter"], "2025");
    const [a, , c] = buildScene(YEARS, 640).stops;
    clickAt(c!.x);
    expect(items()).toHaveLength(1);
    clickAt(a!.x);
    expect(items()).toHaveLength(0);
    expect(host.querySelector(".zc-tip")!.textContent).toBe("2023GDP1.0%");
  });

  it("a chart without steps is as before", () => {
    show(YEARS);
    focus();
    expect(spoken()).toBe("2025: GDP 3.0%");
    key("Enter");
    clickAt(buildScene(YEARS, 640).stops[0]!.x);
    expect(items()).toHaveLength(0);
    expect(host.querySelector(".zc-tip")!.textContent).toBe("2023GDP1.0%");
    expect(svg().getAttribute("class")).toBe("zc-plot");
  });
});

describe("every mark says what it stands for", () => {
  const all: Record<string, ChartSample> = { ...CHART_SAMPLES, ...VARIANT_SAMPLES, ...EXTRA_VARIANT_SAMPLES };
  /** Computed marks, which stand for nothing in the data. */
  const computed: Record<string, number> = { waterfall: 1, bridge: 2, pie: 1, waffle: 1 };
  for (const [id, s] of Object.entries(all))
    it(id, () => {
      const xs = new Set(s.series.flatMap((q) => q.points.flatMap((p) => [p.x, ...p.x.split(/[>|]/)])));
      for (const c of s.categories ?? []) xs.add(c.group ?? c.key);
      const ids = new Set(s.series.map((q) => q.id));
      const { stops } = buildScene(s, 640);
      expect(stops.filter((q) => !q.at).length).toBeLessThanOrEqual(computed[s.type] ?? 0);
      for (const { at, title } of stops) {
        if (!at) continue;
        expect(at.x ?? at.series, title).toBeTruthy();
        if (at.series) expect(ids.has(at.series), `${title}: ${at.series}`).toBe(true);
      }
      const known = stops.filter((q) => q.at?.x && xs.has(q.at.x)).length;
      const withX = stops.filter((q) => q.at?.x).length;
      // Months and regions without a value have a mark too.
      if (!["heatmap", "choropleth", "tile-map", "symbol-map"].includes(s.type)) expect(known).toBe(withX);
      else if (withX) expect(known).toBeGreaterThan(0);
    });
});
