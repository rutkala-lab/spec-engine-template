// One level down: the steps that a page offers for a mark, as a small menu under the values of that mark.

import { type FocusEvent, type KeyboardEvent, type RefObject, useEffect, useRef } from "react";
import { type Lang, textWidth } from "./format";
import type { ChartProps, DownStep, MarkKey } from "./types";

export const DOWN_HINT: Record<Lang, string> = { pl: "Naciśnij, aby zobaczyć więcej", en: "Press to see more" };

/** Height of one step, also in chart.css. */
const STEP_H = 44;

/** Steps of a mark; none for computed marks (a total, a folded rest) and for charts without `down`. */
export function stepsOf(p: Pick<ChartProps, "down">, at: MarkKey | undefined): DownStep[] {
  return at && p.down ? p.down(at) : [];
}

/** What a step is told: the period, category or region of the mark, else its series. */
export const keyOf = (at: MarkKey): string => at.x ?? at.series ?? "";

/** Room the menu needs beside the values: [width, height] in pixels. */
export const menuSize = (steps: DownStep[]): [number, number] => [
  Math.max(...steps.map((s) => textWidth(s.label, 13, 600))) + 44,
  steps.length * STEP_H + 9,
];

/** Press outside closes the menu; a press on the drawing is answered by the drawing itself. */
export function useCloseOutside(wrap: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const press = (e: Event) => {
      if (!(e.target instanceof Node && wrap.current?.contains(e.target))) latest.current();
    };
    document.addEventListener("pointerdown", press);
    return () => document.removeEventListener("pointerdown", press);
  }, [open, wrap]);
}

type MenuProps = {
  label: string;
  steps: DownStep[];
  onPick: (step: DownStep) => void;
  /** Escape: back to the mark. */
  onBack: () => void;
  /** The focus left the chart, for example with Tab. */
  onLeave: () => void;
};

export function DownMenu({ label, steps, onPick, onBack, onLeave }: MenuProps) {
  const box = useRef<HTMLDivElement>(null);
  const items = () => [...(box.current?.querySelectorAll("button") ?? [])];
  useEffect(() => {
    box.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [label]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to =
      e.key === "ArrowDown"
        ? (i + 1) % all.length
        : e.key === "ArrowUp"
          ? (i - 1 + all.length) % all.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? all.length - 1
              : -1;
    if (to >= 0) all[to]?.focus();
    else if (e.key === "Escape") onBack();
    // A key held down since the menu opened must not take the first step.
    else if (!((e.key === "Enter" || e.key === " ") && e.repeat)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (e.relatedTarget && !e.currentTarget.closest(".zc")?.contains(e.relatedTarget)) onLeave();
  };

  return (
    <div className="zc-down" role="menu" aria-label={label} ref={box} onKeyDown={onKeyDown} onBlur={onBlur}>
      {steps.map((s) => (
        <button type="button" role="menuitem" tabIndex={-1} key={s.label} onClick={() => onPick(s)}>
          {s.label}
        </button>
      ))}
    </div>
  );
}
