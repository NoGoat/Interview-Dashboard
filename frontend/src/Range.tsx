import React, { useState, useRef, useEffect } from "react";
import { DayPicker } from "react-day-picker";
import { parseISO, format, addDays } from "date-fns";
const stamp = (d: Date) => format(d, "yyyy-MM-dd"),
  label = (d: Date) => format(d, "dd MMM yyyy");
type Dates = { from: string; to: string };
type Draft = { from: Date; to?: Date };
export default function Range({
  s,
  start,
  end,
  update,
}: {
  s: Dates;
  start: string;
  end: string;
  update: (dates: Dates) => void;
}) {
  const first = parseISO(start),
    last = parseISO(end);
  const [draft, set] = useState<Draft | null>(null),
    wrap = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const presets: [string, Date, Date][] = [
    ["Full dataset", first, last],
    ["First 7 days", first, addDays(first, 6)],
    ["Last 7 days", addDays(last, -6), last],
    ["Last 14 days", addDays(last, -13), last],
  ];
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) set(null);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  const close = () => {
    set(null);
    trigger.current?.focus();
  };
  const choose = (d: Date) =>
    set((old) =>
      !old || old.to
        ? { from: d }
        : d < old.from
          ? { from: d, to: old.from }
          : { from: old.from, to: d },
    );
  return (
    <div
      className="dates"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !wrap.current?.contains(e.relatedTarget))
          set(null);
      }}
    >
      <button
        className="box opener"
        ref={trigger}
        aria-expanded={!!draft}
        aria-haspopup="dialog"
        onClick={() =>
          set(draft ? null : { from: parseISO(s.from), to: parseISO(s.to) })
        }
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M7 2v6M17 2v6M3 11h18" />
        </svg>
        {label(parseISO(s.from))} – {label(parseISO(s.to))}
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M3 6l5 5 5-5" />
        </svg>
      </button>
      {draft && (
        <div className="rangePop" role="dialog" aria-label="Date range">
          <div className="quick">
            {presets.map(([name, from, to]) => (
              <button
                key={name}
                aria-pressed={
                  !!draft.to && +draft.from === +from && +draft.to === +to
                }
                onClick={() => set({ from, to })}
              >
                {name}
              </button>
            ))}
          </div>
          <DayPicker
            mode="range"
            selected={draft}
            onSelect={(_, d) => choose(d)}
            month={first}
            hideNavigation
            disabled={[{ before: first }, { after: last }]}
            weekStartsOn={1}
          />
          <div className="actions">
            <span aria-live="polite">
              {draft.to
                ? format(draft.from, "dd MMM") +
                  " – " +
                  format(draft.to, "dd MMM")
                : "Pick end date"}
            </span>
            <button className="secondary-btn" onClick={close}>
              Cancel
            </button>
            <button
              className="primary-btn"
              disabled={!draft.to}
              onClick={() => {
                update({ from: stamp(draft.from), to: stamp(draft.to!) });
                close();
              }}
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
