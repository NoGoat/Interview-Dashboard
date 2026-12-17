import { applyDecisions, coverageIssues, serviceRates } from "../src/usage.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filter, stats, daily } from "../src/usage.ts";
const rows = JSON.parse(
  readFileSync(
    new URL(
      "../../backend/src/main/resources/service-usage.json",
      import.meta.url,
    ),
  ),
);
const select = (service, from = "2026-10-01", to = "2026-10-30") =>
  filter(rows, { service, from, to, q: "" });
test("preserves duplicates and distinguishes service casing", () => {
  const duplicates = select("payments-api", "2026-10-12", "2026-10-12");
  assert.equal(duplicates.length, 2);
  assert.equal(stats(duplicates)[0], 185790);
  assert.equal(select("Payments-API").length, 1);
  assert.equal(select("payments-api").length, 31);
});
test("uses total errors over requests and includes signed costs", () => {
  assert.equal(select("").length, 241);
  assert.deepEqual(stats(rows), [44910249, 0.3752706870986175, 16822.04, 1389]);
  assert.equal(stats(select("search", "2026-10-09", "2026-10-09"))[2], -130.28);
});
test("keeps missing dates as gaps and latency as null", () => {
  assert.equal(
    daily(select("web-gateway"), "2026-10-18", "2026-10-20")[1].values,
    null,
  );
  assert.equal(select("").filter((r) => r.p95_ms === null).length, 2);
});
test("service lines preserve gaps, casing and daily weighted rates", () => {
  const series = serviceRates(rows, rows, "2026-10-01", "2026-10-30");
  const rates = (name) => series.find((s) => s.name === name).rates;
  assert.equal(series.length, 9);
  assert.equal(rates("web-gateway")[18], null);
  assert.equal(rates("Payments-API").filter((v) => v !== null).length, 1);
  assert.equal(rates("payments-api")[11], (100 * 560) / 185790);
});
test("only flags real coverage issues in the source, preserving original spellings", () => {
  const issues = coverageIssues(rows);
  assert.deepEqual(
    [...issues.keys()],
    ["2026-10-05", "2026-10-09", "2026-10-12", "2026-10-15", "2026-10-19"],
  );
  assert.deepEqual(
    issues.get("2026-10-12").map((i) => i.message),
    ["Exact duplicate: payments-api"],
  );
  assert.deepEqual(
    issues.get("2026-10-19").map((i) => i.message),
    [
      "Incomplete: missing record for web-gateway",
      "Key and value mismatch: payments-api / Payments-API",
    ],
  );
});
test("distinguishes all four pair types and applies decisions without modifying source", () => {
  const a = rows[0];
  for (const [patch, label] of [
    [{}, "Exact duplicate"],
    [{ errors: 999 }, "Same name, conflicting values"],
    [{ service: "AUTH-API" }, "Key mismatch, same values"],
    [{ service: "AUTH-API", errors: 999 }, "Key and value mismatch"],
  ]) {
    const b = { ...a, ...patch };
    const pair = [a, b];
    assert.equal(
      coverageIssues(pair).get(a.date)[0].message.split(":")[0],
      label,
    );
    assert.equal(
      applyDecisions(
        pair,
        new Map([[a.date, { discard: [a], renames: new Map() }]]),
      )[0],
      b,
    );
    assert.equal(pair.length, 2);
  }
});
test("a local rename fills the gap without changing source records or totals", () => {
  const original = rows.find((r) => r.service === "Payments-API");
  const active = applyDecisions(
    rows,
    new Map([
      [
        original.date,
        { discard: [], renames: new Map([[original, "web-gateway"]]) },
      ],
    ]),
  );
  assert.equal(active.length, 241);
  assert.deepEqual(stats(active), stats(rows));
  assert.equal(coverageIssues(active, rows).has(original.date), false);
  assert.equal(original.service, "Payments-API");
  assert.deepEqual(applyDecisions(rows, new Map()), rows);
});
import { dashboardData, followService } from "../src/usage.ts";
test("summary bars, totals and table share decisions and service visibility", () => {
  const day = "2026-10-12";
  const scope = rows.filter((r) => r.date === day);
  const duplicate = scope.find((r) => r.service === "payments-api");
  const decisions = new Map([
    [day, { discard: [duplicate], renames: new Map() }],
  ]);
  const active = applyDecisions(scope, decisions);
  const hidden = new Set(["web-gateway"]);
  const view = dashboardData(active, hidden, day, day);
  const expected = scope.filter(
    (r) => r !== duplicate && r.service !== "web-gateway",
  );
  assert.deepEqual(view.matches, expected);
  assert.deepEqual(view.total, stats(expected));
  assert.deepEqual(view.days[0].values, stats(expected));
  assert.deepEqual(
    dashboardData(scope, new Set(), day, day).days[0].values,
    stats(scope),
  );
});
test("renaming the selected key moves its metrics to the new series", () => {
  const row = rows.find((r) => r.service === "Payments-API");
  const next = new Map([
    [row.date, { discard: [], renames: new Map([[row, "web-gateway"]]) }],
  ]);
  const service = followService(rows, new Map(), next, row.service);
  assert.equal(service, "web-gateway");
  const active = applyDecisions(rows, next);
  const scope = filter(active, {
    service,
    q: "",
    from: row.date,
    to: row.date,
  });
  const view = dashboardData(scope, new Set(), row.date, row.date);
  assert.deepEqual(view.days[0].values, stats([row]));
  assert.deepEqual(view.total, stats([row]));
  assert.equal(view.matches[0].service, service);
});
test("four chart series share dates and preserve negative cost and missing latency", () => {
  const series = serviceRates(rows, rows, "2026-10-01", "2026-10-30");
  const search = series.find((s) => s.name === "search");
  assert.equal(search.costs[8], -130.28);
  assert.equal(search.requests[8], 273809);
  assert.equal(search.latency[8], 248);
  assert.equal(search.rates[8], (100 * 1695) / 273809);
  assert.equal(series.find((s) => s.name === "auth-api").latency[14], null);
  const gateway = series.find((s) => s.name === "web-gateway");
  for (const key of ["requests", "rates", "costs", "latency"])
    assert.equal(gateway[key][18], null);
});
import { chartWarnings } from "../src/usage.ts";
test("incomplete overlays follow the affected metric and visible service", () => {
  const issues = coverageIssues(rows);
  for (const [date, name] of [
    ["2026-10-05", "media-resize"],
    ["2026-10-15", "auth-api"],
  ]) {
    const day = issues.get(date);
    assert.equal(
      chartWarnings(day, "latency", new Set([name]))[0].incomplete.service,
      name,
    );
    assert.equal(chartWarnings(day, "costs", new Set([name])), undefined);
    assert.equal(chartWarnings(day, "latency", new Set(["ledger"])), undefined);
  }
  for (const metric of ["requests", "rates", "costs", "latency"]) {
    const day = chartWarnings(
      issues.get("2026-10-19"),
      metric,
      new Set(["web-gateway"]),
    );
    assert.ok(day.some((m) => m.incomplete) && day.some((m) => !m.incomplete));
  }
});
test("invalid costs are flagged only on the affected service and metric", () => {
  const issues = coverageIssues(rows).get("2026-10-09");
  const visible = new Set(["search"]);
  assert.equal(
    chartWarnings(issues, "costs", visible)[0].message,
    "Invalid: search · negative cost (-$130.28)",
  );
  assert.equal(chartWarnings(issues, "rates", visible), undefined);
  assert.equal(chartWarnings(issues, "costs", new Set(["ledger"])), undefined);
  const row = { ...rows[0], requests: 4, errors: 5, p95_ms: -1, cost_usd: 0 };
  assert.deepEqual(
    coverageIssues([row])
      .get(row.date)
      .map((i) => i.invalid.metrics),
    [["latency"], ["rates"]],
  );
});
test("excluding a cost leaves a gap, keeps other metrics and can be undone", () => {
  const day = "2026-10-09";
  const r = rows.find((r) => r.cost_usd < 0);
  const active = applyDecisions(
    rows,
    new Map([
      [
        day,
        {
          discard: [],
          renames: new Map(),
          exclusions: new Map([[r, ["cost_usd"]]]),
        },
      ],
    ]),
  );
  assert.deepEqual(stats(active), [...stats(rows).slice(0, 2), 16952.32, 1389]);
  const series = serviceRates(active, active, day, day).find(
    (g) => g.name === "search",
  );
  assert.equal(series.costs[0], null);
  assert.equal(series.requests[0], 273809);
  assert.equal(series.latency[0], 248);
  assert.equal(coverageIssues(active, rows).has(day), false);
  assert.equal(stats(applyDecisions(rows, new Map()))[2], 16822.04);
});
test("peak P95 follows visibility and leaves missing or excluded days empty", () => {
  const sample = rows.slice(0, 2);
  const view = dashboardData(
    sample,
    new Set(["payments-api"]),
    sample[0].date,
    sample[0].date,
  );
  assert.equal(view.total[3], 89);
  assert.equal(view.days[0].values[3], 89);
  assert.equal(
    stats([
      { ...sample[0], p95_ms: null },
      { ...sample[1], excluded: ["p95_ms"] },
    ])[3],
    null,
  );
});
test("region combines with date, search and service filters and resets to all regions", () => {
  const filters = {
    from: "2026-10-01",
    to: "2026-10-01",
    region: "eu-west-1",
    service: "",
    q: "",
  };
  const scope = filter(rows, filters);
  assert.deepEqual(
    scope.map((r) => r.service),
    ["reports"],
  );
  assert.equal(filter(rows, { ...filters, service: "auth-api" }).length, 0);
  assert.equal(filter(rows, { ...filters, q: "report" }).length, 1);
  assert.equal(filter(rows, { ...filters, region: "" }).length, 8);
  assert.equal(
    dashboardData(scope, new Set(), filters.from, filters.to).total[0],
    11071,
  );
});
