import { createPortal } from "react-dom";
import { useLocalText } from "../../lib/localChoice";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { action, plan, type Item, type Target } from "./andyPlan";
import { activeDevice, localRequest } from "../../lib/client";
import type { MappedWord } from "../../lib/transcriptMap";
import { active, reviewInput, reviewKey, startReview, stopReview, useReview } from "./analysisJobs";
import { uiText } from "../../lib/language";

const labels = {
  broll: "B-roll",
  repeat: "Powtórzenie", restart: "Falstart", aside: "Dygresja",
  shorten: "Do skrócenia", highlight: "Ważna wypowiedź", chapter: "Rozdział",
};

const reasons: Record<Item["kind"], string> = {
  repeat: uiText("Sprawdź, czy treść się powtarza.", "Check for repeated content."),
  restart: uiText("Sprawdź ponowny początek wypowiedzi.", "Check the restarted phrase."),
  aside: uiText("Oceń, czy dygresja wspiera temat.", "Check whether this aside supports the topic."),
  shorten: uiText("Oceń tempo tego fragmentu.", "Review the pacing of this passage."),
  highlight: uiText("Kandydat na znacznik ważnej wypowiedzi.", "Candidate for a highlight marker."),
  chapter: uiText("Możliwa zmiana tematu.", "Possible topic change."),
  broll: uiText("Ujęcie do porównania z wypowiedzią.", "Compare this shot with the dialogue."),
};

const messages: Record<string, string> = {
  expired: uiText("Zadanie wygasło. Ponów analizę.", "Job expired. Retry analysis."),
  failed: "Analiza nie powiodła się. Sprawdź dostęp do Andy AI i poprawność transkrypcji.",
  cancelling: "Potwierdzanie anulowania…", cancelled: "Anulowano.",
  unconfirmed: "Brak potwierdzenia anulowania. Sprawdź stan zadania w Andy AI.",
};
type Entry = { key: string; stage: string; profile: string; query?: string; version: string; status: string };
export function historyEntries(raw: string | null): Entry[] {
  try {
    const data: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(data) ? data.filter(row => row && typeof row.key === "string" &&
      typeof row.stage === "string" && typeof row.profile === "string" && typeof row.status === "string" &&
      typeof row.version === "string" && (row.query === undefined || typeof row.query === "string")).slice(-30) : [];
  } catch { return []; }
}

export function AndyReview({ target, words, seek, format, context, dock, resultsHost }: {
  resultsHost?: HTMLDivElement | null;
  dock?: { stage: string; profile: string; history: string; describe?: (stage: string, profile: string) => string };
  context?: { scope: string; version: string; revision: string };
  target?: Target;
  words: MappedWord[]; seek(time: number): void; format(time: number): string;
}) {
  const [saved, write] = useLocalText(dock?.history ?? "scarlet.andy.unused");
  const entries = useMemo(() => historyEntries(saved), [saved]);
  const [stale, setStale] = useState(false);
  const [category, filter] = useState<string>();
  const [choices, choose] = useState<Record<number, boolean>>({});
  const [result, report] = useState("");
  const [saving, setSaving] = useState(false);
  const [history, remember] = useState<{
    origin: Target; after: string; expected: string; redo: boolean;
  }>();
  const moving = useRef(false);
  const locked = useRef(false);
  const [query, setQuery] = useState("");
  const [choice, select] = useState<string>();
  const [open, setOpen] = useState(!!dock);
  const [session] = useState(() => crypto.randomUUID());
  const visual = choice !== undefined;
  const input = useMemo(() => reviewInput(words, target?.projectId, choice), [words, target?.projectId, choice]);
  const key = useMemo(() => activeDevice ? "" : context
    ? reviewKey(context.scope, context.version, context.revision, input)
    : session + JSON.stringify([target, input]), [context?.scope, context?.version, context?.revision, input, session, target]);
  const raw = useReview(key, input);
  const review = raw && { ...raw, items: raw.items.map(item => item.kind === "broll"
    ? { ...item, text: uiText(item.text, item.textEn ?? "") } : item) };
  const busy = active(raw);
  const [selectedKey, bind] = useState(key);
  useEffect(() => {
    bind(key);
    filter(undefined);
    choose({});
    report("");
    locked.current = false;
  }, [key]);
  function start(vision = false) {
    if (busy || saving || activeDevice || !words.length) return;
    const search = vision ? query.trim() : undefined;
    const request = reviewInput(words, target?.projectId, search);
    const id = context ? reviewKey(context.scope, context.version, context.revision, request)
      : session + JSON.stringify([target, request]);
    if (dock && context) write(JSON.stringify([...entries.filter(row => row.key !== id), {
      key: id, stage: dock.stage, profile: dock.profile, query: search, version: context.version, status: "running",
    }].slice(-30)));
    setStale(false);
    filter(undefined);
    select(search);
    setOpen(true);
    void startReview(id, request, true);
  }
  useEffect(() => {
    if (!dock || !raw || !entries.some(row => row.key === key && row.status !== raw.status)) return;
    write(JSON.stringify(entries.map(row => row.key === key ? { ...row, status: raw.status } : row)));
  }, [dock, key, raw, entries, write]);
  function cancel() { void stopReview(key); }

  const canMove = history && target && !activeDevice && history.origin.projectId === target.projectId &&
    history.origin.branch === target.branch && history.origin.branchId === target.branchId &&
    history.expected === target.version;
  async function move() {
    if (!canMove || activeDevice || !target || !history || moving.current || saving || busy) return;
    moving.current = true;
    setSaving(true);
    try {
      const version = history.redo ? history.after : history.origin.version;
      const saved = await localRequest<{ project: { head: string } }>("POST",
        "/projects/" + encodeURIComponent(target.projectId) + "/versions/" + encodeURIComponent(version) + "/restore",
        { branch: target.branch, branchId: target.branchId, expectedHead: history.expected });
      remember({ ...history, expected: saved.project.head, redo: !history.redo });
    } catch {
      report("Nie potwierdzono operacji. Sprawdź historię.");
    } finally {
      moving.current = false;
      setSaving(false);
    }
  }

  const selected = review?.items.filter((item, i) => !item.sourceOnly && choices[i]) ?? [];
  const editable = words.length > 0 && target && !activeDevice && selectedKey === key && review?.status === "complete";
  async function applySelected() {
    if (!editable || !target || activeDevice || saving || locked.current || !selected.length) return;
    let body;
    try {
      body = plan(target, selected);
    } catch (error) {
      report((error as Error).message);
      return;
    }
    report("");
    locked.current = true;
    setSaving(true);
    try {
      const response = await invoke<{ change: { state: string; appliedVersion?: string; toVersion: string }; notApplied?: unknown }>("andy_apply", {
        plan: { projectId: target.projectId, duration: target.duration, branch: body.branch,
          branchId: body.branchId, fromVersion: body.fromVersion, ops: body.ops },
      });
      if (!response.notApplied && response.change.state === "approved") {
        const after = response.change.appliedVersion ?? response.change.toVersion;
        remember({ origin: target, after, expected: after, redo: false });
        report("Zapisano.");
      } else report("Nie potwierdzono zmian. Sprawdź historię i ponów analizę.");
    } catch (error) {
      if (error === "cancelled") {
        locked.current = false;
        report("Anulowano. Nie zapisano zmian.");
        return;
      }
      report(error === "mix_changed"
        ? "Montaż zmienił się. Nic nie zapisano. Ponów analizę."
        : "Nie potwierdzono zapisu. Sprawdź historię i ponów analizę.");
    } finally {
      setSaving(false);
    }
  }


  const results = words.length > 0 && open && review && <>
      <div role="status" className="text-muted py-1">
        {review.status === "running" ? <>{visual ? "Analiza ujęć" : "Analiza transkrypcji"} {review.completed} / {review.total || "…"}
          <progress className="w-full" max={review.total || 1} value={review.total ? review.completed : undefined} /></> :
          review.status === "complete" ? <>Propozycje ({review.items.length}) · Kliknij, aby przejść do nagrania.</> :
          messages[review.status]}
      </div>
      {review.items.length > 1 && <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={!category} onClick={() => filter(undefined)}>{uiText("Wszystkie", "All")}</button>
        {[...new Set(review.items.map(item => item.kind))].map(kind =>
          <button type="button" key={kind} aria-pressed={category === kind} onClick={() => filter(kind)}>{labels[kind]}</button>)}
      </div>}
      <div className="max-h-48 overflow-y-auto">
        {review.items.map((item, index) => category && item.kind !== category ? null : item.sourceOnly ?
          <div className="px-2 py-2" key={index}>{labels[item.kind]} · {item.text}</div> : <div key={index}><button type="button" onClick={() => seek(item.start)}
          className="block w-full rounded px-2 py-2 text-left hover:bg-raised">
          <span className="flex justify-between gap-2 font-medium">
            {labels[item.kind]} <span className="tabular-nums text-muted">{format(item.start)} – {format(item.end)}</span>
          </span>
          <span className="mt-1 block text-fg">{item.text}</span>
          <span className="block text-muted">{reasons[item.kind]}</span>
        </button>
        {editable && <div className="flex flex-wrap items-center gap-2 px-2">
          <span>{action(item)} · {item.start.toFixed(3)}{item.kind !== "chapter" && item.kind !== "highlight" && item.kind !== "broll" && " – " + item.end.toFixed(3)} s</span>
          {[true, false].map(value => <button key={String(value)} type="button" className="btn-quiet"
            disabled={locked.current || saving} aria-pressed={choices[index] === value}
            onClick={() => { choose({ ...choices, [index]: value }); report(""); }}>
            {choices[index] === value && "✓ "}{value ? "Akceptuj" : "Odrzuć"}
          </button>)}
        </div>}
        </div>)}
      </div>
      <div role="status">
        {editable ? <button type="button" className="btn-quiet" onClick={applySelected}
          disabled={!selected.length || locked.current || saving}>Zastosuj wybrane ({selected.length})</button>
          : review.status === "complete" && "Tylko podgląd. Otwórz aktualny montaż lokalny."}
        {saving && "Zapisywanie…"}
      </div>
  </>;
  return <section aria-label="Andy AI" className="shrink-0 border-b border-line px-3 py-2 text-xs">
    {dock && <div className="andy-history">
      <strong>{uiText("Historia zadań", "Task history")}</strong>
      {entries.length > 0 && <button type="button" onClick={() => write(null)}>{uiText("Wyczyść", "Clear")}</button>}
      {entries.map(row => <button type="button" key={row.key} disabled={!words.length || busy || saving || row.version !== context?.version}
        onClick={() => {
          const same = context && row.key === reviewKey(context.scope, context.version, context.revision,
            reviewInput(words, target?.projectId, row.query));
          setStale(!same);
          if (!same) return;
          select(row.query);
          setQuery(row.query ?? "");
          filter(undefined);
          setOpen(true);
        }}>
        {dock.describe?.(row.stage, row.profile) ?? [row.stage, row.profile].join(" · ")} · {row.query ?? uiText("Dialog", "Dialogue")}{row.query === "" && "B-roll"}
        {" · "}{row.version !== context?.version ? uiText("Inna wersja", "Other version") :
          row.status === "complete" ? "✓" : row.status === "running" ? "…" : messages[row.status]}
      </button>)}
      {stale && <span role="alert">{uiText("Zmienił się materiał. Ponów analizę.", "Source changed. Run analysis again.")}</span>}
      <small>{uiText("Wybierz analizę dialogu, zapytaj o ujęcie lub pozostaw pole puste dla B-roll.",
        "Choose dialogue analysis, describe a shot or leave the field empty for B-roll.")}</small>
    </div>}
    <div className="flex items-center justify-between gap-2">
      <button type="button" className="btn-quiet" disabled={busy || saving || !!activeDevice || !words.length} onClick={() => start()}>
        Andy AI · {busy ? "Analiza…" : "Zaproponuj montaż"}
      </button>
      {busy ? <button type="button" className="btn-ghost" onClick={cancel}
        disabled={review?.status === "cancelling"}>Anuluj</button> :
        review && <button type="button" className="btn-ghost" aria-expanded={open}
          onClick={() => setOpen(!open)}>{open ? "Zwiń" : "Pokaż"}</button>}
    </div>
    {target && !activeDevice && <div className="flex items-center gap-2 py-1">
      <input className="min-w-0 flex-1 rounded bg-raised px-2 py-1" maxLength={512}
        aria-label="Szukaj ujęć" placeholder="Szukaj ujęć" value={query} disabled={busy || saving || !!activeDevice}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && words.length) {
            e.preventDefault(); e.stopPropagation(); start(true);
          }
        }} onChange={e => setQuery(e.target.value)} />
      <button type="button" className="btn-quiet" disabled={busy || saving || !words.length}
        onClick={() => start(true)}>{query.trim() ? "Szukaj" : "Zaproponuj B-roll"}</button>
    </div>}
    {canMove && <button type="button" className="btn-quiet" disabled={saving || busy} onClick={move}>
      {history.redo ? "Ponów" : "Cofnij"} zmiany Andy AI
    </button>}
    {result && <div role="status">{result}</div>}
    {resultsHost && results ? createPortal(<>
      <strong>{uiText("Propozycje Andy AI", "Andy AI suggestions")}</strong>
      {results}
    </>, resultsHost) : results}
  </section>;
}
