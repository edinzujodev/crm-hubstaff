"use client";

import { Column } from "primereact/column";
import { DataTable, type DataTableExpandedRows, type DataTableRowToggleEvent } from "primereact/datatable";
import { usePathname, useSearchParams } from "next/navigation";
import { OverlayPanel } from "primereact/overlaypanel";
import { Children, isValidElement, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { InputText } from "@/components/ui";

export type GridRow = {
  key: string | number;
  /** One cell per header, in order. */
  cells: ReactNode[];
  /** Buttons at the end of the row. */
  actions?: ReactNode;
  /** Shown under the row when it is opened. A row with details gets an arrow. */
  details?: ReactNode;
  /** Values to sort each column by, when the text of the cell would sort wrongly (dates, for example). */
  sort?: (string | number | null | undefined)[];
  /** Extra words the search should match for this row (status, names behind icons, ...), beyond the cells' text. */
  search?: string;
  /** "critical" marks the row in red, "approaching" the same way in amber. */
  tone?: "critical" | "approaching" | "blocked";
  /** What each filterable column offers to filter by, when the cell's text would not do (several values allowed). */
  filter?: (string | string[] | null | undefined)[];
};

/**
 * `filter`: the column gets a funnel in its header to show only some of its values.
 * `fixed`: the column can't be switched off with the column picker.
 */
export type GridHeader =
  | string
  | { label: string; title?: string; align?: "right"; className?: string; filter?: boolean; fixed?: boolean };

/** Columns a person can switch off: the labels hidden now, and where to save a change. */
export type GridColumns = { hidden: string[]; save: (hidden: string[]) => Promise<unknown> };

const NONE = "(empty)";

/**
 * An OverlayPanel that closes on any press outside it or its button. PrimeReact's own outside click misses presses
 * after a click inside the panel, and presses on buttons that stop propagation, so the panel could stay open.
 */
function Popover({
  panel,
  anchor,
  children,
  className = "p-2",
}: {
  panel: React.RefObject<OverlayPanel | null>;
  anchor: React.RefObject<HTMLElement | null>;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.getElement()?.contains(t) || anchor.current?.contains(t)) return;
      panel.current?.hide();
    };
    // Capture: runs before anything on the page can stop the press.
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, [open, panel, anchor]);
  return (
    <OverlayPanel
      ref={panel}
      dismissable={false}
      onShow={() => setOpen(true)}
      onHide={() => setOpen(false)}
      appendTo={typeof document === "undefined" ? undefined : document.body}
      pt={{ content: { className } }}
    >
      {children}
    </OverlayPanel>
  );
}

/** A funnel in a column header: tick the values to show; nothing ticked shows them all. */
function ColumnFilter({
  label,
  options,
  picked,
  onChange,
}: {
  label: string;
  options: { value: string; count: number }[];
  picked: string[];
  onChange: (next: string[]) => void;
}) {
  const panel = useRef<OverlayPanel>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [find, setFind] = useState("");
  const listed = find ? options.filter((o) => o.value.toLowerCase().includes(find.toLowerCase())) : options;
  const flip = (v: string) => onChange(picked.includes(v) ? picked.filter((p) => p !== v) : [...picked, v]);
  return (
    <>
      <button
        ref={button}
        type="button"
        // The header itself sorts when clicked: the funnel must not.
        onClick={(e) => {
          e.stopPropagation();
          panel.current?.toggle(e);
        }}
        onKeyDown={(e) => e.stopPropagation()}
        className={`-mr-1 flex h-5 w-4 cursor-pointer items-center justify-center rounded hover:bg-foreground/10 ${picked.length ? "text-primary" : "text-muted"}`}
        aria-label={picked.length ? `Filter ${label} (${picked.length} chosen)` : `Filter ${label}`}
        title={picked.length ? picked.join(", ") : `Filter ${label}`}
      >
        <i className={`pi ${picked.length ? "pi-filter-fill" : "pi-filter"} text-[10px]`} aria-hidden />
      </button>
      <Popover panel={panel} anchor={button}>
        {/* The panel sits in the header in React's tree: its clicks must not sort the column either. */}
        <div className="w-56 text-sm" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {options.length > 8 && (
            <InputText value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label={`Find a ${label} value`} className="mb-2 w-full" />
          )}
          <div className="max-h-64 overflow-y-auto">
            {listed.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-foreground/5">
                <input type="checkbox" checked={picked.includes(o.value)} onChange={() => flip(o.value)} className="accent-current" />
                <span className={`min-w-0 flex-1 truncate ${o.value === NONE ? "text-muted italic" : ""}`}>{o.value}</span>
                <span className="text-xs tabular-nums text-muted">{o.count}</span>
              </label>
            ))}
            {!listed.length && <p className="px-2 py-1.5 text-muted">Nothing matches.</p>}
          </div>
          {picked.length > 0 && (
            <button type="button" onClick={() => onChange([])} className="mt-1 w-full cursor-pointer rounded px-2 py-1.5 text-left text-xs font-medium text-primary hover:bg-foreground/5">
              Show all
            </button>
          )}
        </div>
      </Popover>
    </>
  );
}

/** A cog that lists the columns: untick one to hide it. */
function ColumnPicker({
  labels,
  hidden,
  onChange,
}: {
  labels: string[];
  hidden: string[];
  onChange: (next: string[]) => void;
}) {
  const panel = useRef<OverlayPanel>(null);
  const button = useRef<HTMLButtonElement>(null);
  const flip = (l: string) => onChange(hidden.includes(l) ? hidden.filter((h) => h !== l) : [...hidden, l]);
  const off = labels.filter((l) => hidden.includes(l)).length;
  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={(e) => panel.current?.toggle(e)}
        className={`flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-foreground/10 ${off ? "text-primary" : "text-muted"}`}
        aria-label={off ? `Columns (${off} hidden)` : "Columns"}
        title={off ? `Columns (${off} hidden)` : "Columns"}
      >
        <i className="pi pi-cog text-sm" aria-hidden />
      </button>
      <Popover panel={panel} anchor={button}>
        <div className="w-52 text-sm">
          <p className="px-2 pb-1 pt-0.5 text-xs font-medium text-muted">Columns</p>
          {labels.map((l) => (
            <label key={l} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-foreground/5">
              <input type="checkbox" checked={!hidden.includes(l)} onChange={() => flip(l)} className="accent-current" />
              <span className="min-w-0 flex-1 truncate">{l}</span>
            </label>
          ))}
          {off > 0 && (
            <button
              type="button"
              onClick={() => onChange(hidden.filter((h) => !labels.includes(h)))}
              className="mt-1 w-full cursor-pointer rounded px-2 py-1.5 text-left text-xs font-medium text-primary hover:bg-foreground/5"
            >
              Show all
            </button>
          )}
        </div>
      </Popover>
    </>
  );
}

/** The visible text of a cell, so a column can be sorted and searched without every table spelling out its values. */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode; title?: unknown; "aria-label"?: unknown };
    const inner = Children.toArray(props.children).map(textOf).join(" ").trim();
    // A name behind an icon or initials (a title or label) is searchable too.
    const named = [props.title, props["aria-label"]].filter((v): v is string => typeof v === "string");
    return [inner, ...named].filter(Boolean).join(" ");
  }
  return "";
}

const asSortValue = (text: string): string | number => {
  const t = text.trim();
  if (/^-?\d+([.,]\d+)?$/.test(t)) return Number(t.replace(",", "."));
  // Dates are written dd/mm/yyyy (maybe after a weekday): sorted as yyyy-mm-dd, so they go in date order.
  const date = /^(?:[A-Za-z]{3},? )?(\d{2})\/(\d{2})\/(\d{4})(.*)$/.exec(t);
  if (date) return `${date[3]}-${date[2]}-${date[1]}${date[4]!.toLowerCase()}`;
  return t.toLowerCase();
};

const PAGE = 20;
/** How long a removed row takes to fade and collapse (keep in step with `row-leaving` in globals.css). */
const LEAVE_MS = 350;

/**
 * A PrimeReact DataTable for rows whose cells are built on the server: click a header to sort, search the rows,
 * and page through long lists. Rows with details can be opened by clicking them (links and buttons inside keep working).
 */
export function DataGrid({
  headers,
  rows,
  empty = "Nothing here.",
  actionsWidth,
  plain,
  flush,
  noHeader,
  alwaysSearch,
  toolbar,
  pageSize = PAGE,
  columns,
}: {
  headers: GridHeader[];
  rows: GridRow[];
  empty?: ReactNode;
  actionsWidth?: string;
  /** No card around the table, and no search box, for a grid inside another one. */
  plain?: boolean;
  /** No card around the table: it sits flush inside a box that already has one (like TabCard). */
  flush?: boolean;
  noHeader?: boolean;
  /** Show the search box even for short lists (normally only above 8 rows). */
  alwaysSearch?: boolean;
  /** Shown on the right of the search bar, in place of the row count. */
  toolbar?: ReactNode;
  /** Rows per page; longer lists get a pager under them. */
  pageSize?: number;
  /** Give it to put a cog in the search bar for switching columns off (remembered through `save`). */
  columns?: GridColumns;
}) {
  const [expanded, setExpanded] = useState<DataTableExpandedRows>({});
  const [query, setQuery] = useState("");
  const expandable = rows.some((r) => r.details);
  const hasActions = rows.some((r) => r.actions);

  // Each row carries the text and the sort value of every cell.
  const prepared = useMemo(
    () =>
      rows.map((r) => {
        const texts = r.cells.map(textOf);
        const sortBy: Record<string, string | number> = {};
        texts.forEach((t, i) => {
          const given = r.sort?.[i];
          sortBy[`c${i}`] = given !== undefined && given !== null ? given : asSortValue(t);
        });
        // The values each filterable column can be filtered by: given, or the cell's text.
        const values = texts.map((t, i) => {
          const given = r.filter?.[i];
          const list = given === undefined ? [t.trim()] : Array.isArray(given) ? given : [given ?? ""];
          const clean = list.map((v) => v.trim()).filter(Boolean);
          return clean.length ? clean : [NONE];
        });
        return { ...r, _search: [...texts, r.search ?? ""].join(" ").toLowerCase(), _sort: sortBy, _values: values };
      }),
    [rows],
  );

  // Column filters: per column, the values ticked (none ticked shows everything). They stay when the tab changes.
  const [picked, setPicked] = useState<Record<number, string[]>>({});
  const filterable = headers.map((h) => typeof h !== "string" && !!h.filter);
  const options = useMemo(
    () =>
      headers.map((_, i) => {
        if (!filterable[i]) return [];
        const count = new Map<string, number>();
        for (const r of prepared) for (const v of new Set(r._values[i])) count.set(v, (count.get(v) ?? 0) + 1);
        // A value ticked earlier stays listed (at 0) so it can be unticked.
        for (const v of picked[i] ?? []) if (!count.has(v)) count.set(v, 0);
        return [...count]
          .map(([value, n]) => ({ value, count: n }))
          .sort((a, b) => Number(a.value === NONE) - Number(b.value === NONE) || a.value.localeCompare(b.value));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- filterable follows headers
    [headers, prepared, picked],
  );
  const active = Object.entries(picked).filter(([, v]) => v.length) as [string, string[]][];

  // Columns switched off with the cog. Shown at once, saved in the background.
  const labelOf = (h: GridHeader) => (typeof h === "string" ? h : h.label);
  const [hidden, setHidden] = useState<string[]>(columns?.hidden ?? []);
  const [, startSaving] = useTransition();
  const hideable = columns
    ? headers.filter((h) => labelOf(h) !== "" && !(typeof h !== "string" && h.fixed)).map(labelOf)
    : [];
  const isHidden = (h: GridHeader) => hideable.includes(labelOf(h)) && hidden.includes(labelOf(h));
  const changeHidden = (next: string[]) => {
    setHidden(next);
    // A hidden column's filter would keep removing rows nobody can see why: it goes too.
    setPicked((p) => Object.fromEntries(Object.entries(p).filter(([i]) => !next.includes(labelOf(headers[Number(i)] ?? "")))));
    startSaving(async () => {
      await columns?.save(next);
    });
  };

  // A row that disappears after an action (finish, delete, ...) is kept for a moment as a "ghost" that fades and
  // collapses, so the removal can be seen. Changing the list itself (another tab, filter or page) shows no ghosts.
  const pathname = usePathname();
  const view = `${pathname}?${useSearchParams().toString()}`;
  type Prepared = (typeof prepared)[number];
  const [seen, setSeen] = useState({ view, rows: prepared });
  const [ghosts, setGhosts] = useState<{ row: Prepared; at: number }[]>([]);
  if (seen.rows !== prepared) {
    const keys = new Set(prepared.map((r) => String(r.key)));
    const gone =
      seen.view === view
        ? seen.rows.flatMap((r, at) => (keys.has(String(r.key)) ? [] : [{ row: r, at }]))
        : [];
    setSeen({ view, rows: prepared });
    setGhosts(gone);
  }
  useEffect(() => {
    if (!ghosts.length) return;
    const t = setTimeout(() => setGhosts([]), LEAVE_MS);
    return () => clearTimeout(t);
  }, [ghosts]);

  const withGhosts = useMemo(() => {
    const list: (Prepared & { _leaving?: boolean })[] = [...prepared];
    for (const g of [...ghosts].sort((a, b) => a.at - b.at)) {
      list.splice(Math.min(g.at, list.length), 0, { ...g.row, _leaving: true });
    }
    return list;
  }, [prepared, ghosts]);
  // Every word typed must be found somewhere in the row, in any column ("edin zujo", "bingo weekly").
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = withGhosts.filter(
    (r) =>
      (!words.length || words.every((w) => r._search.includes(w))) &&
      active.every(([i, want]) => r._values[Number(i)]?.some((v) => want.includes(v))),
  );
  const searchable = !plain && !noHeader && (alwaysSearch || rows.length > 8);

  const picker =
    columns && hideable.length > 0 && !noHeader ? (
      <ColumnPicker labels={hideable} hidden={hidden} onChange={changeHidden} />
    ) : null;

  const toggle = (key: string | number) =>
    setExpanded((cur) => {
      const next = { ...cur };
      if (next[String(key)]) delete next[String(key)];
      else next[String(key)] = true;
      return next;
    });

  return (
    <div className={`${flush ? "" : plain ? "" : "card overflow-hidden"} ${noHeader ? "[&_thead]:hidden" : ""}`}>
      {searchable && (
        <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
          <InputText
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search this list"
            aria-label="Search this list"
            className="w-64 max-w-full"
          />
          {active.length > 0 && (
            <button
              type="button"
              onClick={() => setPicked({})}
              className="mr-auto flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-foreground/5"
            >
              <i className="pi pi-filter-slash text-[10px]" aria-hidden />
              Clear filters ({active.length})
            </button>
          )}
          {toolbar ?? (
            <span className="text-xs text-muted">
              {shown.length === rows.length ? `${rows.length} rows` : `${shown.length - ghosts.length} of ${rows.length}`}
            </span>
          )}
        </div>
      )}
      <DataTable
        value={shown}
        dataKey="key"
        size="small"
        emptyMessage={query ? "Nothing matches your search." : empty}
        expandedRows={expanded}
        removableSort
        paginator={!plain && shown.length > pageSize}
        rows={pageSize}
        paginatorTemplate="PrevPageLink PageLinks NextPageLink"
        onRowToggle={(e: DataTableRowToggleEvent) => setExpanded(e.data as DataTableExpandedRows)}
        rowExpansionTemplate={(row: GridRow) => <div className="px-2 py-1">{row.details}</div>}
        onRowClick={(e) => {
          const target = e.originalEvent.target as HTMLElement;
          if (target.closest("a,button,select,input,dialog,.p-component:not(.p-datatable)")) return;
          const row = e.data as GridRow;
          if (row.details) toggle(row.key);
        }}
        rowClassName={(row: GridRow & { _leaving?: boolean }) =>
          `transition-opacity has-data-pending:opacity-50 ${row.details ? "cursor-pointer" : ""} ${row.tone ? `row-${row.tone}` : ""} ${row._leaving ? "row-leaving" : ""}`
        }
        tableStyle={{ minWidth: "100%" }}
      >
        {expandable && <Column expander={(row: GridRow) => !!row.details} style={{ width: "3rem" }} />}
        {headers.map((h, i) => {
          const header = typeof h === "string" ? { label: h } : h;
          if (isHidden(h)) return null;
          return (
            <Column
              key={i}
              // A stable key: when a column is hidden, PrimeReact must not reuse its (memoised) cells for the next one.
              columnKey={`c${i}`}
              header={
                <span className="inline-flex items-center gap-0.5">
                  {header.title ? <span title={header.title}>{header.label}</span> : header.label}
                  {header.filter && !noHeader && (
                    <ColumnFilter
                      label={header.label}
                      options={options[i] ?? []}
                      picked={picked[i] ?? []}
                      onChange={(next) => setPicked((p) => ({ ...p, [i]: next }))}
                    />
                  )}
                </span>
              }
              align={header.align}
              className={header.className}
              sortable={!noHeader && header.label !== ""}
              sortField={`_sort.c${i}`}
              body={(row: GridRow & { _leaving?: boolean }) => (row._leaving ? <GhostCell>{row.cells[i]}</GhostCell> : row.cells[i])}
            />
          );
        })}
        {/* The last column holds the row buttons, and the column picker in its header. */}
        {(hasActions || picker) && (
          <Column
            columnKey="actions"
            header={picker ?? undefined}
            // The cog sits at the far right edge, however wide this column ends up.
            alignHeader="right"
            pt={{ headerContent: { className: "justify-end w-full pr-2" } }}
            // Pinned to the right edge, so the cog stays in view when the table is wider than the page and scrolls.
            headerClassName={picker ? "sticky right-0 z-[1] shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.2)]" : undefined}
            body={(row: GridRow & { _leaving?: boolean }) => {
              const buttons = <div className="flex items-center justify-end gap-2">{row.actions}</div>;
              return row._leaving ? <GhostCell>{buttons}</GhostCell> : buttons;
            }}
            style={{ width: actionsWidth }}
          />
        )}
      </DataTable>
    </div>
  );
}

/** The content of a cell in a row that is leaving: it collapses in height while the row fades (see globals.css). */
function GhostCell({ children }: { children: ReactNode }) {
  return (
    <div className="ghost-cell">
      <div className="ghost-inner">{children}</div>
    </div>
  );
}
