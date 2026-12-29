// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { localRequest } from "../../lib/client";
import type { MappedWord } from "../../lib/transcriptMap";
import { AndyReview } from "./AndyReview";

vi.mock("../../lib/client", () => ({ localRequest: vi.fn() }));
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
