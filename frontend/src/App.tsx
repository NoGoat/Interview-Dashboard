import { automaticDecisions } from "./matching";
import Review from "./Review";
import { applyDecisions, coverageIssues, type Decisions } from "./usage";
import ServiceChart from "./ServiceChart";
import { useEffect, useState, useMemo } from "react";
import Select from "react-select";
import Range from "./Range";
import Trend from "./Trend";
import { buildSelectStyles } from "./select";
import {
  filter,
  dashboardData,
  followService,
  type Usage,
  type Filters,
} from "./usage";
import "./style.css";

const styles = buildSelectStyles({ controlHeight: 40 });
const keys: (keyof Usage)[] = [
  "service",
  "date",
  "region",
  "requests",
  "errors",
  "p95_ms",
  "cost_usd",
];
const labels = [
  "Service",
  "Date",
  "Region",
  "Requests",
  "Errors",
  "P95 (ms)",
  "Cost (USD)",
];
const num = (n: number) => n.toLocaleString("en-US"),
  usd = (n: number) =>
    n.toLocaleString("en-US", { style: "currency", currency: "USD" }),
  pct = (n: number) => n.toFixed(2) + "%";
const ms = (n: number) => num(n) + " ms";
export default function App() {
  const [rows, setRows] = useState<Usage[]>([]);
  const [status, setStatus] = useState("Loading usage…");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/service-usage", { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw Error();
        return res.json();
      })
      .then((data) => {
        if (data.length) setRows(data);
        else setStatus("No usage records available.");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setStatus("Could not load usage. Check the backend and refresh.");
      });
    return () => controller.abort();
  }, []);
  return rows.length ? (
    <Dashboard rows={rows} />
  ) : (
    <main role="status">{status}</main>
  );
}
type State = Filters & { page: number; key: keyof Usage; dir: number };
function Dashboard({ rows }: { rows: Usage[] }) {
  const [hidden, setHidden] = useState(new Set<string>());
  const [review, setReview] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Decisions>(new Map());
  const issues = useMemo(() => coverageIssues(rows), [rows]);
  const defaults = useMemo(
    () => automaticDecisions(rows, issues),
    [rows, issues],
  );
  const effective = useMemo(
    () => new Map([...defaults, ...decisions]),
    [defaults, decisions],
  );
  const active = useMemo(
    () => applyDecisions(rows, effective),
    [rows, effective],
  );
  const currentIssues = useMemo(() => {
    const flags = coverageIssues(active, rows);
    for (const [date, list] of issues) {
      if (decisions.has(date)) continue;
      const excluded = defaults.get(date)?.discard.length;
      flags.set(
        date,
        excluded
          ? [
              ...list,
              { message: "Automatically excluded: " + excluded, entries: [] },
            ]
          : list,
      );
    }
    return flags;
  }, [active, rows, issues, defaults, decisions]);
  const regions = [
    "",
    ...Array.from(new Set(rows.map((r) => r.region))).sort(),
  ].map((value) => ({ value, label: value || "All regions" }));
  const autoCount = [...defaults].reduce(
    (n, [date, d]) => n + (decisions.has(date) ? 0 : d.discard.length),
    0,
  );
  const services = [...new Set(active.map((r) => r.service))];
  function commit(next: Decisions) {
    const applied = new Map([...defaults, ...next]);
    const selected = followService(rows, effective, applied, s.service);
    setDecisions(next);
    set((old) => ({ ...old, page: 0, service: selected }));
    const scope = filter(applyDecisions(rows, applied), {
      ...s,
      service: selected,
    });
    const remaining = new Set(scope.map((r) => r.service));
    const kept = new Set([...hidden].filter((name) => remaining.has(name)));
    setHidden(kept.size === remaining.size ? new Set() : kept);
  }
  const choices = ["", ...services].map((value) => ({
    value,
    label: value || "All services",
  }));
  const dates = rows.map((r) => r.date).sort();
  const start = dates[0],
    end = dates[dates.length - 1];
  const initial: State = {
    service: "",
    region: "",
    q: "",
    from: start,
    to: end,
    page: 0,
    key: "date",
    dir: 1,
  };
  const [s, set] = useState(initial);
  function update(p: Partial<State>) {
    if ("region" in p || "service" in p || "q" in p || "from" in p || "to" in p)
      setHidden(new Set());
    set((old) => ({ ...old, page: 0, ...p }));
  }
  const { service, region, q, from, to } = s;
  const regionIssues = useMemo(() => {
    if (!region) return currentIssues;
    const relevant: typeof currentIssues = new Map();
    const services = new Set(
      rows.filter((r) => r.region === region).map((r) => r.service),
    );
    for (const [date, list] of currentIssues) {
      const conflicts = list.some((issue) =>
        issue.entries.some((r) => r.region === region),
      );
      const scoped = list.filter((issue) => {
        const field = issue.invalid ?? issue.incomplete;
        return field ? services.has(field.service) : conflicts;
      });
      if (scoped.length) relevant.set(date, scoped);
    }
    return relevant;
  }, [currentIssues, region, rows]);
  const scope = useMemo(
    () => filter(active, { service, region, q, from, to }),
    [active, service, region, q, from, to],
  );
  const { matches, total, days } = useMemo(
    () => dashboardData(scope, hidden, from, to),
    [scope, hidden, from, to],
  );
  const data = [...matches];
  const peak = days
    .filter((d) => d.values?.[1] != null)
    .sort((a, b) => b.values![1]! - a.values![1]!)[0];
  const count = data.length,
    first = s.page * 8;
  data.sort((a, b) => {
    const x = a[s.key],
      y = b[s.key];
    return x === y
      ? 0
      : x == null
        ? 1
        : y == null
          ? -1
          : (x > y ? 1 : -1) * s.dir;
  });
  return (
    <>
      <main>
        <div className="page-header">
          <h1 className="main-title">Service usage</h1>
          <p className="subtitle">
            Track requests, errors and costs across services and regions in
            October 2026.
          </p>
        </div>
        <div className="tools">
          <span className="eyebrow">Filters</span>
          <button onClick={() => update(initial)}>Reset filters</button>
        </div>
        <div className="filters">
          <div className="picker">
            <Select
              aria-label="Service"
              options={choices}
              styles={styles}
              value={choices.find((c) => c.value === s.service)}
              onChange={(o) => update({ service: o?.value ?? "" })}
            />
          </div>
          <div className="picker">
            <Select
              aria-label="Region"
              options={regions}
              styles={styles}
              value={regions.find((o) => o.value === region)}
              onChange={(o) => update({ region: o?.value ?? "" })}
            />
          </div>
          <Range s={s} start={start} end={end} update={update} />
          <label className="box search">
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <circle cx="8" cy="8" r="6" />
              <path d="M12 12L18 18" />
            </svg>
            <input
              type="search"
              aria-label="Search records"
              placeholder="Search records"
              value={s.q}
              onChange={(e) => update({ q: e.target.value })}
            />
          </label>
        </div>
        <div className="metrics">
          {["Requests", "Error rate", "Total cost", "Peak P95"].map(
            (label, i) => {
              return (
                <article
                  className="metric"
                  data-f={["requests", "errors", "cost", "latency"][i]}
                  key={label}
                >
                  <h2 className="metric-heading">
                    <span>{label}</span>
                  </h2>
                  <p className="metric-value">
                    {count && total[i] != null
                      ? [num, pct, usd, ms][i](total[i])
                      : "—"}
                  </p>
                  <Trend
                    days={days}
                    index={i}
                    label={label}
                    format={[num, pct, usd, ms][i]}
                  />
                </article>
              );
            },
          )}
        </div>
        <p className="summary" aria-live="polite">
          {peak ? (
            <>
              The daily error rate peaked at{" "}
              <strong>{pct(peak.values![1]!)}</strong> on{" "}
              <strong>October {Number(peak.date.slice(-2))}</strong>.{" "}
              {hidden.size
                ? "Excluded services: " + [...hidden].join(", ") + "."
                : "Totals reflect the included records."}
            </>
          ) : s.from && s.to && s.from > s.to ? (
            "Choose an end date on or after the start date."
          ) : count ? (
            "No error rate available."
          ) : (
            "No records match your filters."
          )}
        </p>
        {review && (
          <Review
            rows={rows}
            automatic={defaults.get(review)}
            date={review}
            services={[...new Set(rows.concat(active).map((r) => r.service))]}
            issues={issues.get(review)!}
            previous={decisions.get(review)}
            close={() => setReview(null)}
            save={(decision) => {
              const next = new Map(decisions);
              if (decision) next.set(review, decision);
              else next.delete(review);
              commit(next);
              setReview(null);
            }}
          />
        )}
        <div className="analysis-layout">
          {" "}
          {count > 0 ? (
            <ServiceChart
              issues={regionIssues}
              onReview={setReview}
              rows={active}
              matches={scope}
              hidden={hidden}
              setHidden={(next) => {
                setHidden(next);
                update({});
              }}
              from={from}
              to={to}
            />
          ) : (
            <p>No chart data for this selection.</p>
          )}
          <aside className="reviews">
            <h2 className="section-heading">Data review</h2>
            <span>{autoCount} automatically excluded</span>
            {[...issues.keys()].map((date) => (
              <button key={date} onClick={() => setReview(date)}>
                <strong>Oct {Number(date.slice(-2))}</strong>
                <span>
                  {decisions.get(date)?.exclusions?.size
                    ? "Value excluded"
                    : decisions.has(date)
                      ? "Reviewed"
                      : "Review →"}
                </span>
                {issues.get(date)?.map((issue) => (
                  <small
                    className={
                      issue.incomplete
                        ? "incomplete"
                        : issue.invalid
                          ? "invalid"
                          : ""
                    }
                    key={issue.message}
                  >
                    {issue.message}
                  </small>
                ))}
              </button>
            ))}
            {decisions.size > 0 && (
              <button
                onClick={() => {
                  commit(new Map());
                }}
              >
                Reset reviews ({rows.length - active.length - autoCount} rows
                excluded manually,{" "}
                {[...decisions.values()].reduce(
                  (n, d) =>
                    n +
                    [...(d.exclusions?.values() ?? [])].reduce(
                      (sum, fields) => sum + fields.length,
                      0,
                    ),
                  0,
                )}{" "}
                values excluded,{" "}
                {[...decisions.values()].reduce(
                  (n, d) => n + d.renames.size,
                  0,
                )}{" "}
                renamed)
              </button>
            )}
          </aside>
        </div>{" "}
        <div className="section-header">
          <h2 className="section-heading">Usage records</h2>
          <span className="eyebrow">
            {count} of {active.length} records
          </span>
        </div>
        <div className="fmt-matrix-scroll">
          <table className="fmt-matrix">
            <thead>
              <tr>
                {labels.map((l, i) => (
                  <th
                    key={l}
                    aria-sort={
                      s.key === keys[i]
                        ? s.dir === 1
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      onClick={() =>
                        update({
                          key: keys[i],
                          dir: s.key === keys[i] ? -s.dir : 1,
                        })
                      }
                    >
                      {l} {s.key === keys[i] ? (s.dir === 1 ? "↑" : "↓") : "↕"}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.slice(first, first + 8).map((r, j) => (
                <tr key={j}>
                  {keys.map((k, i) =>
                    i === 0 ? (
                      <th scope="row" key={k}>
                        {r[k]}
                      </th>
                    ) : (
                      <td key={k}>
                        {r.excluded?.some((field) => field === k)
                          ? "Excluded"
                          : r[k] == null
                            ? "—"
                            : k === "cost_usd"
                              ? usd(r[k])
                              : typeof r[k] === "number"
                                ? num(r[k])
                                : r[k]}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer>
          <span>
            {count ? first + 1 : 0}–{Math.min(first + 8, count)} of {count} · —
            means missing
          </span>
          <div className="pages">
            <button
              className="secondary-btn"
              disabled={!first}
              onClick={() => update({ page: s.page - 1 })}
            >
              ← Previous
            </button>
            {s.page + 1} / {Math.max(1, Math.ceil(count / 8))}
            <button
              className="secondary-btn"
              disabled={first + 8 >= count}
              onClick={() => update({ page: s.page + 1 })}
            >
              Next →
            </button>
          </div>
        </footer>
      </main>
    </>
  );
}
