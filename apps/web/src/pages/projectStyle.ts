import { CaptionStyle, Grade, type Timeline } from "@scarlet/timeline";
import { StyleGuideColorLook, type CreateStyleGuideRequest, type StyleGuideTransition } from "@scarlet/shared";

export type ProjectStyle = Pick<CreateStyleGuideRequest, "captionStyle" | "transitions" | "colorLook">;

// Only structured, reusable properties cross into the style library.
export function projectStyle(timeline: Timeline): ProjectStyle {
  const result: ProjectStyle = {};
  const transitions = new Map<string, StyleGuideTransition>();
  const grades = new Map<string, Grade | undefined>();
  const captions: Partial<CaptionStyle>[] = [];
  for (const track of timeline.tracks) {
    if (track.captionStyle) captions.push(track.captionStyle);
    for (const clip of track.clips) {
      if (clip.kind === "caption" && clip.style) captions.push(clip.style);
      if (clip.kind !== "media" || track.kind !== "video") continue;
      const effects = clip.effects.filter(e => e.type === "grade");
      const grade = effects.length === 1 ? Grade.safeParse(effects[0]!.params).data : undefined;
      grades.set(JSON.stringify(grade) ?? "", grade);
      const tr = clip.transitionIn;
      if (!tr || tr.type === "pack" || transitions.size >= 32) continue;
      const value = { type: tr.type, duration: tr.duration, direction: tr.direction, color: tr.color };
      const key = JSON.stringify(value);
      if (!transitions.has(key)) {
        const n = transitions.size + 1;
        transitions.set(key, { ...value, usageRule: "", isDefault: false, id: "transition-" + n, name: tr.type + " " + n });
      }
    }
  }
  const grade = grades.size === 1 ? grades.values().next().value : undefined;
  if (grade && !grade.mask && grade.matte === undefined)
    result.colorLook = StyleGuideColorLook.parse({ grade });
  if (transitions.size) result.transitions = [...transitions.values()];
  const style = CaptionStyle.partial().parse(timeline.captionStyle ?? captions[0] ?? {});
  if (!timeline.captionStyle) {
    for (const key of Object.keys(style) as (keyof CaptionStyle)[])
      if (!captions.every(c => c[key] === style[key])) delete style[key];
  }
  if (style.fontFamily && /[\\/:]|\.(woff2?|otf|ttf)$/i.test(style.fontFamily)) delete style.fontFamily;
  if (Object.keys(style).length) result.captionStyle = style;
  return result;
}
