export type NumericField = "requests" | "errors" | "cost_usd" | "p95_ms";
export type Usage = {
  excluded?: NumericField[];
  date: string;
  service: string;
  region: string | null;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number;
};
export type Filters = {
  region?: string;
  from: string;
  to: string;
  q: string;
  service: string;
};
export function filter(
  rows: Usage[],
  { service, region, q, from, to }: Filters,
) {
  const term = q.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!region || r.region === region) &&
      (!service || r.service === service) &&
      r.date >= from &&
      r.date <= to &&
      Object.values(r).join(" ").toLowerCase().includes(term),
  );
}
export function stats(rows: Usage[]) {
  let peakP95: number | null = null;
  let requests = 0,
    errors = 0,
    denominator = 0,
    cents = 0;
  let hasRequests = false,
    hasCosts = false,
    hasRate = false;
  for (const r of rows) {
    if (r.p95_ms != null && !r.excluded?.includes("p95_ms"))
      peakP95 = peakP95 == null ? r.p95_ms : Math.max(peakP95, r.p95_ms);
    if (!r.excluded?.includes("requests")) {
      requests += r.requests;
      hasRequests = true;
      if (!r.excluded?.includes("errors")) {
        denominator += r.requests;
        errors += r.errors;
        hasRate = true;
      }
    }
    if (!r.excluded?.includes("cost_usd")) {
      cents += Math.round(r.cost_usd * 100);
      hasCosts = true;
    }
  }
  return [
    hasRequests ? requests : null,
    hasRate && denominator ? (100 * errors) / denominator : null,
    hasCosts ? cents / 100 : null,
    peakP95,
  ];
}
export function daily(rows: Usage[], from: string, to: string) {
  const days = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) {
    const date = new Date(t).toISOString().slice(0, 10);
    const group = rows.filter((r) => r.date === date);
    days.push({ date, values: group.length ? stats(group) : null });
  }
  return days;
}

export function serviceRates(
  rows: Usage[],
  matches: Usage[],
  from: string,
  to: string,
) {
  return [...new Set(rows.map((r) => r.service))].flatMap((name, index) => {
    const records = matches.filter((r) => r.service === name);
    if (!records.length) return [];
    const days = daily(records, from, to);
    const rates = days.map((d) => d.values?.[1] ?? null);
    const costs = days.map((d) => d.values?.[2] ?? null);
    const requests = days.map((d) => d.values?.[0] ?? null);
    // Percentiles cannot be aggregated from daily summaries.
    const latency = days.map((d) => {
      const values = new Set(
        records
          .filter((r) => r.date === d.date)
          .map((r) => (r.excluded?.includes("p95_ms") ? null : r.p95_ms)),
      );
      return values.size === 1 ? [...values][0] : null;
    });
    return [{ name, index, rates, costs, latency, requests }];
  });
}

// Compare names case-insensitively only for diagnostics. Retain the original
// spellings to distinguish repeated rows from conflicting service labels.
export type Issue = {
  region?: string;
  message: string;
  entries: Usage[];
  invalid?: {
    row: Usage;
    field: NumericField;
    service: string;
    metrics: string[];
  };
  incomplete?: { service: string; metrics: string[] };
};
export function chartWarnings(
  list: Issue[] | undefined,
  metric: string,
  visible: Set<string>,
) {
  const relevant = list?.filter((issue) => {
    const scope = issue.invalid ?? issue.incomplete;
    return (
      !scope || (visible.has(scope.service) && scope.metrics.includes(metric))
    );
  });
  return relevant?.length ? relevant : undefined;
}
const monitoredFields = [
  ["p95_ms", "P95", ["latency"]],
  ["requests", "requests", ["requests", "rates"]],
  ["errors", "errors", ["rates"]],
  ["cost_usd", "cost", ["costs"]],
  ["region", "region", ["requests", "rates", "latency", "costs"]],
] as const;
export type Decision = {
  exclusions?: Map<Usage, NumericField[]>;
  discard: Usage[];
  renames: Map<Usage, string>;
};
export type Decisions = Map<string, Decision>;
export function applyDecisions(rows: Usage[], decisions: Decisions) {
  return rows.flatMap((row) => {
    const choice = decisionFor(decisions, row);
    if (choice?.discard.includes(row)) return [];
    const service = choice?.renames.get(row);
    const excluded = choice?.exclusions?.get(row);
    return service || excluded
      ? [{ ...row, service: service ?? row.service, excluded }]
      : [row];
  });
}
export function regionOf(row: Usage) {
  return row.region?.trim() ? row.region : "";
}
export function regionOptions(rows: Usage[]) {
  return ["", ...[...new Set(rows.map(regionOf))].filter(Boolean).sort()].map(
    (value) => ({ value, label: value || "All regions" }),
  );
}
export function inRegion(rows: Usage[], region = "") {
  return region ? rows.filter((row) => regionOf(row) === region) : rows;
}
export function serviceNames(rows: Usage[], region = "") {
  return [...new Set(inRegion(rows, region).map((r) => r.service))];
}
export function reviewKey(date: string, region: string) {
  return JSON.stringify([date, region]);
}
function decisionFor(decisions: Decisions, row: Usage) {
  return (
    decisions.get(reviewKey(row.date, regionOf(row))) ?? decisions.get(row.date)
  );
}

// Use the complete source calendar even when the first or last day is missing locally.
export function coverageIssues(rows: Usage[], source = rows, region = "") {
  const issues = new Map<string, Issue[]>();
  const dates = source.map((r) => r.date).sort();
  if (!dates.length) return issues;
  for (const area of new Set(inRegion(source, region).map(regionOf))) {
    const local = rows.filter((r) => regionOf(r) === area);
    const expected = source.filter((r) => regionOf(r) === area);
    for (const [date, list] of regionalCoverage(local, expected, dates)) {
      issues.set(date, [
        ...(issues.get(date) ?? []),
        ...list.map((issue) => ({ ...issue, region: area })),
      ]);
    }
  }
  return new Map([...issues].sort(([a], [b]) => a.localeCompare(b)));
}
function regionalCoverage(rows: Usage[], source: Usage[], dates: string[]) {
  const names = new Map<string, string>();
  for (const r of source)
    if (!names.has(r.service.toLowerCase()))
      names.set(r.service.toLowerCase(), r.service);
  const byDate = new Map<string, Map<string, Usage[]>>();
  for (const row of rows) {
    const key = row.service.toLowerCase();

    const day = byDate.get(row.date) ?? new Map<string, Usage[]>();
    const entries = day.get(key) ?? [];
    entries.push(row);
    day.set(key, entries);
    byDate.set(row.date, day);
  }
  const issues = new Map<string, Issue[]>();

  if (!dates.length) return issues;
  for (
    let t = Date.parse(dates[0]);
    t <= Date.parse(dates[dates.length - 1]);
    t += 86400000
  ) {
    const date = new Date(t).toISOString().slice(0, 10);
    const day = byDate.get(date);
    const list: Issue[] = [];
    for (const [key, name] of names) {
      if (!day?.has(key))
        list.push({
          message: "Incomplete: missing record for " + name,
          entries: [],
          incomplete: {
            service: name,
            metrics: ["rates", "requests", "costs", "latency"],
          },
        });
    }
    for (const entries of day?.values() ?? []) {
      for (const row of entries) {
        for (const [key, label, metrics] of monitoredFields) {
          const value = row[key];
          if (typeof value !== "number") continue;
          let reason = "";
          if (value < 0) reason = "negative " + label;
          else if (
            (key === "requests" || key === "errors") &&
            !Number.isInteger(value)
          )
            reason = "fractional " + label;
          else if (
            key === "errors" &&
            row.requests != null &&
            row.requests >= 0 &&
            value > row.requests
          )
            reason = "errors exceed " + row.requests + " requests";
          if (!reason || key === "region" || row.excluded?.includes(key))
            continue;
          const formatted =
            key === "cost_usd"
              ? value.toLocaleString("en-US", {
                  style: "currency",
                  currency: "USD",
                })
              : String(value) + (key === "p95_ms" ? " ms" : "");
          list.push({
            message:
              "Invalid: " +
              row.service +
              " · " +
              reason +
              " (" +
              formatted +
              ")",
            entries: [],
            invalid: {
              row,
              field: key,
              service: row.service,
              metrics: [...metrics],
            },
          });
        }
        const missing = monitoredFields.filter(
          ([key]) => row[key] == null || String(row[key]).trim() === "",
        );
        if (missing.length)
          list.push({
            message:
              "Incomplete: " +
              row.service +
              " · missing " +
              missing.map(([, label]) => label).join(", "),
            entries: [],
            incomplete: {
              service: row.service,
              metrics: missing.flatMap(([, , metrics]) => [...metrics]),
            },
          });
      }
      if (entries.length < 2) continue;
      const spellings = new Set(entries.map((r) => r.service));
      const fields = [
        "region",
        "requests",
        "errors",
        "p95_ms",
        "cost_usd",
      ] as const;
      const same = entries.every((r) =>
        fields.every((k) => r[k] === entries[0][k]),
      );
      const label =
        spellings.size === 1
          ? same
            ? "Exact duplicate"
            : "Same name, conflicting values"
          : same
            ? "Key mismatch, same values"
            : "Key and value mismatch";
      list.push({
        message: label + ": " + [...spellings].join(" / "),
        entries,
      });
    }
    if (list.length) issues.set(date, list);
  }
  return issues;
}

export function dashboardData(
  scope: Usage[],
  hidden: ReadonlySet<string>,
  from: string,
  to: string,
) {
  const matches = scope.filter((r) => !hidden.has(r.service));
  return { matches, total: stats(matches), days: daily(matches, from, to) };
}

// Follow a renamed service only when its original key disappears and the
// surviving records have one unambiguous destination.
export function followService(
  rows: Usage[],
  previous: Decisions,
  next: Decisions,
  selected: string,
) {
  if (!selected) return "";
  const names = new Set<string>();
  for (const row of rows) {
    const before = decisionFor(previous, row);
    const after = decisionFor(next, row);
    if (after?.discard.includes(row)) continue;
    const name = after?.renames.get(row) ?? row.service;
    if (name === selected) return selected;
    if (
      !before?.discard.includes(row) &&
      (before?.renames.get(row) ?? row.service) === selected
    )
      names.add(name);
  }
  return names.size === 1 ? [...names][0] : "";
}

export function reviewScope(
  rows: Usage[],
  active: Usage[],
  original: Map<string, Issue[]>,
  defaults: Decisions,
  decisions: Decisions,
  region = "",
) {
  const current = coverageIssues(active, rows, region);
  const group = (source: Map<string, Issue[]>) => {
    const groups = new Map<
      string,
      { date: string; area: string; list: Issue[] }
    >();
    for (const [date, list] of source)
      for (const issue of list) {
        const area = issue.region ?? "";
        if (region && area !== region) continue;
        const key = reviewKey(date, area);
        const item = groups.get(key) ?? { date, area, list: [] as Issue[] };
        item.list.push(issue);
        groups.set(key, item);
      }
    return groups;
  };
  const initial = group(original),
    latest = group(current);
  const flags = new Map<string, Issue[]>();
  let autoCount = 0;
  const reviews = [...new Map([...initial, ...latest])]
    .map(([key, { date, area }]) => {
      const raw = initial.get(key),
        updated = latest.get(key);

      const previous = decisions.get(key);
      const discard =
        defaults.get(date)?.discard.filter((r) => regionOf(r) === area) ?? [];
      const automatic = discard.length
        ? { discard, renames: new Map<Usage, string>() }
        : undefined;
      const warnings = previous
        ? (updated?.list ?? [])
        : (raw?.list ?? updated?.list ?? []);
      const list = raw?.list ?? updated?.list ?? [];
      if (warnings.length) {
        const messages = warnings.map((issue) => ({
          ...issue,
          message: region
            ? issue.message
            : (area || "No region") + " · " + issue.message,
        }));
        if (automatic && !previous) {
          autoCount += discard.length;
          messages.push({
            region: area,
            message: "Automatically excluded: " + discard.length,
            entries: [],
          });
        }
        flags.set(date, [...(flags.get(date) ?? []), ...messages]);
      }
      return { key, date, area, list, automatic, previous, warnings };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  return { reviews, flags, autoCount };
}
