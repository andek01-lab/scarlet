import type { TimelineOp } from "@scarlet/timeline";
import type { ProposeChangeRequest } from "@scarlet/shared";

export type Target = { projectId: string; branch: string; branchId?: string; version: string; duration: number };
export type Item = {
  kind: "repeat" | "restart" | "aside" | "shorten" | "broll" | "highlight" | "chapter";
  text: string; start: number; end: number;
};

export function action(item: Item) {
  switch (item.kind) {
    case "chapter": return "Rozdział";
    case "broll": return "B-roll";
    case "highlight": return "Znacznik";
    case "repeat": case "restart": case "aside": case "shorten": return "Wytnij ze wszystkich ścieżek";
    default: throw new Error("Nieznany typ propozycji.");
  }
}

export function plan(target: Target, selected: Item[]): ProposeChangeRequest {
  const { duration, version, branch, branchId } = target;
  if (!version || !branch || !Number.isFinite(duration) || !selected.length) throw new Error("Brak wersji lub wyboru.");
  const sorted = [...selected].sort((a, b) => a.start - b.start);
  const ops: TimelineOp[] = [];
  let previous = 0, removed = 0;
  for (const item of sorted) {
    const { start, end, text, kind } = item;
    action(item);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end || end > duration ||
        typeof text !== "string" || !text.trim()) throw new Error("Nieprawidłowy zakres lub opis.");
    if (start < previous) throw new Error("Wybrane fragmenty nakładają się.");
    previous = end;
    if (kind === "chapter" || kind === "highlight" || kind === "broll") {
      ops.push({ op: "addMarker", marker: { id: crypto.randomUUID(), time: start - removed,
        kind: kind === "chapter" ? "chapter" : "note", text: kind === "broll" ? "B-roll · " + text : text, resolved: false } });
    } else {
      removed += end - start;
      // Cut right to left in the original coordinates, then mark the resulting timeline.
      ops.unshift({ op: "rippleDelete", start, end });
    }
  }
  if (removed >= duration - 1e-8) throw new Error("Cięcia usunęłyby cały montaż.");
  return { branch, branchId, fromVersion: version, description: "Andy AI · wybrane zmiany (" + ops.length + ")",
    ops, autoApprove: false };
}
