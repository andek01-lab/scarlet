import { expect, it } from "vitest";
import { CreateStyleGuideRequest } from "@scarlet/shared";
import type { Timeline } from "@scarlet/timeline";
import { projectStyle } from "./projectStyle";

it("copies portable values once, without clip, source, font path or caption data", () => {
  const clip = {
    kind: "media", mediaId: "private-media", timelineIn: 123,
    effects: [{ type: "grade", params: { exposure: 0.3 } }],
    transitionIn: { type: "dip", direction: "left", duration: 0.5, color: "#222222", templateId: "private" },
  };
  const timeline = {
    captionStyle: { fontFamily: "D:/private/font.ttf", fontSize: 0.07 },
    tracks: [{ kind: "video", clips: [clip, { ...clip, timelineIn: 234 }] },
      { kind: "caption", clips: [{ kind: "caption", text: "private words" }] }],
  } as unknown as Timeline;
  const copy = projectStyle(timeline);
  expect(CreateStyleGuideRequest.safeParse({ name: "example", ...copy }).success).toBe(true);
  expect(copy.captionStyle).toEqual({ fontSize: 0.07 });
  expect(copy.transitions).toHaveLength(1);
  expect(copy.colorLook?.grade).toEqual({ exposure: 0.3 });
  expect(JSON.stringify(copy)).not.toMatch(/private|123|234|timelineIn|mediaId/);
  expect(timeline.captionStyle?.fontFamily).toContain("private");
});

it("never reuses an imported pack or a shot-specific grade", () => {
  const clip = { kind: "media", transitionIn: { type: "pack", packId: "private" } };
  expect(projectStyle({ tracks: [{ kind: "video", clips: [
    { ...clip, effects: [{ type: "grade", params: { contrast: 1.1 } }] }, { ...clip, effects: [] },
  ] }] } as unknown as Timeline)).toEqual({});
});
