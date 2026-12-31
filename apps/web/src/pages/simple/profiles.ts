export const ids = ["youtube", "shorts", "podcast", "tutorial", "custom"] as const;
export type Id = typeof ids[number];
export type Plan = {
  dialogue: boolean;
  vision: boolean;
  finish: boolean;
  pause: number;
  fillers: boolean;
  captions: "srt" | "vtt";
  quality: "delivery" | "preview" | "best";
};

const standard: Plan = { dialogue: true, vision: false, finish: true, pause: 1, fillers: false, captions: "srt", quality: "delivery" };
export const presets: Record<Id, Plan> = {
  youtube: { ...standard, vision: true, fillers: true, pause: 0.8 },
  shorts: { ...standard, vision: true, fillers: true, pause: 0.4 },
  podcast: { ...standard, finish: false, pause: 1.5 },
  tutorial: { ...standard, pause: 2, captions: "vtt", quality: "best" },
  custom: { ...standard },
};

type Preferences = { id?: Id; edits: Partial<Record<Id, Plan>> };
export const profileKey = (scope: string) => "scarlet.production.v1/" + scope + "/profiles";
export function preferences(raw: string | null): Preferences {
  const edits: Preferences["edits"] = {};
  try {
    const data = JSON.parse(raw ?? "null");
    if (!ids.includes(data?.id)) return { edits };
    for (const id of ids) {
      const p = data.edits?.[id];
      if (p && [p.dialogue, p.vision, p.finish, p.fillers].every(v => typeof v === "boolean")
        && Number.isFinite(p.pause) && p.pause >= 0.2 && p.pause <= 5
        && ["srt", "vtt"].includes(p.captions) && ["preview", "delivery", "best"].includes(p.quality)) edits[id] = p;
    }
    return { id: data.id, edits };
  } catch { return { edits }; }
}

export function selected(raw: string | null) {
  const { id, edits } = preferences(raw);
  return id ? edits[id] ?? presets[id] : undefined;
}

export function recommend(media: readonly { kind: string; name: string; width?: number; height?: number }[]): Id {
  const clips = media.filter(m => m.kind === "video" || m.kind === "audio");
  if (!clips.length) return "custom";
  if (clips.some(m => /tutorial|poradnik|screencast|instruktaż/i.test(m.name))) return "tutorial";
  const video = clips.filter(m => m.kind === "video");
  if (!video.length || clips.some(m => /podcast|wywiad|interview/i.test(m.name))) return "podcast";
  return video.filter(m => m.width && m.height && m.height > m.width).length > video.length / 2 ? "shorts" : "youtube";
}
