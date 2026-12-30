const key = "scarlet.uiLanguage";
export type Language = "pl" | "en";
export function readLanguage(): Language {
  try { return localStorage.getItem(key) === "en" ? "en" : "pl"; }
  catch { return "pl"; }
}
export const language = readLanguage();
export const uiText = (pl: string, en: string) => language === "en" ? en : pl;
export function rememberLanguage(value: Language) {
  localStorage.setItem(key, value);
  if (readLanguage() !== value) throw new Error("storage");
}
