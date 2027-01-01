import type { TimelineOp } from "@scarlet/timeline";
import { uiText } from "../../lib/language";

// Only the native confirmation handler may translate this into a muted video track.
type Overlay = { op: "insertBroll"; id: string; mediaId: string; sourceTime: number; start: number; end: number };

export type Target = { projectId: string; branch: string; branchId?: string; version: string; duration: number };
export type Item = {
  kind: "repeat" | "restart" | "aside" | "shorten" | "broll" | "highlight" | "chapter";
  text: string; start: number; end: number; mediaId?: string; sourceTime?: number; sourceOnly?: boolean;
};

export function action(item: Item) {
  switch (item.kind) {
    case "chapter": return "Rozdział";
    case "broll": return uiText("Wstaw B-roll bez dźwięku", "Insert muted B-roll");
    case "highlight": return "Znacznik";
    case "repeat": case "restart": case "aside": case "shorten": return "Wytnij ze wszystkich ścieżek";
    default: throw new Error("Nieznany typ propozycji.");
  }
}

export function plan(target: Target, selected: Item[]) {
  const { duration, version, branch, branchId } = target;
  if (!version || !branch || !Number.isFinite(duration) || !selected.length) throw new Error("Brak wersji lub wyboru.");
  const sorted = [...selected].sort((a, b) => a.start - b.start);
  const ops: (TimelineOp | Overlay)[] = [];
  let previous = 0, removed = 0;
  for (const item of sorted) {
    const { start, end, text, kind } = item;
    action(item);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end || end > duration ||
        typeof text !== "string" || !text.trim()) throw new Error("Nieprawidłowy zakres lub opis.");
    if (start < previous) throw new Error("Wybrane fragmenty nakładają się.");
    previous = end;
    if (kind === "broll") {
      const { mediaId, sourceTime } = item;
      if (item.sourceOnly || !mediaId || !/^[a-zA-Z0-9_-]+$/.test(mediaId) || sourceTime == null ||
          !Number.isFinite(sourceTime) || sourceTime < 0)
        throw new Error(uiText("Brak źródła B-roll. Ponów analizę.", "Missing B-roll source. Run analysis again."));
      ops.push({ op: "insertBroll", id: crypto.randomUUID(), mediaId, sourceTime,
        start: start - removed, end: end - removed });
    } else if (kind === "chapter" || kind === "highlight") {
      ops.push({ op: "addMarker", marker: { id: crypto.randomUUID(), time: start - removed,
        kind: kind === "chapter" ? "chapter" : "note", text, resolved: false } });
    } else {
      removed += end - start;
      // Cut right to left in the original coordinates, then mark the resulting timeline.
      ops.unshift({ op: "rippleDelete", start, end });
    }
  }
  if (removed >= duration - 1e-8) throw new Error("Cięcia usunęłyby cały montaż.");
  return { branch, branchId, fromVersion: version, description: "Andy AI · wybrane zmiany (" + ops.length + ")",
    ops, autoApprove: false as const };
}
