import { describe, expect, it } from "vitest";
import { ids, preferences, presets, profileKey, recommend, selected } from "./profiles";

describe("production profiles", () => {
  it.each(ids)("restores overrides for %s independently", id => {
    const plan = { ...presets[id], pause: 3, dialogue: false, captions: "vtt", quality: "preview" };
    const edits = { [id]: plan };
    expect(selected(JSON.stringify({ id, edits }))).toEqual(plan);
    const other = id === "custom" ? "youtube" : "custom";
    expect(selected(JSON.stringify({ id: other, edits }))).toEqual(presets[other]);
    expect(selected(JSON.stringify({ id, edits: {} }))).toEqual(presets[id]);
  });
  it("isolates branches and ignores invalid or missing preferences", () => {
    expect(profileKey("a")).not.toBe(profileKey("b"));
    for (const raw of [null, "{", '{"id":"constructor"}']) expect(selected(raw)).toBeUndefined();
    const bad = { ...presets.custom, pause: -1 };
    expect(preferences(JSON.stringify({ id: "custom", edits: { custom: bad } })).edits).toEqual({});
  });
  it("recommends without selecting", () => {
    const video = { name: "clip", kind: "video", width: 720, height: 1280 };
    expect(recommend([])).toBe("custom");
    expect(recommend([video])).toBe("shorts");
    expect(recommend([{ ...video, name: "Poradnik.mp4" }])).toBe("tutorial");
    expect(recommend([{ ...video, kind: "audio" }])).toBe("podcast");
    expect(recommend([{ ...video, width: 1920 }])).toBe("youtube");
    expect(selected(null)).toBeUndefined();
  });
});
