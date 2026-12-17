import { matchRecords } from "./matching";
import type { Usage } from "./usage";
const fmt = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const fields = {
  requests: "Requests",
  errors: "Errors",
  p95_ms: "P95 (ms)",
  cost_usd: "Cost ($)",
};
export default function MatchEvidence({
  rows,
  entries,
  useMatch,
}: {
  rows: Usage[];
  entries: Usage[];
  useMatch: (names: string[]) => void;
}) {
  const match = matchRecords(rows, entries);
  if (!match)
    return (
      <p>
        Insufficient comparable records before and after this date for a
        recommendation.
      </p>
    );
  const { rankings, clear, distinct, collision, assignment, scores } = match;
  const baseline = scores.find(
    (p) => p.name.toLowerCase() === entries[0].service.toLowerCase(),
  );
  return (
    <div className="evidence">
      {baseline && (
        <p>
          Difference from typical {baseline.name} activity ·{" "}
          {baseline.gaps
            .map((gap, i) => "Record " + (i + 1) + " — " + gap.toFixed(1) + "%")
            .join(" / ")}
          .{" "}
          {new Set(baseline.gaps).size === 1
            ? "Tied values. Matching spelling takes priority, then source order."
            : "The smallest difference wins."}
        </p>
      )}
      {scores.length > 1 && (
        <>
          <strong>
            Closest matches from {scores.length} service histories
          </strong>
          {rankings.map(([best, next], i) => (
            <p key={i}>
              Record {i + 1} ·{" "}
              <strong>{clear[i] ? best.name : "Too close to call"}</strong>
              <br />
              {best.name} differs by {best.gaps[i].toFixed(1)}% on average,
              compared with {next.gaps[i].toFixed(1)}% for {next.name}.
            </p>
          ))}
        </>
      )}
      {!distinct && (
        <p>
          Multiple records fit the same service best. No separate names
          suggested.
        </p>
      )}
      {collision && (
        <p>
          A closest match already has a record on this date. Review manually.
        </p>
      )}
      <details>
        <summary>Compare earlier and later values</summary>
        <p>
          For each service, compare up to three earlier and three later dates of
          the same type (weekday or weekend). Skip dates with repeated records.
          The reference is halfway between the two medians.
        </p>
        {scores.map((p) => (
          <div key={p.name}>
            <strong>{p.name}</strong>
            <p>
              Before · {p.before.map((r) => r.date.slice(5)).join(", ")}
              <br />
              After · {p.after.map((r) => r.date.slice(5)).join(", ")}
            </p>
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Before</th>
                    <th>After</th>
                    {entries.map((_, j) => (
                      <th key={j}>Record {j + 1}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {p.refs.map(({ k, before, after }) => (
                    <tr key={k}>
                      <th>{fields[k]}</th>
                      <td>{fmt(before)}</td>
                      <td>{fmt(after)}</td>
                      {entries.map((r, j) => (
                        <td key={j}>{fmt(r[k]!)}</td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <th colSpan={3}>Average difference</th>
                    {p.gaps.map((g, j) => (
                      <td key={j}>{g.toFixed(1)}%</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        ))}
        <p>
          Each difference divides the absolute gap by the average magnitude of
          the record and reference. Comparable metrics count equally. Lower is
          closer. Differences under five percentage points are treated as ties.
        </p>
      </details>
      {assignment && (
        <button className="secondary-btn" onClick={() => useMatch(assignment)}>
          Use suggested names
        </button>
      )}
    </div>
  );
}
