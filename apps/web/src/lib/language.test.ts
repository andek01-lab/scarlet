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
