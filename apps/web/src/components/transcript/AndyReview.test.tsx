// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { localRequest } from "../../lib/client";
import type { MappedWord } from "../../lib/transcriptMap";
import { AndyHistory } from "./AndyHistory";
import { AndyReview, historyEntries } from "./AndyReview";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const native = vi.mocked(invoke);
vi.mock("../../lib/client", () => ({ activeDevice: "", localRequest: vi.fn() }));
const request = vi.mocked(localRequest);
const words = [{ mediaId: "clip", word: { text: "Woda", start: 17, end: 18 },
  placements: [{ start: 2, end: 3 }] }] as MappedWord[];
const container = document.createElement("div");
const seek = vi.fn();
let root: ReturnType<typeof createRoot>;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(container);
  request.mockResolvedValueOnce({ id: "review" });
  await act(async () => root.render(<AndyReview words={words} seek={seek} format={String} />));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("previews mapped times and seeks only on explicit click", async () => {
  request.mockResolvedValueOnce({ status: "complete", items: [
    { kind: "highlight", text: "Woda", start: 2, end: 3 },
  ] });
  await act(async () => container.querySelector("button")!.click());
  expect(request.mock.calls[0]?.[2]).toEqual([{ text: "Woda", start: 2, end: 3, source: "clip" }]);
  expect(container.textContent).toContain("Woda");
  expect(container.textContent).not.toContain("Akceptuj");
  expect(seek).not.toHaveBeenCalled();
  await act(async () => container.querySelectorAll("button")[2]!.click());
  expect(seek).toHaveBeenCalledWith(2);
  expect(request).toHaveBeenCalledTimes(2);
});

it("shows progress and awaits confirmed cancellation", async () => {
  request.mockResolvedValueOnce({ status: "running", completed: 1, total: 3, items: [] })
    .mockResolvedValueOnce({ status: "cancelling" })
    .mockResolvedValueOnce({ status: "cancelled", items: [] });
  await act(async () => container.querySelector("button")!.click());
  expect(container.querySelector("progress")?.value).toBe(1);
  await act(async () => container.querySelectorAll("button")[1]!.click());
  expect(request).toHaveBeenCalledWith("POST", "/andy-review/review/cancel", {});
  expect(container.textContent).toContain("Potwierdzanie");
  await act(async () => vi.advanceTimersByTimeAsync(1500).then(() => {}));
  expect(container.textContent).toContain("Anulowano");
});

const target = { projectId: "p", version: "v1", branch: "main", duration: 10 };
const shared = { applied: vi.fn(), undo: vi.fn(), redo: vi.fn() };
const show = (version: string) => act(async () => root.render(
  <AndyHistory.Provider value={shared}>
    <AndyReview words={words} seek={seek} format={String} target={{ ...target, version }} />
  </AndyHistory.Provider>));
const click = (label: string) => act(async () => {
  Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes(label))!.click();
});

it("records the confirmed version once and delegates both history buttons to the workspace", async () => {
  await show("v1");
  request.mockResolvedValueOnce({ status: "complete", items: [
    { kind: "repeat", text: "Woda", start: 2, end: 3 },
    { kind: "chapter", text: "Las", start: 4, end: 5 },
  ] });
  await click("Zaproponuj");
  native.mockResolvedValueOnce({ change: { state: "approved", toVersion: "v2" } });
  await click("Odrzuć");
  await click("Zastosuj");
  expect(request).toHaveBeenCalledTimes(2);
  await click("Akceptuj");
  expect(request).toHaveBeenCalledTimes(2);
  await click("Zastosuj");
  await click("Zastosuj");
  expect(request).toHaveBeenCalledTimes(2);
  expect(native).toHaveBeenCalledTimes(1);
  expect(native).toHaveBeenCalledWith("andy_apply", { plan: {
    projectId: "p", duration: 10, fromVersion: "v1", branch: "main", branchId: undefined,
    ops: [{ op: "rippleDelete", start: 2, end: 3 }],
  } });
  expect(shared.applied).toHaveBeenCalledExactlyOnceWith(target, "v2");
  await show("v2");
  await click("Cofnij");
  expect(shared.undo).toHaveBeenCalledTimes(1);
  await show("v3");
  await click("Ponów");
  expect(shared.redo).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(2);
});

it("discards the selection on a version change", async () => {
  await show("v1");
  request.mockResolvedValueOnce({ status: "complete", items: [{ kind: "highlight", text: "Woda", start: 2, end: 3 }] });
  await click("Zaproponuj");
  await click("Akceptuj");
  await show("v2");
  expect(container.textContent).not.toContain("Zastosuj");
  expect(request).toHaveBeenCalledTimes(2);
});

it("never falls back to a direct write after cancellation or an ambiguous response", async () => {
  await show("v1");
  request.mockResolvedValueOnce({ status: "complete", items: [{ kind: "repeat", text: "Woda", start: 2, end: 3 }] });
  native.mockRejectedValueOnce("cancelled").mockRejectedValueOnce("network_error");
  await click("Zaproponuj");
  await click("Akceptuj");
  expect(native).not.toHaveBeenCalled();
  await click("Zastosuj");
  expect(container.textContent).toContain("Nie zapisano zmian");
  await click("Zastosuj");
  await click("Zastosuj");
  expect(native).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("Nie potwierdzono zapisu");
});

it("shows only the selected B-roll caption for linked and source shots", async () => {
  const { language } = await import("../../lib/language");
  request.mockResolvedValueOnce({ status: "complete", items: [true, false].map(sourceOnly => ({
    kind: "broll", text: "Most", textEn: "Bridge", sourceOnly, start: 2, end: 3,
  })) });
  await act(async () => container.querySelector("button")!.click());
  expect(container.textContent).toContain("B-roll");
  expect(container.textContent).toContain(language === "pl" ? "Most" : "Bridge");
  expect(container.textContent).not.toContain(language === "pl" ? "Bridge" : "Most");
});

it("keeps a bounded history and ignores invalid stored requests", () => {
  expect(historyEntries("{")).toEqual([]);
  const row = { stage: "Import", profile: "YouTube", version: "v", status: "running" };
  const rows = Array.from({ length: 31 }, (_, i) => ({ ...row, key: String(i) }));
  expect(historyEntries(JSON.stringify([...rows, null, { ...row, key: "bad", query: {} }]))).toEqual(rows.slice(1));
});

it("shares Andy results between stages without submitting another job or applying changes", async () => {
  const render = (stage: string) => act(async () => root.render(<AndyReview
    dock={{ stage, profile: "Shorts", history: "test-08e",
      describe: (saved, profile) => [saved === "analyse" ? "Analizy" : saved, profile].join(" · ") }}
    context={{ scope: "scope-08e", version: "v1", revision: "media" }}
    words={words} seek={seek} format={String} target={target} />));
  await render("analyse");
  request.mockResolvedValueOnce({ status: "complete", items: [
    { kind: "highlight", text: "Woda", start: 2, end: 3 },
    { kind: "chapter", text: "Las", start: 4, end: 5 },
  ] });
  await click("Zaproponuj");
  await render("Montaż");
  expect(container.textContent).toContain("Analizy · Shorts");
  expect(container.textContent).toContain("Woda");
  await click("Rozdział");
  expect(container.textContent).not.toContain("Woda");
  await click("Akceptuj");
  expect(native).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(2);
});
