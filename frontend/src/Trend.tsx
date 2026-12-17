import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { daily } from "./usage";

type Props = {
  days: ReturnType<typeof daily>;
  index: number;
  label: string;
  format: (n: number) => string;
};
export default function Trend({ days, index, label, format }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = host.current!,
      note = readout.current!;
    const color = getComputedStyle(el).color;
    const xs = days.map((_, i) => i),
      ys = days.map((d) => d.values?.[index] ?? null);
    if (!ys.some((v) => v !== null)) return;
    const chart = new uPlot(
      {
        width: el.clientWidth,
        height: el.clientHeight - 23,
        padding: [6, 1, 5, 1],
        legend: { show: false },
        axes: [{ show: false }, { show: false }],
        scales: {
          x: { time: false, range: () => [-0.5, days.length - 0.5] },
          y: {
            range: (_, min, max) => [
              Math.min(0, min * 1.08),
              Math.max(0, max * 1.08) || 1,
            ],
          },
        },
        cursor: { drag: { x: false, y: false }, y: false },
        series: [
          {},
          {
            stroke: color,
            width: 0,
            fill: color,
            paths: uPlot.paths.bars!({ size: [0.76, 28] }),
            points: { show: false },
          },
        ],
        hooks: {
          setCursor: [
            (u) => {
              const i = u.cursor.idx;
              note.textContent =
                i == null
                  ? ""
                  : days[i].date +
                    " · " +
                    (ys[i] == null ? "No records" : format(ys[i]));
            },
          ],
        },
      },
      [xs, ys],
      el,
    );
    const obs = new ResizeObserver(() =>
      chart.setSize({ width: el.clientWidth, height: el.clientHeight - 23 }),
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      chart.destroy();
      note.textContent = "";
    };
  }, [days, index, format]);
  return (
    <div
      className="trend"
      style={{ color: "var(--c)" }}
      aria-label={"Daily " + label}
    >
      <span ref={readout} />
      <div ref={host} />
    </div>
  );
}
