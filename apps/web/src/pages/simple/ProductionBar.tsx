import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { projectStyle } from "../projectStyle";
import { timelineDuration } from "@scarlet/timeline";
import { clock } from "../../lib/format";
import { AndyReview } from "../../components/transcript/AndyReview";
import { profileNames, ProfileSettings } from "./ProfileSettings";
import { ids, preferences, presets, profileKey, recommend, type Id, type Plan } from "./profiles";
import { useEffect, useMemo, useRef, useState } from "react";
import { useExportStatus, useExportWarning } from "../../components/review/ExportMenuItem";
import { uiText as t } from "../../lib/language";
import { useLocalText } from "../../lib/localChoice";
import { useAnalysis, type Inputs } from "./useAnalysis";
import { actionsFor, stages, tabs, tabFor, workflow, type Tab, type Stage, type Facts, type Decision } from "./workflow";
import "./production.css";

const stageNames: Record<Stage, [string, string]> = {
  import: ["Import", "Import"], prepare: ["Przygotowanie", "Preparation"],
  analyse: ["Analizy", "Analysis"], edit: ["Montaż", "Editing"],
  finish: ["Wykończenie", "Finishing"], check: ["Kontrola", "Review"],
  export: ["Eksport", "Export"],
};
const names = Object.fromEntries(stages.map(stage => [stage, t(...stageNames[stage])])) as Record<Stage, string>;
function describeTask(step: string, savedProfile: string) {
  const stageId = stages.find(s => s === step || stageNames[s].includes(step));
  const profileId = ids.find(p => p === savedProfile || profileNames[p] === savedProfile);
  const title = profileId ? profileNames[profileId] :
    ["default", "Default", "Domyślny"].includes(savedProfile) ? t("Domyślny", "Default") : savedProfile;
  return [stageId ? names[stageId] : step, title].join(" · ");
}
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
  play: t("Odtwórz od początku", "Play from start"),
  film: t("Wróć do filmu", "Return to video"),
};
type Action = keyof typeof labels;
type Props = Inputs & { pauseAnalysis: boolean } & Omit<Facts, "exported" | "exporting" | "interrupted"> & {
  onEditing?: (editing: boolean) => void;
  activity?: React.ReactNode;
  proposals?: HTMLDivElement | null;
  chatOpen: boolean; toggleChat: (open: boolean) => void; chat: React.ReactNode;
  dock: HTMLDivElement | null; projectName: string; branch: string; branchId?: string;
  seek: (time: number) => void;
  scope: string; version: string; sources: string; inSource: boolean;
  onAction: (action: Action) => void;
};

function mark(value: string | null): Decision | undefined {
  return value === "done" || value === "skip" ? value : undefined;
}

export function ProductionBar({ onEditing, activity, chatOpen, toggleChat, chat, dock, projectName, branch, branchId, seek, media, timeline, source, projectId, pauseAnalysis, scope, version, sources, inSource, onAction, ...facts }: Props) {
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
  const [expanded, expand] = useState(false);
  const [visited, visit] = useState(false);
  function openAndy() { toggleChat(false); visit(true); expand(true); }
  const automatic = ai && !pauseAnalysis && plan.dialogue && !analysis && !facts.importing;
  const run = useAnalysis({ media, timeline, source, projectId, scope }, automatic, plan.vision, visited && !pauseAnalysis);
  const output = useExportStatus();
  const interrupted = !!useExportWarning();
  const { status, next: suggested } = workflow({ ...facts, exported: !!output.file, exporting: !!output.busy, interrupted },
    { ai, analysisState: run.state, suggestAnalysis: plan.dialogue, suggestFinish: plan.finish,
      analyse: mark(analysis), finish: mark(finish), check: mark(check) });
  const [open, show] = useState<"settings" | null>(null);
  const [chosen, select] = useState<Tab>();
  const next = tabFor(suggested, facts.pending);
  // A background export should update its status without replacing the open editing workspace.
  const [keepEditing, keep] = useState(false);
  const current = chosen ?? (keepEditing && next === "export" && facts.film ? "edit" : next);
  useEffect(() => keep(current === "edit"), [current]);
  const style = useMemo(() => timeline && current === "edit" ? projectStyle(timeline) : undefined, [timeline, current]);
  useEffect(() => onEditing?.(current === "edit"), [current, onEditing]);
  const [checks, saveChecks] = useLocalText(key + "/quality/" + version);
  const quality = [t("Początek i koniec", "Opening and ending"), t("Kadr i proporcje", "Framing and aspect"),
    t("Czytelność napisów", "Caption readability"), t("Dźwięk i synchronizacja", "Audio and sync")];
  const reviewed = quality.map((_, i) => checks?.[i] === "1");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open !== "settings") return;
    sheet.current?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) show(null); };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);
  function close() { if (open) trigger.current?.focus({ preventScroll: true }); show(null); }
  function toggle(target: Tab | "settings", button: HTMLButtonElement) {
    trigger.current = button;
    if (target !== "settings") {
      select(target);
      show(null);
      if (target === "edit" && facts.ready) {
        onAction("transcript");
        if (ai) openAndy();
      }
      return;
    }
    show(open === target ? null : target);
  }
  const { files, ready, film, working, pending } = facts;
  const count = t("Gotowe pliki", "Ready files") + " · " + ready + "/" + files;
  const needFilm = t("Najpierw utwórz montaż. Same pliki w bibliotece nie tworzą filmu.", "Create an edit first. Files in the library alone do not form a video.");
  const needMedia = t("Dodaj nagrania lub poczekaj na przygotowanie pliku.", "Add footage or wait for a file to be ready.");
  const detail: Record<Stage, string> = {
    import: t("Dodaj nagrania lub folder. Format ustawisz w Montażu.", "Add recordings or a folder. Choose the format in Editing."),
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
  const stage = open === "settings" ? null : current;
  const profile = id ? profileNames[id] : t("Domyślny", "Default");
  const blocked = status[current] === "blocked";
  const canEdit = timeline && timeline.projectId === projectId && timeline.version === version && !source && !pauseAnalysis;
  const primary: Action = blocked ? !film && ["check", "finish", "export"].includes(current)
    ? ready ? "transcript" : "media" : "media"
    : current === "edit" && pending ? "decision"
    : current === "edit" ? !film && ai ? "request" : "transcript"
    : current === "analyse" ? "transcript" : actionsFor(current, ai, pending)[0]!;
  function dispatch(action: Action) {
    close();
    if (action === "request" && !inSource) {
      expand(false);
      onAction("request");
    } else onAction(action);
  }
  const dockView = dock && createPortal(<>
    <div className="andy-title">
      <button type="button" aria-expanded={expanded && !chatOpen} onClick={() => expanded && !chatOpen ? expand(false) : openAndy()}>
        {expanded ? "⌄" : "⌃"} Andy AI</button>
      {activity}
      <span>{projectName} · {branch} · {profile} · {names[current]}</span>
      <button type="button" aria-expanded={chatOpen} onClick={() => {
        if (chatOpen) { toggleChat(false); expand(false); }
        else { expand(false); toggleChat(true); }
      }}>{t("Rozmowy projektu", "Project conversations")} {chatOpen ? "⌄" : "⌃"}</button>
    </div>
    <div className="andy-chat">{chat}</div>
    {visited && <div className="andy-content" hidden={!expanded || chatOpen}>
      {(!run.local || pauseAnalysis || !run.words.length) && <div role="status">
        {pauseAnalysis ? t("Wróć do aktywnej wersji lokalnej.", "Return to the active local version.") : run.message}
        <button type="button" onClick={() => onAction(inSource ? "film" : "media")}>{inSource ? labels.film : labels.media}</button>
      </div>}
      <AndyReview
        dock={{ stage: current, profile: id ?? "default", history: key + "/andy/" + (branchId ?? branch),
          describe: describeTask }}
        words={pauseAnalysis || !run.local ? [] : run.words} seek={seek} format={clock}
        context={{ scope, version: run.token, revision: run.revision }}
        target={canEdit && timeline ? { projectId, branch, branchId, version, duration: timelineDuration(timeline) } : undefined} />
    </div>}
  </>, dock);
  const task = stage === "edit" ? "finish" : stage === "export" ? "check" : stage;
  const setMark = task === "analyse" ? setAnalysis : task === "finish" ? setFinish : task === "check" ? setCheck : null;
  const modeName = ai ? t("Asysta AI", "AI assisted") : t("Ręcznie", "Manual");
  const nextText = (status[suggested] === "done" ? t("Gotowe", "Complete") : t("Dalej", "Next")) + " · " + names[next];
  return <div className="production" ref={root} onKeyDown={e => {
    if (open && e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); }
  }} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) show(null); }}>
    <nav aria-label={t("Etapy produkcji", "Production stages")}>
      {collapsed !== "yes" && <div className="production-steps">
        {tabs.map((s, i) => <button key={s} type="button" aria-pressed={current === s}
          aria-current={s === current ? "step" : undefined} data-state={status[s]} title={names[s] + " · " + states[status[s]]}
          aria-label={names[s] + " · " + states[status[s]]} onClick={e => toggle(s, e.currentTarget)}>
          <span aria-hidden="true">{status[s] === "done" ? "✓" : status[s] === "skip" ? "–" : status[s] === "issue" ? "!" : status[s] === "busy" ? "…" : i + 1}</span>
          {names[s]}</button>)}
      </div>}
      <button type="button" className="production-next" aria-pressed={current === next} title={detail[suggested]}
        onClick={e => toggle(next, e.currentTarget)}>{nextText} →</button>
      <button type="button" aria-expanded={open === "settings"} title={t("Ustawienia wskazówek", "Guidance settings")}
        onClick={e => toggle("settings", e.currentTarget)}>{modeName} ▾</button>
    </nav>
    {dockView}
    <div key={stage ?? "settings"} className={stage ? "production-stage" : "production-sheet"} ref={sheet} tabIndex={-1} role="region"
      aria-label={stage ? names[stage] : t("Ustawienia wskazówek", "Guidance settings")}>
      <div className="production-title"><strong>{stage ? names[stage] : t("Wskazówki produkcyjne", "Production guidance")}</strong>
        {stage && <span role="status">{states[status[stage]]}</span>}
        {!stage && <button type="button" aria-label={t("Zamknij", "Close")} onClick={close}>×</button>}</div>
      {stage ? <>
        <div className="production-summary" data-state={status[stage]}>
          <strong>{profile} · {count}
            {!!files && (stage === "import" || stage === "prepare") && <progress aria-label={count} max={files} value={ready} />}
          </strong>
          <span>{t("Zadania AI", "AI tasks")} · {!ai ? modeName : working ? states.busy :
            run.state ? run.message : t("Brak aktywnych zadań", "No active tasks")}</span>
          <span>{t("Ręcznie", "Manual")} · {stage === "edit" && pending ? detail.check : detail[stage]}</span>
          {(stage === "analyse" || stage === "edit" && film && !pending) && ai && ready && !blocked ? <button type="button" onClick={openAndy}>{t("Otwórz Andy AI", "Open Andy AI")} →</button> :
            <button type="button" onClick={() => dispatch(primary)}>{labels[primary]} →</button>}
        </div>
        {stage === "export" && film && <div className="production-actions production-quality">
          <strong>{t("Sprawdź film", "Check video")}</strong>
          <button type="button" onClick={() => onAction(inSource ? "film" : "play")}>{inSource ? labels.film : labels.play}</button>
          {pending > 0 && <button type="button" onClick={() => onAction("decision")}>{labels.decision} · {pending}</button>}
          {quality.map((label, i) => <label key={label}><input type="checkbox" checked={reviewed[i]} onChange={() => {
            saveChecks(reviewed.map((v, j) => Number(i === j ? !v : v)).join(""));
            setCheck(null);
          }} /> {label}</label>)}
          <span>{reviewed.filter(Boolean).length} / {quality.length}</span>
        </div>}
        {stage === "edit" && <div className="production-actions">
          <button type="button" data-project-settings="" onClick={() => onAction("project")}>{labels.project}</button>
          <Link className="simple-link" to="/settings/styles" state={style ? { projectStyle: style } : undefined}>{t("Zapisz lub wybierz styl", "Save or choose a style")}</Link>
          {film && <>
          <button type="button" onClick={() => onAction("export")}>{t("Napisy", "Captions")}</button>
          {ai && <button type="button" onClick={() => onAction("learnings")}>{labels.learnings}</button>}
          {primary !== "transitions" && <button type="button" onClick={() => onAction("transitions")}>{labels.transitions}</button>}
          {ai && <button type="button" onClick={() => dispatch("request")}>{t("Poproś o korektę dźwięku", "Request audio adjustment")}</button>}
          </>}
        </div>}
        {id && stage === "edit" && <p>{t("Sprawdź pauzy od", "Review pauses from")} {plan.pause} s
          {plan.fillers && t(" oraz wypełniacze mowy", " and filler words")}.</p>}
        <button type="button" onClick={e => toggle("settings", e.currentTarget)}>{t("Zmień profil i ustawienia", "Change profile and settings")}</button>
        {stage === "analyse" && run.state && <div className="production-actions">
          {run.state === "busy" && run.job && <>
            <progress max={run.job.total || 1} value={run.job.total ? run.job.completed : undefined} />
            <button type="button" disabled={run.job.status === "cancelling"} onClick={run.cancel}>{t("Anuluj", "Cancel")}</button>
          </>}
          {run.state === "issue" && <button type="button" onClick={run.retry}>{t("Ponów", "Retry")}</button>}
        </div>}
        <div className="production-actions">
          {inSource && <button type="button" onClick={() => { close(); onAction("film"); }}>{labels.film}</button>}
          {(stage === "export" ? [...actionsFor(stage, ai, pending), ...actionsFor("check", false, 0)] : actionsFor(stage, ai, pending)).filter(action => action !== primary).map(action => <button type="button" key={action} onClick={() => dispatch(action)}>
            {labels[action]}</button>)}
        </div>
        {task && setMark && !(stage === "analyse" && (run.state === "done" || run.state === "issue" && run.job?.status === "unconfirmed")) && (stage === "analyse" && ready && status.analyse === "blocked" || !["blocked", "decision", "busy"].includes(status[task])) && <div className="production-actions production-mark">
          <strong>{task === "check" ? t("Ocena filmu", "Video review") : names[task]} · {states[status[task]]}</strong>
          {status[task] === "done" || status[task] === "skip" ?
            <button type="button" onClick={() => setMark(null)}>{t("Otwórz ponownie", "Reopen stage")}</button> :
            <><button type="button" disabled={task === "check" && !reviewed.every(Boolean)} onClick={() => setMark("done")}>{task === "check" ? t("Potwierdź ocenę", "Confirm review") : t("Oznacz jako ukończone", "Mark complete")}</button>
              {task !== "check" && <button type="button" onClick={() => setMark("skip")}>{t("Pomiń", "Skip")}</button>}</>}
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
    </div>
  </div>;
}
