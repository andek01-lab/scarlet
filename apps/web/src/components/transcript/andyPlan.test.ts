import { expect, it } from "vitest";
import { applyOps, timelineDuration, timelineFromKeepRanges } from "@scarlet/timeline";
import { ProposeChangeRequest } from "@scarlet/shared";
import { plan, type Item } from "./andyPlan";

const target = { projectId: "p", version: "v", branch: "main", duration: 10 };
const item = (start: number, end: number, kind: Item["kind"] = "restart"): Item =>
  ({ kind, start, end, text: "Test" });

it("keeps the input intact and places markers after two cuts", () => {
  const before = timelineFromKeepRanges("p", "media", [{ start: 0, end: 10 }]);
  const copy = structuredClone(before);
  const request = ProposeChangeRequest.parse(plan(target, [
    item(7, 8, "chapter"), item(1, 2), item(3, 4, "highlight"), item(4, 6),
  ]));
  expect(request.autoApprove).toBe(false);
  const result = applyOps(before, request.ops!);
  expect(before).toEqual(copy);
  expect(timelineDuration(result)).toBeCloseTo(7);
  expect(result.markers).toMatchObject([{ kind: "note", time: 2 }, { kind: "chapter", time: 4 }]);
});

it("fails closed on invalid, overlapping or destructive selections", () => {
  for (const items of [[], [item(-1, 2)], [item(0, NaN)], [item(4, 4)], [item(4, 3)],
    [item(0, 11)], [item(0, 10)], [item(1, 3), item(2, 4, "chapter")]]) {
    expect(() => plan(target, items)).toThrow();
  }
});

it("inserts the selected source on the post-cut clock without a ripple or marker for B-roll", () => {
  const shot = { ...item(4, 6, "broll"), mediaId: "shot", sourceTime: 9 };
  const request = plan(target, [shot, item(1, 2)]);
  expect(request.ops).toEqual([{ op: "rippleDelete", start: 1, end: 2 },
    { op: "insertBroll", id: expect.any(String), mediaId: "shot", sourceTime: 9, start: 3, end: 5 }]);
  for (const bad of [{ sourceOnly: true }, { mediaId: "" }, { sourceTime: NaN }, { sourceTime: -1 }]) {
    expect(() => plan(target, [{ ...shot, ...bad }])).toThrow();
  }
});
