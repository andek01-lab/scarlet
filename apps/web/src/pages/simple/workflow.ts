type Capability = "media" | "ready" | "film";
export const registry = {
  import: { requires: [], actions: ["media"] },
  prepare: { requires: ["media"], actions: ["media", "transcript"] },
  analyse: { requires: ["ready"], actions: ["transcript", "media"] },
  edit: { requires: ["ready"], actions: ["media", "transcript"], assisted: ["request", "transcript", "media"] },
  finish: { requires: ["film"], actions: ["transitions", "project"], assisted: ["transitions", "request", "learnings"] },
  check: { requires: ["film"], actions: ["transcript", "media"] },
  export: { requires: ["film"], actions: ["export"] },
} as const satisfies Record<string, { requires: Capability[]; actions: string[]; assisted?: string[] }>;
export const stages = Object.keys(registry) as (keyof typeof registry)[];
export function actionsFor(stage: keyof typeof registry, ai: boolean, pending: number) {
  if (stage === "check" && pending) return ["decision", "transcript"] as const;
  const entry = registry[stage];
  return ai && "assisted" in entry ? entry.assisted : entry.actions;
}
export type Stage = typeof stages[number];
// Keep version-scoped checks and finishing decisions independent of navigation.
export const tabs = ["import", "prepare", "analyse", "edit", "export"] as const;
export type Tab = typeof tabs[number];
export function tabFor(stage: Stage, pending: number): Tab {
  if (stage === "finish") return "edit";
  if (stage === "check") return pending ? "edit" : "export";
  return stage;
}
export type Decision = "done" | "skip";
export type Facts = {
  files: number; ready: number; importing: boolean; issue: boolean; film: boolean;
  pending: number; working: boolean; exported: boolean; exporting: boolean; interrupted: boolean;
};
export type Guide = {
  analysisState?: "busy" | "issue" | "done" | "blocked"; ai: boolean; suggestAnalysis: boolean; suggestFinish: boolean;
  analyse?: Decision; finish?: Decision; check?: Decision;
};
export function workflow(f: Facts, g: Guide) {
  const hasMedia = f.files > 0;
  const usable = f.ready > 0;
  const attention = f.pending > 0;
  const available = { media: hasMedia, ready: usable, film: f.film };
  const enabled = (s: Stage) => registry[s].requires.every(c => available[c]);
  const status = {
    import: f.issue ? "issue" : f.importing ? "busy" : hasMedia ? "done" : "ready",
    prepare: !enabled("prepare") ? "blocked" : f.ready === f.files ? "done" : f.issue ? "issue" : "busy",
    analyse: !enabled("analyse") ? "blocked" : g.analysisState ?? g.analyse ?? "optional",
    edit: f.working ? "busy" : f.film ? "done" : enabled("edit") ? "ready" : "blocked",
    finish: !enabled("finish") ? "blocked" : g.finish ?? "optional",
    check: attention ? "decision" : !enabled("check") ? "blocked" : f.working ? "busy" : g.check ?? "ready",
    export: f.interrupted ? "issue" : f.exporting ? "busy" : !enabled("export") ? "blocked" : f.exported ? "done" : "ready",
  } as const;
  const next: Stage = attention ? "check"
    : f.film && (f.interrupted || f.exporting || f.exported) ? "export"
    : !usable && !f.film ? hasMedia ? "prepare" : "import"
    : g.ai && (status.analyse === "issue" || status.analyse === "busy") ? "analyse"
    : f.working ? "edit"
    : !f.film && g.ai && g.suggestAnalysis && status.analyse === "optional" ? "analyse"
    : !f.film ? "edit"
    : g.suggestFinish && !g.finish && !g.check ? "finish"
    : !g.check ? "check" : "export";
  return { status, next };
}
