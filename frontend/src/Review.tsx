import MatchEvidence from "./MatchEvidence";
import { useEffect, useRef, useState } from "react";
import type { Issue, Usage, Decision, NumericField } from "./usage";

type Props = {
  area: string;
  rows: Usage[];
  date: string;
  issues: Issue[];
  services: string[];
  automatic?: Decision;
  previous?: Decision;
  save: (decision?: Decision) => void;
  close: () => void;
};
const fields = {
  service: "Service",
  date: "Date",
  region: "Region",
  requests: "Requests",
  errors: "Errors",
  p95_ms: "P95 (ms)",
  cost_usd: "Cost (USD)",
};
export default function Review({
  area,
  rows,
  services,
  date,
  issues,
  automatic,
  previous,
  save,
  close,
}: Props) {
  const backdropPress = useRef(false);
  function isBackdrop(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const { left, right, top, bottom } =
      event.currentTarget.getBoundingClientRect();
    return (
      event.clientX < left ||
      event.clientX >= right ||
      event.clientY < top ||
      event.clientY >= bottom
    );
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const [exclusions, setExclusions] = useState<Map<Usage, NumericField[]>>(
    () => new Map(previous?.exclusions),
  );
  const [names, setNames] = useState(() => new Map(previous?.renames));
  const [choices, choose] = useState(() =>
    issues.map(({ entries }) => {
      const current = previous ?? automatic;
      if (!current) return -2;
      const kept = entries.filter((r) => !current.discard.includes(r));
      return kept.length === 1 ? entries.indexOf(kept[0]) : -1;
    }),
  );
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const snapshot = JSON.stringify([
    choices,
    rows.map((row) => [
      names.get(row) ?? row.service,
      [...(exclusions.get(row) ?? [])].sort(),
    ]),
  ]);
  const [baseline] = useState(snapshot);
  function requestClose() {
    if (snapshot === baseline) close();
    else setConfirmDiscard(true);
  }
  const keepEditing = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirmDiscard) keepEditing.current?.focus();
  }, [confirmDiscard]);
  const pending = issues.some(
    ({ entries }, i) => entries.length && choices[i] === -2,
  );
  const discard = issues.flatMap(({ entries }, i) =>
    choices[i] < 0 ? [] : entries.filter((_, j) => j !== choices[i]),
  );
  const renames = new Map<Usage, string>();
  for (const [row, name] of names)
    if (!discard.includes(row) && row.service !== name.trim())
      renames.set(row, name.trim());
  const blank = [...renames.values()].includes("");
  return (
    <dialog
      className="review"
      ref={dialog}
      aria-labelledby="review-title"
      onCancel={(event) => {
        event.preventDefault();
        if (confirmDiscard) setConfirmDiscard(false);
        else requestClose();
      }}
      onPointerDown={(event) => {
        backdropPress.current = isBackdrop(event);
      }}
      onClick={(event) => {
        if (backdropPress.current && isBackdrop(event)) requestClose();
        backdropPress.current = false;
      }}
    >
      <h2 id="review-title">
        Review · {date} · {area || "No region"}
      </h2>
      {confirmDiscard ? (
        <div role="alert">
          <p>Discard your unsaved changes to this review?</p>
          <footer>
            <button ref={keepEditing} onClick={() => setConfirmDiscard(false)}>
              Keep editing
            </button>
            <button className="primary-btn" onClick={close}>
              Discard changes
            </button>
          </footer>
        </div>
      ) : (
        <>
          <p>
            Compare the original records. Your choices affect this dashboard
            only and reset on refresh.
          </p>
          <datalist id="service-keys">
            {services.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {issues.map(({ message, entries, incomplete, invalid }, i) => (
            <section key={i}>
              <h3 className={incomplete ? "incomplete" : ""}>{message}</h3>
              {invalid ? (
                <>
                  <label className="exclude-field">
                    <input
                      type="checkbox"
                      checked={
                        exclusions.get(invalid.row)?.includes(invalid.field) ??
                        false
                      }
                      onChange={(e) => {
                        const next = new Map(exclusions);
                        const keys = new Set(next.get(invalid.row));
                        if (e.target.checked) keys.add(invalid.field);
                        else keys.delete(invalid.field);
                        if (keys.size) next.set(invalid.row, [...keys]);
                        else next.delete(invalid.row);
                        setExclusions(next);
                      }}
                    />
                    {invalid.field === "cost_usd"
                      ? "Exclude from costs"
                      : "Exclude " + fields[invalid.field]}
                  </label>
                  <p>
                    Omit this value from charts and totals. Other fields stay
                    included.
                  </p>
                </>
              ) : !entries.length ? (
                <p>
                  The chart shows a gap for missing data. Reviewing it does not
                  fill in a value.
                </p>
              ) : (
                <>
                  {!previous && automatic && (
                    <p className="auto-choice">
                      Automatically kept record{" "}
                      {entries.findIndex(
                        (r) => !automatic.discard.includes(r),
                      ) + 1}
                      . Other records in this group are excluded from the
                      dashboard pending review.
                    </p>
                  )}
                  <MatchEvidence
                    rows={rows}
                    entries={entries}
                    useMatch={(suggestion) => {
                      const next = new Map(names);
                      entries.forEach((r, j) => next.set(r, suggestion[j]));
                      setNames(next);
                      choose(choices.map((v, n) => (n === i ? -1 : v)));
                    }}
                  />
                  <div style={{ overflowX: "auto" }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Field</th>
                          {entries.map((_, j) => (
                            <th key={j}>Record {j + 1}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(Object.keys(fields) as (keyof typeof fields)[]).map(
                          (k) => (
                            <tr
                              key={k}
                              className={
                                entries.some((r) => r[k] !== entries[0][k])
                                  ? "diff"
                                  : ""
                              }
                            >
                              <th scope="row">{fields[k]}</th>
                              {entries.map((r, j) => (
                                <td key={j}>
                                  {r[k] === null
                                    ? "Missing"
                                    : k === "cost_usd"
                                      ? r.cost_usd.toFixed(2)
                                      : r[k]}
                                </td>
                              ))}
                            </tr>
                          ),
                        )}
                        <tr>
                          <th scope="row">Rename key</th>
                          {entries.map((r, j) => (
                            <td key={j}>
                              <input
                                className="rename-key"
                                type="text"
                                aria-label={"Service key for record " + (j + 1)}
                                list="service-keys"
                                value={names.get(r) ?? r.service}

                                onChange={(e) => {
                                  setNames(
                                    new Map(names).set(r, e.target.value),
                                  );
                                  if (choices[i] === -2 || discard.includes(r))
                                    choose(
                                      choices.map((v, n) => (i === n ? -1 : v)),
                                    );
                                }}
                              />
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="options">
                    {[...entries.map((_, j) => j), -1].map((j) => (
                      <label key={j}>
                        <input
                          type="radio"
                          name={"choice" + i}
                          checked={choices[i] === j}
                          onChange={() =>
                            choose(choices.map((v, n) => (n === i ? j : v)))
                          }
                        />
                        {j === -1 ? "Keep all" : "Keep only " + (j + 1)}
                      </label>
                    ))}
                  </div>
                </>
              )}
            </section>
          ))}
          {blank && <p role="alert">Enter a non-empty service key.</p>}
          <footer>
            {previous && <button onClick={() => save()}>Reset review</button>}
            <button onClick={requestClose}>Cancel</button>
            <button
              className="primary-btn"
              disabled={pending || blank}
              onClick={() => save({ discard, renames, exclusions })}
            >
              {discard.length
                ? "Discard " + discard.length + " and apply"
                : renames.size || exclusions.size || previous?.exclusions?.size
                  ? "Apply changes"
                  : "Mark reviewed"}
            </button>
          </footer>
        </>
      )}
    </dialog>
  );
}
