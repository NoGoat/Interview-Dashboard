import { test } from "node:test";
import assert from "node:assert/strict";
import {
  coverageIssues,
  regionOptions,
  serviceNames,
  applyDecisions,
  reviewKey,
  reviewScope,
  chartWarnings,
} from "../src/usage.ts";
import { automaticDecisions } from "../src/matching.ts";
const day = "2026-10-02";
const row = (region, service = "search", date = day) => ({
  region,
  service,
  date,
  requests: 30,
  errors: 1,
  p95_ms: 25,
  cost_usd: 10,
});
function model(rows, region, decisions = new Map()) {
  const original = coverageIssues(rows);
  const defaults = automaticDecisions(rows, original);
  const active = applyDecisions(rows, new Map([...defaults, ...decisions]));
  return {
    ...reviewScope(rows, active, original, defaults, decisions, region),
    active,
  };
}
test("a service can have a valid record in each region on the same date", () => {
  const rows = [row("east"), row("west")];
  assert.equal(coverageIssues(rows).size, 0);
  assert.deepEqual(model(rows, "").active, rows);
});
test("same-day conflicts, review entries, and automatic exclusions stay local", () => {
  const rows = [
    row("east"),
    row("east"),
    row("west", "other"),
    row("west", "OTHER"),
  ];
  const east = model(rows, "east");
  assert.equal(east.reviews.length, 1);
  assert.deepEqual(east.reviews[0].list[0].entries, rows.slice(0, 2));
  assert.equal(east.autoCount, 1);
  assert.ok(east.flags.get(day).every((i) => i.region === "east"));
  assert.equal(model(rows, "").reviews.length, 2);
  const keepBoth = { discard: [], renames: new Map() };
  const decisions = new Map([[reviewKey(day, "east"), keepBoth]]);
  const west = model(rows, "west", decisions);
  assert.equal(west.autoCount, 1);
  assert.equal(west.reviews[0].previous, undefined);
  assert.deepEqual(west.active, [rows[0], rows[1], rows[2]]);
  decisions.set(reviewKey(day, "west"), keepBoth);
  assert.equal(model(rows, "", decisions).active.length, 4);
  decisions.delete(reviewKey(day, "east"));
  assert.deepEqual(model(rows, "", decisions).active, [
    rows[0],
    rows[2],
    rows[3],
  ]);
});
test("invalid and incomplete values do not leak across regions for a shared name", () => {
  const rows = [row("east"), { ...row("west"), cost_usd: -20, p95_ms: null }];
  assert.equal(model(rows, "east").flags.size, 0);
  const west = model(rows, "west");
  assert.equal(west.flags.get(day).length, 2);
  assert.equal(
    west.reviews[0].list.find((i) => i.invalid).invalid.row,
    rows[1],
  );
});
test("regional gaps include first and last dates even with another region reporting", () => {
  const rows = [
    row("east"),
    ...["2026-10-01", day, "2026-10-03"].map((d) => row("west", "search", d)),
  ];
  const east = model(rows, "east");
  assert.deepEqual([...east.flags.keys()], ["2026-10-01", "2026-10-03"]);
  assert.equal(east.reviews[0].list[0].incomplete.service, "search");
  assert.equal(model(rows, "west").flags.size, 0);
});
test("renamed rows have current warnings, original review rows and regional picker options", () => {
  const rows = [
    row("east"),
    { ...row("east"), cost_usd: -1 },
    row("west", "other"),
  ];
  const decisions = new Map([
    [
      reviewKey(day, "east"),
      { discard: [], renames: new Map([[rows[1], "renamed"]]) },
    ],
  ]);
  const east = model(rows, "east", decisions);
  assert.deepEqual(serviceNames(east.active, "east"), ["search", "renamed"]);
  assert.deepEqual(serviceNames(east.active, "west"), ["other"]);
  assert.equal(
    chartWarnings(east.flags.get(day), "costs", new Set(["renamed"]))[0].invalid
      .service,
    "renamed",
  );
  assert.equal(
    east.reviews[0].list.find((i) => i.invalid).invalid.row,
    rows[1],
  );
});
test("a derived-only alert has a safe review entry", () => {
  const rows = [row("east")];
  const current = [{ ...rows[0], service: "different" }];
  const view = reviewScope(
    rows,
    current,
    coverageIssues(rows),
    new Map(),
    new Map(),
    "east",
  );
  assert.equal(view.reviews[0].list[0].incomplete.service, "search");
});
test("blank regions never duplicate the all-regions option", () => {
  const rows = [null, "", "  ", "east", "east"].map((r) => row(r));
  assert.deepEqual(
    regionOptions(rows).map((o) => o.label),
    ["All regions", "east"],
  );
});
test("one local history still ranks duplicates without borrowing another region's data", () => {
  const outlier = { ...row("east"), requests: 6000, errors: 50, cost_usd: 500 };
  const rows = [
    row("east", "search", "2026-10-01"),
    outlier,
    row("east"),
    row("east", "search", "2026-10-05"),
    { ...outlier, region: "west" },
  ];
  const result = model(rows, "east");
  assert.equal(result.active.includes(outlier), false);
  assert.equal(result.active.includes(rows[2]), true);
  assert.equal(result.active.includes(rows[4]), true);
});
