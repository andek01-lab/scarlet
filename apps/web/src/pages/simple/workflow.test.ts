import { expect, it } from "vitest";
import { workflow, stages, tabs, tabFor, type Facts, type Guide } from "./workflow";

const empty: Facts = { files: 0, ready: 0, importing: false, issue: false, film: false,
  pending: 0, working: false, exported: false, exporting: false, interrupted: false };
const guide: Guide = { ai: false, suggestAnalysis: true, suggestFinish: true };
const sources = { ...empty, files: 2, ready: 1 };
const film = { ...sources, film: true };
it("keeps finishing in Editing and the film checklist in Export", () => {
  expect(tabs).toEqual(["import", "prepare", "analyse", "edit", "export"]);
  expect(tabFor("finish", 0)).toBe("edit");
  expect(tabFor("check", 0)).toBe("export");
  expect(tabFor("check", 1)).toBe("edit");
});
it("covers all seven tasks and permits editing while another file is preparing", () => {
  expect(Object.keys(workflow(empty, guide).status)).toEqual(stages);
  expect(workflow(empty, guide).next).toBe("import");
  expect(workflow({ ...sources, ready: 0 }, guide).next).toBe("prepare");
  expect(workflow(sources, guide).next).toBe("edit");
  expect(workflow(sources, guide).status.prepare).toBe("busy");
});
it("makes analysis optional even in assisted mode", () => {
  const ai = { ...guide, ai: true };
  expect(workflow(sources, ai).next).toBe("analyse");
  expect(workflow(sources, { ...ai, analyse: "skip" }).next).toBe("edit");
  expect(workflow(sources, { ...ai, suggestAnalysis: false }).next).toBe("edit");
});
it("separates checks from a successful export", () => {
  expect(workflow(film, guide).next).toBe("finish");
  expect(workflow(film, { ...guide, finish: "skip" }).next).toBe("check");
  expect(workflow(film, { ...guide, suggestFinish: false }).next).toBe("check");
  expect(workflow(film, { ...guide, check: "done" }).next).toBe("export");
  expect(workflow(film, { ...guide, check: "done" }).status.export).toBe("ready");
  expect(workflow({ ...film, exported: true }, guide).status.export).toBe("done");
  expect(workflow({ ...film, interrupted: true }, guide).status.export).toBe("issue");
});
it("prioritises pending editorial decisions over a checklist and delivery", () => {
  const view = workflow({ ...film, pending: 2, exported: true }, { ...guide, check: "done" });
  expect(view.next).toBe("check");
  expect(view.status.check).toBe("decision");
  expect(workflow({ ...film, working: true }, guide).status.check).toBe("busy");
});

it("tracks actual analysis progress and stops recommending work already done", () => {
  const ai = { ...guide, ai: true };
  expect(workflow(sources, { ...ai, analysisState: "busy" }).next).toBe("analyse");
  expect(workflow(sources, { ...ai, analysisState: "done" }).next).toBe("edit");
  expect(workflow(film, { ...ai, analysisState: "issue" }).next).toBe("analyse");
  expect(workflow({ ...film, pending: 1 }, { ...ai, analysisState: "issue" }).next).toBe("check");
});
