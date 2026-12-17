import { test } from "node:test";
import assert from "node:assert/strict";
import { matchRecords } from "../src/matching.ts";
import { readFileSync } from "node:fs";
const row = (date, service, n) => ({
  date,
  service,
  region: "test",
  requests: n * 100,
  errors: n,
  p95_ms: n * 3,
  cost_usd: n * 2,
});
const history = ["2025-04-01", "2025-04-03"].flatMap((d) => [
  row(d, "north", 2),
  row(d, "south", 20),
  row(d, "west", 100),
]);
const pair = [row("2025-04-02", "wrong", 20), row("2025-04-02", "Wrong", 2)];
test("matches unseen labels by values and responds to reversed order", () => {
  assert.deepEqual(matchRecords(history, pair).assignment, ["south", "north"]);
  assert.deepEqual(
    matchRecords([...history].reverse(), [...pair].reverse()).assignment,
    ["north", "south"],
  );
  const changed = history.map((r) => ({
    ...r,
    service: r.service === "south" ? "east" : r.service,
  }));
  assert.deepEqual(matchRecords(changed, pair).assignment, ["east", "north"]);
});
test("does not force assignments on ties, occupied keys or one-sided data", () => {
  assert.equal(
    matchRecords(history, [pair[0], { ...pair[0] }]).assignment,
    null,
  );
  assert.equal(
    matchRecords([...history, row(pair[0].date, "south", 1)], pair).assignment,
    null,
  );
  assert.equal(matchRecords(history.slice(0, 3), pair), null);
  const tied = history.map((r) =>
    r.service === "west" ? row(r.date, "west", 20) : r,
  );
  assert.equal(matchRecords(tied, pair).assignment, null);
});
test("October matches use prior and subsequent activity, independent of source order", () => {
  const rows = JSON.parse(
    readFileSync(
      new URL(
        "../../backend/src/main/resources/service-usage.json",
        import.meta.url,
      ),
    ),
  );
  const entries = rows.filter(
    (r) =>
      r.date === "2026-10-19" && r.service.toLowerCase() === "payments-api",
  );
  const match = matchRecords(rows, entries);
  assert.deepEqual(match.assignment, ["payments-api", "web-gateway"]);
  assert.equal(match.scores.length, 5);
  assert.ok(
    match.scores.every((p) =>
      [...p.before, ...p.after].every(
        (row) => row.region === entries[0].region,
      ),
    ),
  );
  assert.deepEqual(matchRecords(rows, entries.reverse()).assignment, [
    "web-gateway",
    "payments-api",
  ]);
});
import { automaticDecisions } from "../src/matching.ts";
import {
  applyDecisions,
  coverageIssues,
  stats,
  dashboardData,
} from "../src/usage.ts";
test("automatic exclusions precede filters, totals and charts, with reversible overrides", () => {
  const source = JSON.parse(
    readFileSync(
      new URL(
        "../../backend/src/main/resources/service-usage.json",
        import.meta.url,
      ),
    ),
  );
  for (const rows of [source, [...source].reverse()]) {
    const auto = automaticDecisions(rows, coverageIssues(rows));
    const active = applyDecisions(rows, auto);
    assert.equal(active.length, 239);
    assert.equal(
      active.filter(
        (r) => r.date === "2026-10-12" && r.service === "payments-api",
      ).length,
      1,
    );
    const date = "2026-10-19";
    const excluded = auto.get(date).discard[0];
    assert.equal(excluded.requests, 588035);
    assert.equal(
      active.find((r) => r.date === date && r.service === "payments-api")
        .requests,
      95398,
    );
    const view = dashboardData(active, new Set(), "2026-10-01", "2026-10-30");
    assert.equal(view.total[0], 44229319);
    assert.equal(view.total[2], 16582.97);
    assert.equal(view.total[1], (100 * (168535 - 280 - 737)) / 44229319);
    assert.deepEqual(
      view.days[18].values,
      stats(source.filter((r) => r.date === date && r !== excluded)),
    );
    const override = new Map(auto);
    override.set(date, {
      discard: [],
      renames: new Map([[excluded, "web-gateway"]]),
    });
    assert.equal(applyDecisions(rows, override).length, 240);
    assert.equal(applyDecisions(rows, auto).length, 239);
    assert.equal(rows.length, 241);
  }
});
