// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { translateSource } from "../../localize";
import { readLanguage, rememberLanguage } from "./language";

afterEach(() => {
  localStorage.removeItem("scarlet.uiLanguage");
  vi.resetModules();
});

it("starts in Polish and remembers English across a reload", async () => {
  expect(readLanguage()).toBe("pl");
  rememberLanguage("en");
  vi.resetModules();
  expect((await import("./language")).uiText("Otwórz", "Open")).toBe("Open");
  rememberLanguage("pl");
  vi.resetModules();
  expect((await import("./language")).uiText("Otwórz", "Open")).toBe("Otwórz");
  localStorage.setItem("scarlet.uiLanguage", "unknown");
  expect(readLanguage()).toBe("pl");
});

it("translates menu labels and accessibility text without translating data or actions", () => {
  const result = translateSource('const x = <MenuItem title="Settings" onClick={() => run("Open")}>Open {project.name}</MenuItem>', "/app.tsx");
  expect(result).toContain('title={__scarletText("Ustawienia","Settings")}');
  expect(result).toContain('{__scarletText("Otwórz","Open")} {project.name}');
  expect(result).toContain('run("Open")');
  expect(translateSource('const value = { name: "Open", value: "Delete", id: "Save" };', "/app.tsx")).toBeUndefined();
});

it("keeps dynamic project and media names intact", () => {
  const result = translateSource('const x = <button aria-label={`Move to ${device.name}`}>{item.text}</button>', "/app.tsx");
  expect(result).toContain('${__scarletText("Przenieś do","Move to")} ${device.name}');
  expect(result).toContain('{item.text}');
});

it("localizes Andy without changing the approval command or action type", () => {
  const result = translateSource('const x = <button onClick={() => invoke("andy_apply", { op: "rippleDelete" })}>Akceptuj</button>', "/AndyReview.tsx");
  expect(result).toContain('__scarletText("Akceptuj","Accept")');
  expect(result).toContain('invoke("andy_apply", { op: "rippleDelete" })');
});

it("keeps dynamic data verbatim and translates both sides of placeholders", () => {
  const code = 'const hint = `Suggested message “${note.text}” Press Tab to use it or Escape to dismiss it.`; const x = <input placeholder="Describe an edit, / skills" value={file.name} />;';
  const result = translateSource(code, "/Composer.tsx")!;
  expect(result).toContain("Proponowana wiadomość");
  expect(result).toContain("Naciśnij Tab");
  expect(result).toContain("Opisz zmianę");
  expect(result.match(/note\.text/g)).toHaveLength(1);
  expect(result).toContain("value={file.name}");
  expect(translateSource('const x = <p>{transcript.text}{user.message}{file.name}</p>', "/Transcript.tsx")).toBeUndefined();
});

it("localizes history and only unmodified bundled skill descriptions", async () => {
  const old = document.documentElement.lang;
  const { skillDescription, categoryLabel } = await import("./skillLocale");
  const { plural, dayName, relTime } = await import("./format");
  const skill = { name: "add-captions", source: "bundled", description: "Caption the current edit using the active style and short, readable lines." };
  try {
    document.documentElement.lang = "pl";
    expect(skillDescription(skill)).toContain("Dodaj napisy");
    expect(skillDescription({ ...skill, source: undefined })).toBe(skill.description);
    expect(skillDescription({ ...skill, description: "Open" })).toBe("Open");
    expect(categoryLabel("Story and pacing")).toBe("Narracja i tempo");
    expect(categoryLabel("Custom")).toBe("Custom");
    expect([1, 2, 12, 22].map(n => plural(n, "cut"))).toEqual(["1 cięcie", "2 cięcia", "12 cięć", "22 cięcia"]);
    expect(dayName(new Date().toISOString())).toBe("Dzisiaj");
    expect(relTime(new Date().toISOString())).toBe("przed chwilą");
    document.documentElement.lang = "en";
    expect(skillDescription(skill)).toBe(skill.description);
    expect(plural(2, "cut")).toBe("2 cuts");
  } finally { document.documentElement.lang = old; }
});

it("covers every literal input placeholder in the web interface", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const root = resolve(process.cwd(), "src");
  const missing: string[] = [];
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter(f => f.endsWith(".tsx") && !f.includes(".test."));
  expect(files.length).toBeGreaterThan(50);
  for (const f of files) {
    const source = readFileSync(resolve(root, f), "utf8");
    for (const match of source.matchAll(/\bplaceholder="([^"]+)"/g)) {
      if (!translateSource(`const view = <input ${match[0]} />`, "/" + f.replaceAll("\\", "/"))) missing.push(f + " " + match[1]);
    }
  }
  expect(missing).toEqual([]);
});

it("translates history, export and dynamic tooltips while preserving control values", () => {
  expect(translateSource('const x = { doing: "Undoing keep…" };', "/undo.ts")).toContain("Cofanie zachowania…");
  expect(translateSource('function label(){ return "Video exported"; }', "/ExportStarNotice.tsx")).toContain("Wyeksportowano film");
  const source = 'const mode = active ? "New edit" : "Revising"; const x = <button title={`Project usage\\n${project.name}`} data-id="New edit" />;';
  const result = translateSource(source, "/Composer.tsx")!;
  expect(result).toContain("Nowy montaż");
  expect(result).toContain('Project usage")}\\n${project.name}');
  expect(result).toContain('data-id="New edit"');
});

it("localizes built-in suggestions and effort without changing custom labels", async () => {
  const { skillDisplayLabel } = await import("../components/agent/skillSuggestions");
  const { optionLabel } = await import("../components/agent/modelOptions");
  const old = document.documentElement.lang;
  const skill = { name: "talking-head", content: "", source: "bundled" as const };
  try {
    document.documentElement.lang = "pl";
    expect(skillDisplayLabel(skill)).toBe("Wypowiedź do kamery");
    expect(skillDisplayLabel({ name: skill.name, content: "" })).toBe("Talking head");
    expect(optionLabel({ id: "low" })).toBe("Niski");
    document.documentElement.lang = "en";
    expect(skillDisplayLabel(skill)).toBe("Talking head");
    expect(optionLabel({ id: "low" })).toBe("Low");
  } finally { document.documentElement.lang = old; }
});
