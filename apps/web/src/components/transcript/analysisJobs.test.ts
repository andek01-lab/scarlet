// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { localRequest } from "../../lib/client";
import { prefix, reviewKey, sourceRevision, startReview, stopReview } from "./analysisJobs";
import type { MediaAsset } from "@scarlet/timeline";

vi.mock("../../lib/client", () => ({ activeDevice: "", localRequest: vi.fn() }));
const request = vi.mocked(localRequest);
const input = [{ source: "m", text: "Test", start: 0, end: 1 }];
const complete = { status: "complete", completed: 1, total: 1, items: [] };
afterEach(() => { request.mockReset(); localStorage.clear(); });

it("binds results to the mix, version, source, transcript and visual query", () => {
  const key = reviewKey("p", "v", "a", input);
  expect(new Set([key, reviewKey("q", "v", "a", input), reviewKey("p", "v2", "a", input),
    reviewKey("p", "v", "b", input), reviewKey("p", "v", "a", [{ ...input[0]!, text: "Edited" }]),
    reviewKey("p", "v", "a", { projectId: "p", words: input, query: "tree" })]).size).toBe(6);
  const asset = { id: "m", hash: "a" } as MediaAsset;
  expect(sourceRevision([asset])).not.toBe(sourceRevision([{ ...asset, hash: "b" }]));
});
it("shares an in-flight submission and reuses a complete result", async () => {
  request.mockResolvedValueOnce({ id: "x" }).mockResolvedValueOnce(complete);
  const key = prefix + "shared";
  await Promise.all([startReview(key, input), startReview(key, input)]);
  await startReview(key, input, true);
  expect(request.mock.calls.map(c => c[0])).toEqual(["POST", "GET"]);
});
it("recovers a receipt without submitting again", async () => {
  const key = prefix + "resume";
  localStorage.setItem(key, JSON.stringify({ ...complete, id: "old", status: "running" }));
  request.mockResolvedValueOnce(complete);
  await startReview(key, input);
  expect(request.mock.calls).toEqual([["GET", "/andy-review/old"]]);
});
it("never resubmits automatically after an ambiguous response", async () => {
  request.mockRejectedValueOnce(new Error("offline"));
  const key = prefix + "lost";
  await startReview(key, input);
  await startReview(key, input);
  expect(request).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem(key)!).status).toBe("unconfirmed");
});
it("cancels during submission and only retries on an explicit request", async () => {
  const key = prefix + "cancel";
  request.mockResolvedValueOnce({ id: "y" }).mockResolvedValueOnce({})
    .mockResolvedValueOnce({ ...complete, status: "cancelled" });
  const first = startReview(key, input);
  await stopReview(key);
  await first;
  expect(request.mock.calls[1]?.[1]).toBe("/andy-review/y/cancel");
  await startReview(key, input);
  expect(request).toHaveBeenCalledTimes(3);
  request.mockResolvedValueOnce({ id: "z" }).mockResolvedValueOnce(complete);
  await startReview(key, input, true);
  expect(request).toHaveBeenCalledTimes(5);
});
