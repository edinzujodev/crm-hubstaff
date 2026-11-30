"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { InputText, Select } from "@/components/ui";

export type ActivityFilter = { who: string; area: string; range: string; q: string };

export const RANGES = [
  { key: "7", label: "Last 7 days" },
  { key: "30", label: "Last 30 days" },
  { key: "90", label: "Last 90 days" },
  { key: "all", label: "Last 2 years" },
] as const;

/** Person, area, period and a search over the names; every change reloads the list (the filters live in the URL). */
export function ActivityFilters({
  value,
  people,
  areas,
}: {
  value: ActivityFilter;
  people: { id: number; name: string }[];
  areas: readonly { key: string; label: string }[];
}) {
  const router = useRouter();
  const [q, setQ] = useState(value.q);
  const go = (next: Partial<ActivityFilter>) => {
    const f = { ...value, q, ...next };
    const params = new URLSearchParams();
    if (f.who) params.set("who", f.who);
    if (f.area) params.set("area", f.area);
    if (f.range && f.range !== "30") params.set("range", f.range);
    if (f.q.trim()) params.set("q", f.q.trim());
    router.push(`/hr/activity${params.size ? `?${params}` : ""}`, { scroll: false });
  };

  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go({ q });
        }}
      >
        <InputText
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onBlur={() => q !== value.q && go({ q })}
          placeholder="Search a task, client, person…"
          aria-label="Search activity"
          className="w-64 max-w-full"
        />
      </form>
      <Select value={value.who} onChange={(e) => go({ who: e.target.value })} aria-label="Who did it" className="w-44">
        <option value="">Everyone</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Select>
      <Select value={value.area} onChange={(e) => go({ area: e.target.value })} aria-label="Area" className="w-44">
        <option value="">Everything</option>
        {areas.map((a) => (
          <option key={a.key} value={a.key}>
            {a.label}
          </option>
        ))}
      </Select>
      <Select value={value.range} onChange={(e) => go({ range: e.target.value })} aria-label="Period" className="w-40">
        {RANGES.map((r) => (
          <option key={r.key} value={r.key}>
            {r.label}
          </option>
        ))}
      </Select>
    </div>
  );
}
