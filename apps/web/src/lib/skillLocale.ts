import type { Skill } from "@scarlet/shared";

const categories: Record<string, string> = {
  "Getting started": "Pierwsze kroki", "Story and pacing": "Narracja i tempo",
  Sound: "Dźwięk", "Picture and graphics": "Obraz i grafika", Delivery: "Publikacja",
  Examples: "Przykłady", Favorites: "Ulubione", "Other skills": "Pozostałe umiejętności",
  "Changed in two places": "Zmieniono w dwóch miejscach",
  "Changed on two computers": "Zmieniono na dwóch komputerach",
};
export function categoryLabel(name: string) {
  return document.documentElement.lang === "pl" && Object.hasOwn(categories, name) ? categories[name]! : name;
}

const bundled: Record<string, [string, string]> = {
  "add-captions": [
    "Caption the current edit using the active style and short, readable lines.",
    "Dodaj napisy w aktywnym stylu, w krótkich i czytelnych wierszach."
  ],
  "b-roll": [
    "Add B-roll and motion graphics only when the editor asks for them, in their words or a skill of theirs. Suggest cutaways that show something the viewer can’t get from the narration alone.",
    "Dodaj przebitki i animowane grafiki tylko na prośbę montażysty."
  ],
  "brian-edit-style": [
    "Use Brian’s style for Matt’s reaction and story videos only when requested. It pairs a fast teaser and hard trim with substantial clips, live reactions, factual cards and light music.",
    "Zastosuj styl Briana w filmach Matta z reakcjami i opowieściami."
  ],
  "clean-up-audio": [
    "Clean up the voice recordings, such as hiss, hum, fan noise, rumble and a roomy echo, so the speech sounds clear and natural and nobody hears the processing.",
    "Oczyść głos z szumu, przydźwięku i zakłóceń."
  ],
  "clips": [
    "Turn the strongest 15–90 second moments of a finished video into separate social mixes with burned-in captions, leaving the finished video untouched.",
    "Utwórz klipy z najlepszych fragmentów gotowego filmu trwających od 15 do 90 sekund."
  ],
  "color-match": [
    "Grade footage, improve the look, fix casts or exposure, match shots and references, or work with Log.",
    "Dopasuj kolory, popraw ekspozycję i usuń zafarby."
  ],
  "commentary": [
    "Edit a reaction video or breakdown with well-timed responses, clear voices, a consistent reaction camera and genuine source material.",
    "Zmontuj film z reakcją lub analizą, odpowiednio rozmieszczając komentarze."
  ],
  "dialogue-pass": [
    "Make a first dialogue cut by trimming distracting pauses, fillers, redundant takes and production talk while preserving the speaker’s flow.",
    "Przygotuj wstępny montaż dialogów, skracając rozpraszające pauzy."
  ],
  "even-levels": [
    "Even out the sound so every voice sits at one steady level, nothing jumps out or drops away, and the finished video hits the loudness the platform expects.",
    "Wyrównaj głośność wszystkich głosów."
  ],
  "find-sources": [
    "Find and place the original sources behind specific attributed claims only when the editor or their skill asks. Use supplied material directly and search only for missing citations.",
    "Znajdź i umieść oryginalne źródła wskazanych fragmentów."
  ],
  "fit-length": [
    "Bring the edit to a running time the editor names, such as “get this under ten minutes”, by taking out the passages the video needs least.",
    "Dopasuj czas trwania filmu do wskazanej długości."
  ],
  "frame-screen": [
    "Direct a screen recording around the speaker’s words, with readable close-ups, timed highlights, live demonstrations and room for reactions.",
    "Dopasuj kadrowanie nagrania ekranu do wypowiedzi."
  ],
  "highlight-reel": [
    "Cut a music-driven event recap, montage or sizzle reel around peak moments, short soundbites, matched color and simple titles.",
    "Zmontuj dynamiczną relację z wydarzenia lub zestaw najlepszych ujęć w rytm muzyki."
  ],
  "hook": [
    "Suggest a hook or cold open, the strongest moment from later in the video played at the very start, for the editor to play and keep or send back for another. Nothing goes in front without the editor's say.",
    "Zaproponuj mocne otwarcie filmu, wykorzystując najlepszy moment."
  ],
  "matt-talking-head": [
    "Edit Matt’s talking-head video in the active style with tight dialogue, spoken editing notes, clean sound, framed demos, real sources, motion graphics and his sponsor return.",
    "Zmontuj wystąpienie Matta przed kamerą w aktywnym stylu."
  ],
  "motion-graphics": [
    "Make explainers, split screens, floating graphics and overlays timed to speech only when the editor asks for them in their words or a skill of theirs.",
    "Przygotuj objaśnienia, podział ekranu i animowane grafiki."
  ],
  "multi-cam": [
    "Sync multi-camera angles and separate audio tracks, identify each camera and speaker, and cut between angles with natural pacing for podcasts, interviews and conversations.",
    "Zsynchronizuj ujęcia z wielu kamer i osobne ścieżki dźwiękowe."
  ],
  "music-under-speech": [
    "Dip music under speech so every word sits clearly on top, and let it come back up in the pauses and where nobody speaks.",
    "Ścisz muzykę podczas wypowiedzi, by każde słowo było wyraźne."
  ],
  "podcast": [
    "Edit a podcast or interview with natural conversation, synchronized angles and microphones, balanced voices and understated speaker introductions.",
    "Zmontuj podcast lub wywiad z zachowaniem naturalnego rytmu rozmowy."
  ],
  "product-demo": [
    "Edit a product demo or launch around the benefit, with tight pacing, readable interactions, music-timed reveals and a clear closing offer.",
    "Zmontuj prezentację lub premierę produktu, eksponując korzyści."
  ],
  "punch-in": [
    "Punch in and out on a talking head, tighter for emphasis and across a jump cut where two pieces of the same shot meet, keeping the face well placed in every framing.",
    "Zmieniaj zbliżenie na prowadzącego, aby podkreślać ważne słowa."
  ],
  "short": [
    "Make a standalone vertical Reel, TikTok or YouTube Short with an immediate hook, a fast payoff, varied framing and bold captions.",
    "Utwórz samodzielny pionowy film na Reels, TikTok lub YouTube Shorts."
  ],
  "speed-through-waits": [
    "Play waits in a screen recording fast instead of cutting them, so the viewer sees the work happen, such as installs, builds, renders, generation and loading.",
    "Przyspiesz oczekiwanie w nagraniu ekranu zamiast je wycinać."
  ],
  "split-edits": [
    "J and L cuts, where a join's sound leads or trails its picture, so conversations, interviews and reactions flow across the cut instead of switching sound and picture on the same frame.",
    "Zastosuj cięcia J i L, w których dźwięk wyprzedza obraz lub trwa dłużej."
  ],
  "sponsor-segue": [
    "Place a recorded sponsor segue at a natural break near the end of the first half, leading straight into the sponsor integration.",
    "Wstaw nagrany segment sponsorski w naturalnej przerwie."
  ],
  "talking-head": [
    "Edit a solo presenter or explainer with tight dialogue, clear sound, purposeful framing, supporting visuals and consistent color.",
    "Zmontuj wystąpienie prowadzącego lub film objaśniający, skracając wypowiedzi."
  ],
  "transitions": [
    "Choose where a transition earns its place instead of a straight cut, such as a dissolve for time passing or a dip to black between chapters, and keep the style consistent across the video.",
    "Wybierz miejsca, w których warto zastosować przejście zamiast cięcia."
  ],
  "tutorial": [
    "Edit a screen tutorial or coding walkthrough so the viewer can follow each action, read the result and skip the dead time.",
    "Zmontuj samouczek ekranowy lub pokaz programowania w czytelnej kolejności."
  ],
  "video-essay": [
    "Edit a documentary, video essay or narrated story with deliberate pacing, authentic interviews and archival evidence, a restrained score and clear chapters.",
    "Zmontuj dokument, esej filmowy lub opowieść z narracją."
  ],
  "vlog": [
    "Edit a travel or lifestyle story with the creator’s own footage, spontaneous moments, natural location sound and consistent color.",
    "Zmontuj historię podróżniczą lub codzienną, zachowując styl autora."
  ]
};

export function skillDescription(skill?: Pick<Skill, "description" | "source" | "name">) {
  if (!skill || document.documentElement.lang !== "pl" ||
    (skill.source !== "bundled" && skill.source !== "seed")) return skill?.description;
  const entry = bundled[skill.name];
  return entry && entry[0] === skill.description ? entry[1] : skill.description;
}
