import { useEffect, useRef, useState } from "react";
import { localRequest } from "../../lib/client";
import type { MappedWord } from "../../lib/transcriptMap";

const labels = {
  repeat: "Powtórzenie", restart: "Falstart", aside: "Dygresja",
  shorten: "Do skrócenia", highlight: "Ważna wypowiedź", chapter: "Rozdział",
};
type Item = { kind: keyof typeof labels; text: string; start: number; end: number };
type Review = { status: string; completed: number; total: number; items: Item[] };
const messages: Record<string, string> = {
  failed: "Analiza nie powiodła się. Sprawdź dostęp do Andy AI i poprawność transkrypcji.",
  cancelling: "Potwierdzanie anulowania…", cancelled: "Anulowano.",
  unconfirmed: "Brak potwierdzenia anulowania. Sprawdź stan zadania w Andy AI.",
};
const stop = (id: string) => localRequest("POST", "/andy-review/" + id + "/cancel", {});

export function AndyReview({ words, seek, format }: {
  words: MappedWord[]; seek(time: number): void; format(time: number): string;
}) {
  const [review, setReview] = useState<Review>();
  const [open, setOpen] = useState(false);
  const current = useRef<{ id?: string; cancel: boolean } | null>(null);
  useEffect(() => {
    setReview(undefined);
    return () => {
      const run = current.current;
      current.current = null;
      if (run?.id) void stop(run.id).catch(() => {});
    };
  }, [words]);

  async function start() {
    if (current.current) return;
    const run: { id?: string; cancel: boolean } = { cancel: false };
    current.current = run;
    setOpen(true);
    setReview({ status: "running", completed: 0, total: 0, items: [] });
    try {
      const input = words.map(({ word, placements, mediaId }) => ({
        text: word.text, start: placements[0]!.start, end: placements[0]!.end, source: mediaId,
      }));
      const { id } = await localRequest<{ id: string }>("POST", "/andy-review/start", input);
      run.id = id;
      if (current.current !== run || run.cancel) await stop(id);
      while (current.current === run) {
        const next = await localRequest<Review>("GET", "/andy-review/" + id);
        if (current.current !== run) return;
        setReview(next);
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

  const busy = review?.status === "running" || review?.status === "cancelling";
  return <section aria-label="Andy AI" className="shrink-0 border-b border-line px-3 py-2 text-xs">
    <div className="flex items-center justify-between gap-2">
      <button type="button" className="btn-quiet" disabled={busy} onClick={start}>
        Andy AI · {busy ? "Analiza…" : "Zaproponuj montaż"}
      </button>
      {busy ? <button type="button" className="btn-ghost" onClick={cancel}
        disabled={review.status === "cancelling"}>Anuluj</button> :
        review && <button type="button" className="btn-ghost" aria-expanded={open}
          onClick={() => setOpen(!open)}>{open ? "Zwiń" : "Pokaż"}</button>}
    </div>
    {open && review && <>
      <div role="status" className="text-muted py-1">
        {review.status === "running" ? <>Analiza transkrypcji {review.completed} / {review.total || "…"}
          <progress className="w-full" max={review.total || 1} value={review.total ? review.completed : undefined} /></> :
          review.status === "complete" ? <>Propozycje ({review.items.length}) · Kliknij, aby przejść do nagrania.</> :
          messages[review.status]}
      </div>
      <div className="max-h-48 overflow-y-auto">
        {review.items.map((item, index) => <button key={index} type="button" onClick={() => seek(item.start)}
          className="block w-full rounded px-2 py-2 text-left hover:bg-raised">
          <span className="flex justify-between gap-2 font-medium">
            {labels[item.kind]} <span className="tabular-nums text-muted">{format(item.start)} – {format(item.end)}</span>
          </span>
          <span className="mt-1 block text-fg">{item.text}</span>
        </button>)}
      </div>
    </>}
  </section>;
}
