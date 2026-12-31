import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { action, plan, type Item, type Target } from "./andyPlan";
import { activeDevice, localRequest } from "../../lib/client";
import type { MappedWord } from "../../lib/transcriptMap";
import { uiText } from "../../lib/language";

const labels = {
  broll: "B-roll",
  repeat: "Powtórzenie", restart: "Falstart", aside: "Dygresja",
  shorten: "Do skrócenia", highlight: "Ważna wypowiedź", chapter: "Rozdział",
};

type Review = { status: string; completed: number; total: number; items: (Item & { sourceOnly?: boolean; textEn?: string })[] };
const messages: Record<string, string> = {
  failed: "Analiza nie powiodła się. Sprawdź dostęp do Andy AI i poprawność transkrypcji.",
  cancelling: "Potwierdzanie anulowania…", cancelled: "Anulowano.",
  unconfirmed: "Brak potwierdzenia anulowania. Sprawdź stan zadania w Andy AI.",
};
const stop = (id: string) => localRequest("POST", "/andy-review/" + id + "/cancel", {});

export function AndyReview({ target, words, seek, format }: {
  target?: Target;
  words: MappedWord[]; seek(time: number): void; format(time: number): string;
}) {
  const [choices, choose] = useState<Record<number, boolean>>({});
  const [result, report] = useState("");
  const [saving, setSaving] = useState(false);
  const [history, remember] = useState<{
    origin: Target; after: string; expected: string; redo: boolean;
  }>();
  const moving = useRef(false);
  const locked = useRef(false);
  const base = useRef("");
  const key = JSON.stringify([activeDevice, target]);
  const [review, setReview] = useState<Review>();
  const [open, setOpen] = useState(false);
  const current = useRef<{ id?: string; cancel: boolean } | null>(null);
  useEffect(() => {
    setReview(undefined);
    choose({});
    report("");
    return () => {
      const run = current.current;
      current.current = null;
      if (run?.id) void stop(run.id).catch(() => {});
    };
  }, [words, key]);

  const [query, setQuery] = useState("");
  const [visual, setVisual] = useState(false);
  async function start(vision = false) {
    setVisual(vision);
    if (current.current || saving) return;
    locked.current = false;
    base.current = key;
    choose({});
    report("");
    const run: { id?: string; cancel: boolean } = { cancel: false };
    current.current = run;
    setOpen(true);
    setReview({ status: "running", completed: 0, total: 0, items: [] });
    try {
      const input = words.filter(w => w.placements.length).map(({ word, placements, mediaId }) => ({
        ...(vision ? { from: word.start, to: word.end } : {}), text: word.text, start: placements[0]!.start, end: placements[0]!.end, source: mediaId,
      }));
      const { id } = await localRequest<{ id: string }>("POST", "/andy-review/start", vision ? { projectId: target?.projectId, words: input, query } : input);
      run.id = id;
      if (current.current !== run || run.cancel) await stop(id);
      while (current.current === run) {
        const next = await localRequest<Review>("GET", "/andy-review/" + id);
        if (current.current !== run) return;
        setReview({ ...next, items: next.items.map(item => item.kind === "broll"
          ? { ...item, text: uiText(item.text, item.textEn ?? "") } : item) });
        if (next.status !== "running" && next.status !== "cancelling") return;
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
    } catch {
      if (current.current !== run) return;
      if (run.id) void stop(run.id).catch(() => {});
      setReview({ status: run.id ? "unconfirmed" : "failed", completed: 0, total: 0, items: [] });
    } finally {
      if (current.current === run) current.current = null;
    }
  }
  function cancel() {
    const run = current.current;
    if (!run || run.cancel) return;
    run.cancel = true;
    setReview(prev => prev && { ...prev, status: "cancelling" });
    if (run.id) void stop(run.id).catch(() => {
      if (current.current === run) {
        run.cancel = false;
        setReview(prev => prev && { ...prev, status: "running" });
      }
    });
  }

  const canMove = history && target && !activeDevice && history.origin.projectId === target.projectId &&
    history.origin.branch === target.branch && history.origin.branchId === target.branchId &&
    history.expected === target.version;
  async function move() {
    if (!canMove || activeDevice || !target || !history || moving.current || saving || current.current) return;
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

  const selected = review?.items.filter((_, i) => choices[i]) ?? [];
  const editable = target && !activeDevice && base.current === key && review?.status === "complete";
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

  const busy = review?.status === "running" || review?.status === "cancelling";
  return <section aria-label="Andy AI" className="shrink-0 border-b border-line px-3 py-2 text-xs">
    <div className="flex items-center justify-between gap-2">
      <button type="button" className="btn-quiet" disabled={busy || saving} onClick={() => start()}>
        Andy AI · {busy ? "Analiza…" : "Zaproponuj montaż"}
      </button>
      {busy ? <button type="button" className="btn-ghost" onClick={cancel}
        disabled={review.status === "cancelling"}>Anuluj</button> :
        review && <button type="button" className="btn-ghost" aria-expanded={open}
          onClick={() => setOpen(!open)}>{open ? "Zwiń" : "Pokaż"}</button>}
    </div>
    {target && !activeDevice && <div className="flex items-center gap-2 py-1">
      <input className="min-w-0 flex-1 rounded bg-raised px-2 py-1" maxLength={512}
        aria-label="Szukaj ujęć" placeholder="Szukaj ujęć" value={query} disabled={busy || saving}
        onChange={e => setQuery(e.target.value)} />
      <button type="button" className="btn-quiet" disabled={busy || saving || !words.length}
        onClick={() => start(true)}>{query.trim() ? "Szukaj" : "Zaproponuj B-roll"}</button>
    </div>}
    {canMove && <button type="button" className="btn-quiet" disabled={saving || busy} onClick={move}>
      {history.redo ? "Ponów" : "Cofnij"} zmiany Andy AI
    </button>}
    {result && <div role="status">{result}</div>}
    {open && review && <>
      <div role="status" className="text-muted py-1">
        {review.status === "running" ? <>{visual ? "Analiza ujęć" : "Analiza transkrypcji"} {review.completed} / {review.total || "…"}
          <progress className="w-full" max={review.total || 1} value={review.total ? review.completed : undefined} /></> :
          review.status === "complete" ? <>Propozycje ({review.items.length}) · Kliknij, aby przejść do nagrania.</> :
          messages[review.status]}
      </div>
      <div className="max-h-48 overflow-y-auto">
        {review.items.map((item, index) => item.sourceOnly ?
          <div className="px-2 py-2" key={index}>{labels[item.kind]} · {item.text}</div> : <div key={index}><button type="button" onClick={() => seek(item.start)}
          className="block w-full rounded px-2 py-2 text-left hover:bg-raised">
          <span className="flex justify-between gap-2 font-medium">
            {labels[item.kind]} <span className="tabular-nums text-muted">{format(item.start)} – {format(item.end)}</span>
          </span>
          <span className="mt-1 block text-fg">{item.text}</span>
        </button>
        {editable && <div className="flex flex-wrap items-center gap-2 px-2">
          <span>{action(item)} · {item.start.toFixed(3)}{item.kind !== "chapter" && item.kind !== "highlight" && item.kind !== "broll" && " – " + item.end.toFixed(3)} s</span>
          {[true, false].map(value => <button key={String(value)} type="button" className="btn-quiet"
            disabled={locked.current} aria-pressed={choices[index] === value}
            onClick={() => { choose({ ...choices, [index]: value }); report(""); }}>
            {choices[index] === value && "✓ "}{value ? "Akceptuj" : "Odrzuć"}
          </button>)}
        </div>}
        </div>)}
      </div>
      <div role="status">
        {editable ? <button type="button" className="btn-quiet" onClick={applySelected}
          disabled={!selected.length || locked.current}>Zastosuj wybrane ({selected.length})</button>
          : review.status === "complete" && "Tylko podgląd. Otwórz aktualny montaż lokalny."}
        {saving && "Zapisywanie…"}
      </div>
    </>}
  </section>;
}
