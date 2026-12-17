import type { Usage } from "./usage";

export const metrics = ["requests", "errors", "p95_ms", "cost_usd"] as const;
const weekend = (date: string) => [0, 6].includes(new Date(date).getUTCDay());
function median(values: number[]) {
  values.sort((a, b) => a - b);
  return (
    (values[Math.floor((values.length - 1) / 2)] +
      values[Math.floor(values.length / 2)]) /
    2
  );
}

// Symmetric relative distance gives each metric equal weight regardless of units.
function distance(a: number, b: number) {
  return a === b ? 0 : (200 * Math.abs(a - b)) / (Math.abs(a) + Math.abs(b));
}
export function matchRecords(rows: Usage[], entries: Usage[]) {
  const first = entries[0];
  if (!first || entries.length < 2) return null;
  rows = rows.filter((r) => r.region === first.region);
  // Build profiles without consulting the disputed labels or the target day's values.
  const candidates = [
    ...new Set(rows.filter((r) => r.date !== first.date).map((r) => r.service)),
  ].sort();
  const profiles = candidates
    .map((name) => {
      const days = new Map<string, Usage[]>();
      for (const row of rows) {
        if (
          row.service !== name ||
          row.date === first.date ||
          weekend(row.date) !== weekend(first.date)
        )
          continue;
        days.set(row.date, [...(days.get(row.date) ?? []), row]);
      }
      const valid = [...days.values()]
        .filter((group) => group.length === 1)
        .map((group) => group[0])
        .sort((a, b) => a.date.localeCompare(b.date));
      const before = valid.filter((r) => r.date < first.date).slice(-3);
      const after = valid.filter((r) => r.date > first.date).slice(0, 3);
      return { name, before, after };
    })
    .filter((p) => p.before.length > 0 && p.after.length > 0);
  if (profiles.length === 0) return null;
  const comparable = metrics.filter(
    (k) =>
      entries.every((r) => r[k] != null) &&
      profiles.every((p) =>
        [p.before, p.after].every((side) => side.some((r) => r[k] != null)),
      ),
  );
  if (comparable.length < 2) return null;
  const scores = profiles.map((p) => {
    const refs = comparable.map((k) => {
      const typical = (side: Usage[]) =>
        median(side.map((r) => r[k]).filter((v) => v != null));
      const before = typical(p.before),
        after = typical(p.after);
      return { k, before, after, expected: (before + after) / 2 };
    });
    const gaps = entries.map(
      (row) =>
        refs.reduce(
          (total, { k, expected }) => total + distance(row[k]!, expected),
          0,
        ) / refs.length,
    );
    return { ...p, refs, gaps };
  });
  // Independent rankings allow multiple records to fit the same service.
  const rankings = entries.map((_, i) =>
    [...scores].sort((a, b) => a.gaps[i] - b.gaps[i]),
  );
  const best = rankings.map((r) => r[0]);
  const minLead = 5;
  const clear = rankings.map(
    ([a, b], i) => !!b && b.gaps[i] - a.gaps[i] >= minLead,
  );
  const occupied = new Set(
    rows
      .filter((r) => r.date === first.date && !entries.includes(r))
      .map((r) => r.service.toLowerCase()),
  );
  const names = best.map((p) => p.name);
  const ids = names.map((n) => n.toLowerCase());
  const distinct = new Set(ids).size === ids.length;
  const collision = ids.some((id) => occupied.has(id));
  const assignment =
    clear.every(Boolean) && distinct && !collision ? names : null;
  return {
    rankings,
    clear,
    distinct,
    collision,
    assignment,
    scores: [...new Set([...best, ...scores])],
  };
}

// Rank against the disputed service itself, independent of the suggested
// destination for any other row. Never rename a row without approval.
export function automaticDecisions(
  rows: Usage[],
  issues: Map<string, import("./usage").Issue[]>,
) {
  const defaults: import("./usage").Decisions = new Map();
  for (const [date, list] of issues) {
    const discard: Usage[] = [];
    for (const { entries } of list) {
      if (entries.length < 2) continue;
      const key = entries[0].service.toLowerCase();
      const match = matchRecords(rows, entries);
      const source = match?.scores
        .filter((p) => p.name.toLowerCase() === key)
        .sort(
          (a, b) =>
            b.before.length + b.after.length - a.before.length - a.after.length,
        )[0];
      const ranked = entries
        .map((row, i) => ({ row, gap: source?.gaps[i] ?? 0 }))
        .sort(
          (a, b) =>
            a.gap - b.gap ||
            Number(b.row.service === source?.name) -
              Number(a.row.service === source?.name),
        );
      discard.push(...ranked.slice(1).map((r) => r.row));
    }
    if (discard.length) defaults.set(date, { discard, renames: new Map() });
  }
  return defaults;
}
