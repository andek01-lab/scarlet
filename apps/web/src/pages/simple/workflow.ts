export const stages = ["import", "prepare", "analyse", "edit", "finish", "check", "export"] as const;
export type Stage = typeof stages[number];
export type Decision = "done" | "skip";
export type Facts = {
  files: number; ready: number; importing: boolean; issue: boolean; film: boolean;
  pending: number; working: boolean; exported: boolean; exporting: boolean; interrupted: boolean;
};
export type Guide = {
  ai: boolean; suggestAnalysis: boolean; suggestFinish: boolean;
  analyse?: Decision; finish?: Decision; check?: Decision;
};
export function workflow(f: Facts, g: Guide) {
  const hasMedia = f.files > 0;
  const usable = f.ready > 0;
  const attention = f.pending > 0;
  const status = {
    import: f.issue ? "issue" : f.importing ? "busy" : hasMedia ? "done" : "ready",
    prepare: !hasMedia ? "blocked" : f.ready === f.files ? "done" : f.issue ? "issue" : "busy",
    analyse: !usable ? "blocked" : g.analyse ?? "optional",
    edit: f.working ? "busy" : f.film ? "done" : usable ? "ready" : "blocked",
    finish: !f.film ? "blocked" : g.finish ?? "optional",
    check: attention ? "decision" : !f.film ? "blocked" : f.working ? "busy" : g.check ?? "ready",
    export: f.interrupted ? "issue" : f.exporting ? "busy" : !f.film ? "blocked" : f.exported ? "done" : "ready",
  } as const;
  const next: Stage = attention ? "check"
    : f.film && (f.interrupted || f.exporting || f.exported) ? "export"
    : !usable && !f.film ? hasMedia ? "prepare" : "import"
    : f.working ? "edit"
    : !f.film && g.ai && g.suggestAnalysis && !g.analyse ? "analyse"
    : !f.film ? "edit"
    : g.suggestFinish && !g.finish && !g.check ? "finish"
    : !g.check ? "check" : "export";
  return { status, next };
}
