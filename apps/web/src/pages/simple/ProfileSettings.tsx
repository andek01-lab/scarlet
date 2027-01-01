import { uiText as t } from "../../lib/language";
import { ids, presets, type Id, type Plan } from "./profiles";

export const profileNames = {
  youtube: "YouTube", shorts: "Shorts / Reels / TikTok",
  podcast: t("Wywiad / Podcast", "Interview / Podcast"), tutorial: "Tutorial", custom: t("Własny", "Custom"),
};

const names = profileNames;
export function ProfileSettings({ id, plan, suggestion, save, locked }: {
  id?: Id; plan: Plan; suggestion: Id; save(id: Id, plan?: Plan): void; locked: boolean;
}) {
  const update = (patch: Partial<Plan>) => save(id ?? "custom", { ...plan, ...patch });
  return <div className="production-profile">
    <label>{t("Profil produkcyjny", "Production profile")}
      <select disabled={locked} value={id ?? ""} onChange={e => save(e.target.value as Id)}>
        {!id && <option value="" disabled>{t("Bieżące ustawienia", "Current settings")}</option>}
        {ids.map(key => <option key={key} value={key}>{names[key]}</option>)}
      </select>
    </label>
    <small>{t("Sugestia na podstawie materiałów", "Suggested from media")} · {names[suggestion]}</small>
    {locked && <small>{t("Poczekaj na zakończenie analizy przed zmianą profilu.", "Wait for analysis to finish before switching profiles.")}</small>}
    <label><input disabled={locked} type="checkbox" checked={plan.dialogue} onChange={e => update({ dialogue: e.target.checked })} />
      {t("Automatyczna analiza dialogu w trybie AI", "Automatic dialogue analysis in AI mode")}</label>
    <label><input disabled={locked || !plan.dialogue} type="checkbox" checked={plan.dialogue && plan.vision} onChange={e => update({ vision: e.target.checked })} />
      {t("Po dialogu proponuj B-roll dla filmu", "Suggest B-roll after dialogue analysis for the video")}</label>
    <label><input type="checkbox" checked={plan.finish} onChange={e => update({ finish: e.target.checked })} />
      {t("Proponuj wykończenie przed kontrolą", "Suggest finishing before review")}</label>
    <label>{t("Sprawdź pauzy od", "Review pauses from")} {plan.pause} s
      <input type="range" min="0.2" max="5" step="0.1" value={plan.pause} onChange={e => update({ pause: Number(e.target.value) })} /></label>
    <label><input type="checkbox" checked={plan.fillers} onChange={e => update({ fillers: e.target.checked })} />
      {t("Sprawdzaj wypełniacze mowy", "Review filler words")}</label>
    <label>{t("Eksport napisów", "Caption export")}
      <select value={plan.captions} onChange={e => update({ captions: e.target.value as Plan["captions"] })}>
        <option value="srt">SRT</option><option value="vtt">WebVTT</option>
      </select></label>
    <label>{t("Jakość eksportu", "Export quality")}
      <select value={plan.quality} onChange={e => update({ quality: e.target.value as Plan["quality"] })}>
        <option value="preview">{t("Podgląd", "Preview")}</option>
        <option value="delivery">{t("Publikacja", "Delivery")}</option>
        <option value="best">{t("Oryginalna", "Original")}</option>
      </select></label>
    <small>{t("Wytyczne montażu nie zmieniają osi czasu. Format i jakość możesz zmienić w oknie eksportu.", "Editing guidance leaves the timeline unchanged. Override format and quality in the export sheet.")}</small>
    {id && <button type="button" disabled={locked} onClick={() => save(id, presets[id])}>{t("Przywróć ten profil", "Reset this profile")}</button>}
  </div>;
}
