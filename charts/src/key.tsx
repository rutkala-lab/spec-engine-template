// The small key beside a name in the legend and in the values at the pointer.

import { type Mark, markPath } from "./marks";

/** A piece of the line with its point shape. */
export function LineKey({ color, mark }: { color: string; mark: Mark }) {
  return (
    <svg className="zc-key" width={14} height={12} viewBox="0 0 14 12" aria-hidden="true">
      <path d="M0 6H14" stroke={color} strokeWidth={2} />
      <path d={markPath(mark, 7, 6, 3.5)} fill={color} />
    </svg>
  );
}
