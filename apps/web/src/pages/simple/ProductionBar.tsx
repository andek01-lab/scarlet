import { ProfileSettings } from "./ProfileSettings";
import { preferences, presets, profileKey, recommend, type Id, type Plan } from "./profiles";
import { useEffect, useRef, useState } from "react";
import { useExportStatus, useExportWarning } from "../../components/review/ExportMenuItem";
import { uiText as t } from "../../lib/language";
import { useLocalText } from "../../lib/localChoice";
import { useAnalysis, type Inputs } from "./useAnalysis";
import { actionsFor, stages, workflow, type Stage, type Facts, type Decision } from "./workflow";
import "./production.css";

const names = {
  import: t("Import", "Import"), prepare: t("Przygotowanie", "Preparation"),
  analyse: t("Analizy", "Analysis"), edit: t("Montaż", "Editing"),
  finish: t("Wykończenie", "Finishing"), check: t("Kontrola", "Review"),
  export: t("Eksport", "Export"),
};
const states = {
  done: t("Ukończono", "Complete"), busy: t("W toku", "In progress"),
  ready: t("Dostępne", "Available"), optional: t("Opcjonalne", "Optional"),
  decision: t("Czeka na decyzję", "Decision needed"), blocked: t("Brak danych", "Waiting for input"),
  issue: t("Wymaga uwagi", "Needs attention"), skip: t("Pominięto", "Skipped"),
};
const labels = {
  media: t("Multimedia", "Media"), transcript: t("Transkrypcja", "Transcript"),
  project: t("Ustawienia projektu", "Project settings"), transitions: t("Przejścia", "Transitions"),
  learnings: t("Wnioski", "Learnings"), request: t("Przejdź do rozmowy", "Go to chat"),
  decision: t("Otwórz decyzję", "Open decision"), export: t("Eksportuj", "Export"),
  film: t("Wróć do filmu", "Return to video"),
};
type Action = keyof typeof labels;
type Props = Inputs & { pauseAnalysis: boolean } & Omit<Facts, "exported" | "exporting" | "interrupted"> & {
  scope: string; version: string; sources: string; inSource: boolean;
  onAction: (action: Action) => void;
};

function mark(value: string | null): Decision | undefined {
  return value === "done" || value === "skip" ? value : undefined;
}

export function ProductionBar({ media, timeline, source, projectId, pauseAnalysis, scope, version, sources, inSource, onAction, ...facts }: Props) {
  const key = "scarlet.production.v1/" + scope;
  const [mode, setMode] = useLocalText(key + "/mode");
  const [analysis, setAnalysis] = useLocalText(key + "/analysis/" + sources + "/" + (source?.id ?? version));
  const [finish, setFinish] = useLocalText(key + "/finish/" + version);
  const [check, setCheck] = useLocalText(key + "/check/" + version);
  const [analysisHint, setAnalysisHint] = useLocalText(key + "/analysisHint");
  const [finishHint, setFinishHint] = useLocalText(key + "/finishHint");
  const [collapsed, setCollapsed] = useLocalText(key + "/collapsed");
  const ai = mode === "ai";
  const [vision, setVision] = useLocalText(key + "/vision");
  const [raw, write] = useLocalText(profileKey(scope));
  const { id, edits } = preferences(raw);
  const plan = id ? edits[id] ?? presets[id] : {
    ...presets.custom, dialogue: analysisHint !== "off", vision: vision === "on", finish: finishHint !== "off",
  };
  function save(target: Id, value?: Plan) {
    write(JSON.stringify({ id: target, edits: value ? { ...edits, [target]: value } : edits }));
  }
  const automatic = ai && !pauseAnalysis && plan.dialogue && !analysis && !facts.importing;
  const run = useAnalysis({ media, timeline, source, projectId, scope }, automatic, plan.vision);
  const output = useExportStatus();
  const interrupted = !!useExportWarning();
  const { status, next } = workflow({ ...facts, exported: !!output.file, exporting: !!output.busy, interrupted },
    { ai, analysisState: run.state, suggestAnalysis: plan.dialogue, suggestFinish: plan.finish,
      analyse: mark(analysis), finish: mark(finish), check: mark(check) });
  const [open, show] = useState<Stage | "settings" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    sheet.current?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) show(null); };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);
  function close() { show(null); trigger.current?.focus({ preventScroll: true }); }
  function toggle(target: NonNullable<typeof open>, button: HTMLButtonElement) {
    trigger.current = button;
    show(open === target ? null : target);
  }
  const { files, ready, film, working, pending } = facts;
  const count = t("Gotowe pliki", "Ready files") + " · " + ready + "/" + files;
  const needFilm = t("Najpierw utwórz montaż. Same pliki w bibliotece nie tworzą filmu.", "Create an edit first. Files in the library alone do not form a video.");
  const needMedia = t("Dodaj nagrania lub poczekaj na przygotowanie pliku.", "Add footage or wait for a file to be ready.");
  const detail: Record<Stage, string> = {
    import: t("Dodaj nagrania lub folder. W ustawieniach projektu sprawdzisz format filmu.", "Add recordings or a folder. Check the video format in project settings."),
    prepare: count + ". " + (facts.issue ? t("Sprawdź błędy w multimediach.", "Check media for errors.") :
      t("W multimediach sprawdzisz przygotowanie i transkrypcję. Gotowe pliki są dostępne od razu.", "Check preparation and transcription in Media. Ready files are available immediately.")),
    analyse: run.state ? run.message : !ready ? needMedia : ai ? t("Otwórz transkrypcję. W panelu Andy AI wybierz analizę dialogu, wyszukiwanie ujęć lub B-roll. Potrzebne są słowa transkrypcji.", "Open the transcript. In Andy AI choose dialogue analysis, shot search or B-roll. Transcript words are required.")
      : t("Przeszukaj transkrypcję lub otwórz nagranie w multimediach i dodaj notatki. Bez mowy możesz pominąć analizę.", "Search the transcript or open a source in Media to take notes. Skip analysis for silent footage."),
    edit: working ? t("Trwa praca nad zmianami. Sprawdź postęp w rozmowie.", "Edits are in progress. Check the conversation.")
      : !ready && !film ? needMedia : ai ? t("Opisz zmianę w rozmowie lub otwórz propozycje Andy AI w transkrypcji.", "Describe an edit in chat or open Andy AI suggestions in the transcript.")
      : film ? t("Użyj osi czasu, aby sprawdzić zakres i poprawić cięcia. Porównaj zmiany przed decyzją.", "Use the timeline to inspect a range and adjust cuts. Compare changes before deciding.")
      : t("Wybierz ujęcia i zaznacz zakres na osi. Jeśli potrzebujesz pierwszego montażu z rozmowy, przełącz wskazówki na AI.", "Choose shots and mark a timeline range. Switch guidance to AI to request a first edit in chat."),
    finish: !film ? needFilm : ai ? t("Sprawdź przejścia lub poproś w rozmowie o napisy, korektę koloru albo dźwięku.", "Check transitions or ask in chat for captions, colour or audio adjustments.")
      : t("Sprawdź przejścia, obraz i dźwięk w podglądzie. Możesz pominąć ten etap.", "Check transitions, picture and sound in the preview. You can skip this stage."),
    check: pending ? t("Do sprawdzenia", "Needs review") + " · " + pending + ". " + t("Porównaj przed i po. Decyzję podejmij na karcie zmiany.", "Compare before and after. Decide on the edit card.")
      : !film ? needFilm : working ? t("Poczekaj na zakończenie zmian.", "Wait for edits to finish.") : t("Obejrzyj film. Sprawdź łączenia, napisy i poziom dźwięku. Potwierdzenie dotyczy tylko tej wersji.", "Play the video. Check joins, captions and sound levels. Confirmation applies to this version only."),
    export: interrupted ? t("Sprawdź przerwany lub nieudany eksport.", "Check the interrupted or failed export.")
      : output.busy ? t("Sprawdź postęp w oknie eksportu.", "Check progress in the export sheet.")
      : !film ? needFilm : output.file ? t("Wyeksportowano", "Exported") + " · " + output.file :
        t("Wybierz wideo, napisy, oś czasu lub YouTube. Sprawdź jakość, rozdzielczość i zakres.", "Choose video, captions, timeline or YouTube. Check quality, resolution and range."),
  };
  const stage = open && open !== "settings" ? open : null;
  const setMark = stage === "analyse" ? setAnalysis : stage === "finish" ? setFinish : stage === "check" ? setCheck : null;
  const modeName = ai ? t("Asysta AI", "AI assisted") : t("Ręcznie", "Manual");
  const nextText = (status[next] === "done" ? t("Gotowe", "Complete") : t("Dalej", "Next")) + " · " + names[next];
  return <div className="production" ref={root} onKeyDown={e => {
    if (open && e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); }
  }} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) show(null); }}>
    <nav aria-label={t("Etapy produkcji", "Production stages")}>
      {collapsed !== "yes" && <div className="production-steps">
        {stages.map((s, i) => <button key={s} type="button" aria-expanded={open === s}
          aria-current={s === next ? "step" : undefined} data-state={status[s]} title={names[s] + " · " + states[status[s]]}
          aria-label={names[s] + " · " + states[status[s]]} onClick={e => toggle(s, e.currentTarget)}>
          <span aria-hidden="true">{status[s] === "done" ? "✓" : status[s] === "skip" ? "–" : status[s] === "issue" ? "!" : status[s] === "busy" ? "…" : i + 1}</span>
          {names[s]}</button>)}
      </div>}
      <button type="button" className="production-next" aria-expanded={open === next} title={detail[next]}
        onClick={e => toggle(next, e.currentTarget)}>{nextText} →</button>
      <button type="button" aria-expanded={open === "settings"} title={t("Ustawienia wskazówek", "Guidance settings")}
        onClick={e => toggle("settings", e.currentTarget)}>{modeName} ▾</button>
    </nav>
    {open && <div className="production-sheet" ref={sheet} tabIndex={-1} role="region"
      aria-label={stage ? names[stage] : t("Ustawienia wskazówek", "Guidance settings")}>
      <div className="production-title"><strong>{stage ? names[stage] : t("Wskazówki produkcyjne", "Production guidance")}</strong>
        {stage && <span role="status">{states[status[stage]]}</span>}
        <button type="button" aria-label={t("Zamknij", "Close")} onClick={close}>×</button></div>
      {stage ? <>
        <p>{detail[stage]}</p>
        {id && stage === "edit" && <p>{t("Sprawdź pauzy od", "Review pauses from")} {plan.pause} s
          {plan.fillers && t(" oraz wypełniacze mowy", " and filler words")}.</p>}
        <button type="button" onClick={() => show("settings")}>{t("Zmień profil i ustawienia", "Change profile and settings")}</button>
        {stage === "analyse" && run.state && <div className="production-actions">
          {run.state === "busy" && run.job && <>
            <progress max={run.job.total || 1} value={run.job.total ? run.job.completed : undefined} />
            <button type="button" disabled={run.job.status === "cancelling"} onClick={run.cancel}>{t("Anuluj", "Cancel")}</button>
          </>}
          {run.state === "issue" && <button type="button" onClick={run.retry}>{t("Ponów", "Retry")}</button>}
        </div>}
        <div className="production-actions">
          {inSource && <button type="button" onClick={() => { close(); onAction("film"); }}>{labels.film}</button>}
          {actionsFor(stage, ai, pending).map(action => <button type="button" key={action} onClick={() => { close(); onAction(action); }}>
            {labels[action]}</button>)}
        </div>
        {setMark && !(stage === "analyse" && (run.state === "done" || run.state === "issue" && run.job?.status === "unconfirmed")) && (stage === "analyse" && ready && status.analyse === "blocked" || !["blocked", "decision", "busy"].includes(status[stage])) && <div className="production-actions production-mark">
          {status[stage] === "done" || status[stage] === "skip" ?
            <button type="button" onClick={() => setMark(null)}>{t("Otwórz ponownie", "Reopen stage")}</button> :
            <><button type="button" onClick={() => setMark("done")}>{t("Oznacz jako ukończone", "Mark complete")}</button>
              {stage !== "check" && <button type="button" onClick={() => setMark("skip")}>{t("Pomiń", "Skip")}</button>}</>}
          <small>{t("Tylko status etapu. Nie zatwierdza zmian filmu.", "Stage status only. Does not approve edits.")}</small>
        </div>}
      </> : <>
        <div className="production-actions">{(["manual", "ai"] as const).map(m => <button type="button" key={m}
          aria-pressed={ai === (m === "ai")} onClick={() => setMode(m)}>{m === "ai" ? t("Asysta AI", "AI assisted") : t("Ręcznie", "Manual")}</button>)}</div>
        <p>{t("Asysta AI uruchamia włączone analizy w Andy po przygotowaniu transkrypcji. Zapis zmian wymaga Twojej zgody.", "AI assistance runs enabled Andy analyses when the transcript is ready. Applying edits requires your approval.")}</p>
        <ProfileSettings id={id} plan={plan} suggestion={recommend(media)} save={save}
          locked={!!run.job && (run.state === "busy" || run.job.status === "unconfirmed")} />
        <label><input type="checkbox" checked={collapsed !== "yes"} onChange={e => setCollapsed(e.target.checked ? null : "yes")} />{t("Pokaż pasek etapów", "Show stage bar")}</label>
        <button type="button" onClick={() => { write(null); setMode(null); setVision(null); setAnalysisHint(null); setFinishHint(null); setCollapsed(null); }}>{t("Przywróć ustawienia domyślne", "Restore defaults")}</button>
      </>}
    </div>}
  </div>;
}
