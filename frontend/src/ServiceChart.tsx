import { useEffect, useRef, useMemo } from "react";
import uPlot from "uplot";
import {
  reviewKey,
  chartWarnings,
  coverageIssues,
  serviceRates,
  type Usage,
} from "./usage";

const colors = [
  "#8c9cf0",
  "#8fe3a9",
  "#ff7a6b",
  "#62cdf6",
  "#e8b4f8",
  "#f9d923",
  "#ffad65",
  "#44c5a3",
  "#ff5482",
];

type ReviewProps = {
  hidden: Set<string>;
  setHidden: (next: Set<string>) => void;
  issues: ReturnType<typeof coverageIssues>;
  onReview: (date: string) => void;
};
type Props = ReviewProps & {
  rows: Usage[];
  matches: Usage[];
  from: string;
  to: string;
};
export default function ServiceChart({
  hidden,
  setHidden,
  issues,
  onReview,
  rows,
  matches,
  from,
  to,
}: Props) {
  const groups = useMemo(
    () => serviceRates(rows, matches, from, to),
    [rows, matches, from, to],
  );
  const menu = useRef<HTMLDetailsElement>(null);

  const visible = groups.length - hidden.size;
  useEffect(() => {
    function dismiss(e: PointerEvent) {
      if (menu.current && !menu.current.contains(e.target as Node))
        menu.current.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  return (
    <section className="service-chart">
      <div className="section-header">
        <h2 className="section-heading">Service trends</h2>
        <div className="chart-controls">
          <details
            ref={menu}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.currentTarget.open = false;
                e.currentTarget.querySelector("summary")?.focus();
              }
            }}
            onBlur={(e) => {
              if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
                e.currentTarget.open = false;
            }}
          >
            <summary>
              Services ({visible}/{groups.length})
            </summary>
            <div className="series-menu">
              {groups.map(({ name, index }) => (
                <label key={name}>
                  <i style={{ borderColor: colors[index % colors.length] }} />
                  {name}
                  <input
                    type="checkbox"
                    checked={!hidden.has(name)}
                    disabled={visible === 1 && !hidden.has(name)}
                    onChange={() => {
                      const next = new Set(hidden);
                      if (!next.delete(name)) next.add(name);
                      setHidden(next);
                    }}
                  />
                </label>
              ))}
              <button
                disabled={!hidden.size}
                onClick={() => setHidden(new Set())}
              >
                Show all
              </button>
            </div>
          </details>
          <span className="eyebrow">Daily</span>
        </div>
      </div>
      <div className="chart-grid">
        {metrics.map((metric) => (
          <Chart
            key={metric.key}
            metric={metric}
            groups={groups}
            from={from}
            hidden={hidden}
            issues={issues}
            onReview={onReview}
          />
        ))}
      </div>
    </section>
  );
}
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const metrics = [
  {
    key: "rates",
    title: "Error rate",
    unit: "% of requests",
    format: (v: number) => v.toFixed(2) + "%",
    tick: (v: number) => Number(v.toFixed(3)) + "%",
  },
  {
    key: "costs",
    title: "Costs",
    unit: "USD",
    format: (v: number) =>
      v.toLocaleString("en-US", { style: "currency", currency: "USD" }),
    tick: (v: number) => "$" + compact.format(v),
  },
  {
    key: "latency",
    title: "P95",
    unit: "ms",
    format: (v: number) => v.toLocaleString("en-US") + " ms",
    tick: (v: number) => v.toLocaleString("en-US"),
  },
  {
    key: "requests",
    title: "Requests",
    unit: "count",
    format: (v: number) => v.toLocaleString("en-US"),
    tick: (v: number) => compact.format(v),
  },
] as const;

function Chart({
  metric,
  hidden,
  onReview,
  issues,
  groups,
  from,
}: Omit<ReviewProps, "setHidden"> & {
  metric: (typeof metrics)[number];
  groups: ReturnType<typeof serviceRates>;
  from: string;
}) {
  const plot = useRef<uPlot | null>(null);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;

    const xs = groups[0].rates.map((_, i) => i);
    const start = Date.parse(from);
    const visibleNames = new Set(
      groups.filter((g) => !hidden.has(g.name)).map((g) => g.name),
    );
    const warnings = xs.map((i) =>
      chartWarnings(
        issues.get(new Date(start + i * 86400000).toISOString().slice(0, 10)),
        metric.key,
        visibleNames,
      ),
    );
    function shadeDates(u: uPlot) {
      const { ctx, bbox } = u;
      ctx.save();

      warnings.forEach((messages, i) => {
        if (!messages) return;
        const left = Math.max(bbox.left, u.valToPos(i - 0.5, "x", true));
        const right = Math.min(
          bbox.left + bbox.width,
          u.valToPos(i + 0.5, "x", true),
        );
        const incomplete = messages.some((m) => m.incomplete);
        const conflict = messages.some((m) => !m.incomplete);
        const split =
          incomplete && conflict ? (left + right) / 2 : conflict ? right : left;
        ctx.fillStyle = "rgba(242,34,59,0.19)";
        ctx.fillRect(left, bbox.top, split - left, bbox.height);
        ctx.fillStyle = "rgba(249,217,35,0.23)";
        ctx.fillRect(split, bbox.top, right - split, bbox.height);
      });
      ctx.restore();
    }
    const day = (i: number) =>
      new Date(start + i * 86400000).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
    const axis = {
      stroke: "#a1a1aa",
      font: "11px Geist Mono, monospace",
      ticks: { show: false },
      grid: { stroke: "rgba(255,255,255,.08)" },
      gap: 9,
    };
    const tip = document.createElement("div");
    tip.className = "rate-tooltip";
    tip.hidden = true;
    tip.setAttribute("role", "tooltip");
    const date = document.createElement("strong");
    const warning = document.createElement("p");
    warning.className = "coverage-warning";
    tip.append(date, warning);
    const items = groups.map(({ name, index }) => {
      const row = document.createElement("div");
      row.style.setProperty("--dot", colors[index % colors.length]);
      const value = document.createElement("span");
      row.append(name, value);
      tip.append(row);
      return { row, value };
    });
    function showRates(u: uPlot) {
      const { idx, left, top } = u.cursor;
      if (idx == null || left == null || top == null || left < 0 || top < 0) {
        tip.hidden = true;
        return;
      }
      date.textContent = day(idx);
      warning.hidden = !warnings[idx];
      u.over.style.cursor = warnings[idx] ? "pointer" : "crosshair";
      warning.replaceChildren();
      for (const issue of warnings[idx] ?? []) {
        const line = document.createElement("b");
        line.className = issue.incomplete ? "incomplete" : "";
        line.textContent = issue.message;
        warning.append(line);
      }
      warning.classList.toggle(
        "only-incomplete",
        !!warnings[idx]?.every((m) => m.incomplete),
      );
      if (warnings[idx]) warning.append("Click to review");
      items.forEach(({ row, value }, i) => {
        row.hidden = !u.series[i + 1].show;
        const rate = groups[i][metric.key][idx];
        value.textContent = rate == null ? "—" : metric.format(rate);
      });
      tip.hidden = false;
      const x = u.over.offsetLeft + left,
        y = u.over.offsetTop + top;
      const w = tip.offsetWidth,
        h = tip.offsetHeight;
      tip.style.left =
        Math.max(
          0,
          Math.min(
            u.root.clientWidth - w,
            x + 14 + w <= u.root.clientWidth ? x + 14 : x - w - 14,
          ),
        ) + "px";
      tip.style.top =
        Math.max(0, Math.min(y - h / 2, u.root.clientHeight - h)) + "px";
    }
    const chart = new uPlot(
      {
        width: el.clientWidth,
        height: 236,
        padding: [16, 24, 0, 0],
        scales: {
          x: { time: false, range: () => [-0.25, xs.length - 0.75] },
          y: {
            range: (_, min, max) => [
              Math.min(0, (min ?? 0) * 1.08),
              Math.max(0, (max ?? 0) * 1.08) || 1,
            ],
          },
        },
        axes: [
          {
            ...axis,
            grid: { show: false },
            space: 65,
            incrs: [1, 2, 3, 5, 7, 10, 15, 30],
            values: (_, ticks) => ticks.map(day),
          },
          {
            ...axis,
            size: 45,
            values: (_, ticks) => ticks.map((n) => metric.tick(n)),
          },
        ],
        cursor: { drag: { x: false, y: false }, focus: { prox: 12 } },
        legend: { show: false },
        hooks: {
          drawClear: [shadeDates],
          ready: [(u) => u.root.append(tip)],
          setCursor: [showRates],
        },
        focus: { alpha: 0.22 },
        series: [
          {},
          ...groups.map(({ name, index }) => ({
            label: name,
            stroke: colors[index % colors.length],
            width: 2,
            spanGaps: false,
            points: {
              show: true,
              size: 4,
              fill: colors[index % colors.length],
            },
          })),
        ],
      },
      [xs, ...groups.map((g) => g[metric.key])],
      el,
    );
    chart.over.addEventListener("click", (event) => {
      const idx = Math.round(
        chart.posToVal(
          event.clientX - chart.over.getBoundingClientRect().left,
          "x",
        ),
      );
      if (warnings[idx])
        onReview(
          reviewKey(
            new Date(start + idx * 86400000).toISOString().slice(0, 10),
            warnings[idx][0].region ?? "",
          ),
        );
    });
    plot.current = chart;
    const observer = new ResizeObserver(() =>
      chart.setSize({ width: el.clientWidth, height: 236 }),
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      plot.current = null;
      chart.destroy();
    };
  }, [groups, from, issues, onReview, metric, hidden]);
  useEffect(() => {
    const chart = plot.current;
    if (chart)
      chart.batch(() =>
        groups.forEach(({ name }, i) => {
          const show = !hidden.has(name);
          if (chart.series[i + 1].show !== show)
            chart.setSeries(i + 1, { show });
        }),
      );
  }, [hidden, groups]);
  return (
    <article className="chart-panel">
      <header>
        <h3>{metric.title}</h3>
        <span className="eyebrow">{metric.unit}</span>
      </header>
      <div ref={host} aria-label={metric.title + " by service"} />
    </article>
  );
}
