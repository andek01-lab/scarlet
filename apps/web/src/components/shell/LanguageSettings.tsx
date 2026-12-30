import { useState } from "react";
import { language, rememberLanguage, uiText, type Language } from "../../lib/language";
import { saveBeforeClosing } from "../../lib/workspacePreferences";
import { InlineError } from "../ui/primitives";

export function LanguageSettings() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function change(next: Language) {
    if (next === language || busy) return;
    setError(false);
    setBusy(true);
    try {
      // As on native close, do not tear down the editor with outstanding saves.
      let status = saveBeforeClosing(true);
      for (let attempt = 0; status === "saving" && attempt < 100; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        status = saveBeforeClosing(false);
      }
      if (status !== "ready") throw new Error("pending");
      rememberLanguage(next);
      location.reload();
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  return <section className="ui-language" aria-labelledby="ui-language-heading">
    <div>
      <h2 id="ui-language-heading">{uiText("Język interfejsu", "Interface language")}</h2>
      <p>{uiText("Zmiana języka odświeży okno aplikacji.", "Changing language reloads this window.")}</p>
      {error && <InlineError>{uiText("Nie zmieniono języka. Zapisz zmiany i spróbuj ponownie.", "Language unchanged. Save your changes and try again.")}</InlineError>}
    </div>
    <div role="group" aria-labelledby="ui-language-heading">
      {(["pl", "en"] as const).map(value => <button key={value} type="button" lang={value}
        disabled={busy} aria-pressed={language === value} onClick={() => void change(value)}>
        {value === "pl" ? "PL · Polski" : "EN · English"}
      </button>)}
    </div>
  </section>;
}
