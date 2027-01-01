import { useEffect, useMemo } from "react";
import { type MediaAsset, type Timeline } from "@scarlet/timeline";
import { activeDevice } from "../../lib/client";
import { uiText as t } from "../../lib/language";
import { cutWords, sourceWords } from "../../lib/transcriptMap";
import { useTranscriptWindow } from "../../components/transcript/useTranscriptWindow";
import { active, reviewInput, reviewKey, sourceRevision, startReview, stopReview, useReview } from "../../components/transcript/analysisJobs";

const whole = { start: 0, end: Infinity };
export type Inputs = { media: MediaAsset[]; timeline: Timeline | null; source?: MediaAsset; projectId: string; scope: string };
export function useAnalysis({ media, timeline, source, projectId, scope }: Inputs, enabled: boolean, visual: boolean, inspect = false) {
  const local = !activeDevice && /Windows/i.test(navigator.userAgent);
  const load = local && (enabled || inspect);
  const page = useTranscriptWindow(load ? source : undefined, load ? timeline : null, media, whole);
  const token = source ? "source/" + source.id : timeline?.version ?? "";
  const revision = useMemo(() => sourceRevision(source ? [source] : media), [source, media]);
  const words = useMemo(() => {
    if (!load || page.loading || page.error || page.transcripts.some(t => t.aligning)) return [];
    const list = source && page.transcripts[0] ? sourceWords(page.transcripts[0]) :
      timeline ? cutWords(timeline, page.transcripts) : [];
    return list.filter(w => {
      const pos = w.placements[0]!;
      return pos.start < page.to && (pos.end > page.from || pos.start >= page.from);
    });
  }, [load, source, timeline, page.transcripts, page.loading, page.error, page.to, page.from]);
  const plans = useMemo(() => {
    const plan = (vision: boolean) => {
      const input = reviewInput(words, projectId, vision ? "" : undefined);
      return { input, key: words.length && token ? reviewKey(scope, token, revision, input) : "" };
    };
    return { dialogue: plan(false), shots: plan(true) };
  }, [words, token, scope, revision, projectId]);
  const dialogue = useReview(plans.dialogue.key, plans.dialogue.input);
  const shots = useReview(plans.shots.key, plans.shots.input);
  const second = visual && !source && media.some(m => m.kind === "video") && dialogue?.status === "complete";
  const plan = second ? plans.shots : plans.dialogue;
  const job = second ? shots : dialogue;
  const waiting = page.assets.some(m => !m.transcriptId && m.hasAudio !== false);
  useEffect(() => {
    if (enabled && load && plan.key && !job && !waiting) void startReview(plan.key, plan.input);
  }, [enabled, load, plan, job, waiting]);
  const state: "busy" | "blocked" | "done" | "issue" | undefined = !enabled ? undefined : !local ? "blocked" : page.error ? "issue" :
    page.loading ? "busy" : waiting || !plan.key ? "blocked" :
    !job || active(job) ? "busy" : job.status === "complete" ? "done" : "issue";
  const name = second ? "B-roll" : t("Dialog", "Dialogue");
  const message = !local ? t("Analizy Andy wymagają lokalnego projektu Windows.", "Andy analysis requires a local Windows project.") :
    page.error ? t("Błąd odczytu transkrypcji.", "Transcript read failed.") :
    page.loading ? t("Odczyt transkrypcji…", "Loading transcript…") :
    waiting || !plan.key ? t("Potrzebne są słowa. Sprawdź transkrypcję w multimediach lub pomiń analizę.", "Words required. Check transcription in Media or skip analysis.") :
    job?.status === "complete" ? name + " · " + t("Gotowe propozycje", "Suggestions ready") + " · " + job.items.length :
    job?.status === "cancelled" ? t("Anulowano", "Cancelled") :
    job?.status === "cancelling" ? t("Anulowanie…", "Cancelling…") :
    job?.status === "unconfirmed" ? t("Nieznany stan. Sprawdź zadanie w Andy przed ponowieniem.", "Unknown status. Check Andy before retrying.") :
    job?.status === "expired" ? t("Zadanie wygasło.", "Job expired.") :
    state === "issue" ? t("Analiza nie powiodła się. Sprawdź dostęp do Andy.", "Analysis failed. Check access to Andy.") :
    name + " · " + (job?.completed ?? 0) + " / " + (job?.total || "…");
  return { state, message, job, words, revision, token, local,
    cancel: () => void stopReview(plan.key),
    retry: () => page.error ? page.retry() : void startReview(plan.key, plan.input, true) };
}
