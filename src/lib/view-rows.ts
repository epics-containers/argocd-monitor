// Building a view's table cells from a poll result. Pure, so the column and
// sub-row rules are unit-tested without rendering.

import type { PollResult } from "@/api/view-poll";
import type { Renderer, ViewColumn, ViewConfig } from "@/api/views-config";
import { fillFromMap } from "@/lib/placeholders";
import { formatAge } from "@/lib/format";
import type { FieldValue, ViewRecord } from "@/lib/view-sources";
import type { ViewTarget } from "@/lib/view-targets";

export interface Cell {
  value: FieldValue;
  render: Renderer;
}

export interface SubRow {
  /** One per column; null where the column shows only on the first sub-row. */
  cells: (Cell | null)[];
  /** Fields of the record that no column shows, for the expanded view. */
  details: [string, FieldValue][];
}

const isSet = (v: FieldValue) =>
  v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0);

/** The pod row's sub-rows: one per record of the `rows: true` source (at
 *  least one), with placeholder and argocd columns on the first only. */
export function buildSubRows(view: ViewConfig, target: ViewTarget, result?: PollResult): SubRow[] {
  const rowSource = view.sources.find((s) => s.rows);
  const rowRecords = rowSource ? (result?.sources[rowSource.name]?.records ?? []) : [];
  const first = (name: string): ViewRecord | undefined => result?.sources[name]?.records?.[0];
  const count = Math.max(1, rowRecords.length);

  const shown = new Map<string, Set<string>>();
  for (const c of view.columns) {
    if ("from" in c) {
      if (!shown.has(c.from)) shown.set(c.from, new Set());
      shown.get(c.from)!.add(c.field);
    }
  }
  const remaining = (source: string, rec?: ViewRecord, prefix = ""): [string, FieldValue][] =>
    Object.entries(rec ?? {})
      .filter(([k, v]) => !shown.get(source)?.has(k) && isSet(v))
      .map(([k, v]) => [prefix + k, v]);

  const cell = (c: ViewColumn, i: number): Cell | null => {
    if ("value" in c) return i === 0 ? { value: fillFromMap(c.value, target.values), render: "text" } : null;
    if (c.from === "argocd") {
      return i === 0
        ? { value: result?.argocd?.[c.field as keyof NonNullable<PollResult["argocd"]>], render: c.field === "age" ? "date" : c.render }
        : null;
    }
    if (rowSource && c.from === rowSource.name) return { value: rowRecords[i]?.[c.field], render: c.render };
    return i === 0 ? { value: first(c.from)?.[c.field], render: c.render } : null;
  };

  return Array.from({ length: count }, (_, i) => {
    let details = rowSource ? remaining(rowSource.name, rowRecords[i]) : [];
    if (i === 0) {
      for (const s of view.sources) {
        if (s !== rowSource) details = details.concat(remaining(s.name, first(s.name), `${s.name}.`));
      }
    }
    return { cells: view.columns.map((c) => cell(c, i)), details };
  });
}

/** Text of a cell under its renderer. */
export function formatCell(value: FieldValue, render: Renderer): string {
  if (value === undefined || value === "") return "";
  switch (render) {
    case "count":
      return String(Array.isArray(value) ? value.length : value);
    case "short-sha":
      return String(value).slice(0, 7);
    case "date":
      return typeof value === "string" ? formatAge(value) : String(value);
    case "badge":
      return typeof value === "boolean" ? (value ? "yes" : "no") : String(value);
    default:
      return Array.isArray(value) ? value.join(", ") : String(value);
  }
}

const GOOD = new Set(["clean", "yes", "ok", "true", "healthy", "running", "synced"]);
const WARN = new Set(["dirty", "no", "false", "degraded", "outofsync", "warning", "progressing"]);
const BAD = new Set(["error", "failed", "missing", "crashloopbackoff"]);

/** Colour family for a badge's text. */
export function badgeTone(text: string): "good" | "warn" | "bad" | "neutral" {
  const t = text.toLowerCase();
  if (GOOD.has(t)) return "good";
  if (WARN.has(t)) return "warn";
  if (BAD.has(t)) return "bad";
  return "neutral";
}
