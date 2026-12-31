import ts from "typescript";
import type { Plugin } from "vite";
import pl from "./src/lib/pl.json";
import en from "./src/lib/andy-en.json";

const fields = /^(what|where|title|label|heading|aria-label|aria-description|placeholder|hint|description|body|message|subtitle|tooltip|detail|actionLabel|confirmLabel|valueLabel|clearLabel|emptyLabel|advice|tag|syncedLabel)$/;

// Only translate authored interface literals. Never read or rewrite rendered DOM,
// project data, file names, transcript text, model output or control values.
export function translateSource(code: string, file: string) {
  const andy = /\/(AndyReview\.tsx|andyPlan\.ts)$/.test(file);
  const catalog = andy ? en : pl;
  const src = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const edits: { start: number; end: number; value: string }[] = [];
  const moduleName = file.split("/").pop()!.replace(/\.tsx?$/, "");
  // Only presentation helpers return localized strings. IDs, state machines and API payloads stay unchanged.
  const displayReturns = /^(editDetail|editRowTooltip|editKind|expandMediaPaths|localUpdateCheck|runNow|taskActivity|taskRun|threads|transcriptionProgress|shortcuts|modelOptions|subscriptionQuota|importQueue|cutReviewDetails|threadEditState|useCutAdjust|chatFailure|ExportStarNotice|ExportMenuItem|ProjectCard|ImportHistory|SkillVersionDiff|RevisionTargetHeader|SendProgress|ComputerProblems|ComputerUpdates|TranscriptionAction|YouTubePublishView|ModelSelectorParts|LinkedVideos|RemoteLibraryVideos|RunBundle|ProviderSettings|ProviderModels|StorageSettings|ListeningSettings|DesktopSettings|RemoteReconnectView|TranscriptionLanguageHints|StyleStage|LinkedDevicesSettings|AgentSignIn|FfmpegSetup|AllMediaSettings|EmptyTrashDialog|ComposerAttachments|NarrationConnection|ExportDialog|Turn|FirstSignIn|KitReview|StyleGuideEditorPage|LearnEditorPage|workspaceHooks)$/.test(moduleName);
  function visible(node: ts.Node) {
    // A standalone sentence can also be the initial value of a notice, or the argument of an error.
    const sentence = ts.isStringLiteral(node) && /^[A-Z].+ [^ ]+[.!?…]$/.test(node.text);
    let child = node;
    for (let p = node.parent; p; child = p, p = p.parent) {
      if (ts.isJsxAttribute(p)) return fields.test(p.name.getText(src));
      if (ts.isPropertyAssignment(p)) {
        const key = p.name.getText(src);
        if (fields.test(key) || sentence && /^(error|notice|failed|warning)$/.test(key)) return true;
        if (moduleName === "RunBundle" && /^(audio|models|segmenting|identifying|grouping|matching)$/.test(key)) return true;
        if (moduleName === "SendProgress" && key === "tip") return true;
        if ((moduleName === "Conversations" || moduleName === "TaskModelPicker") && key === "status") return true;
        if (andy) return /^(repeat|restart|aside|shorten|chapter|highlight|failed|cancelling|cancelled|unconfirmed)$/.test(key);
        if (moduleName === "undo") return /^(doing|done|failed)$/.test(key);
        if (moduleName === "taskRun") return /^(verb|doing)$/.test(key);
        if (moduleName === "ExportMenuItem") return key === "status";
        if (moduleName === "editKind" || moduleName === "taskActivity") {
          const owner = p.parent.parent;
          return ts.isVariableDeclaration(owner) && /^(WORDS|waitLabels)$/.test(owner.name.getText(src));
        }
        return key === "text" && /^(sourceCaches|TranscriptionAction|Conversations|threads|localUpdateCheck|ImportProgress|SendProgress|MediaPage|useCutAdjust|useWorkspaceQueue|ModelSelectorParts|TaskModelPicker|InterfaceZoomSettings)$/.test(moduleName);
      }
      if (sentence && (ts.isNewExpression(p) || ts.isThrowStatement(p))) return true;
      if (ts.isArrayLiteralExpression(p) && /^(ProjectCard|ExportVideo|RunBundle)$/.test(moduleName)) continue;
      if (ts.isReturnStatement(p) && moduleName === "ExportVideo" && (ts.isArrayLiteralExpression(child) || ts.isConditionalExpression(child))) return true;
      if (ts.isBindingElement(p)) return p.initializer === child && p.name.getText(src) === "playLabel";
      if ((ts.isReturnStatement(p) || ts.isArrowFunction(p)) && displayReturns) return true;
      if (ts.isReturnStatement(p) && /^(ProjectTabs|ProjectInfoPill|VideoFoldersSettings|deviceScope)$/.test(moduleName)) return true;
      if (moduleName === "librarySync" && ts.isReturnStatement(p)) return ts.isTemplateExpression(node);
      if (moduleName === "threads" && ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.PlusToken && p.left === child) continue;
      if (ts.isReturnStatement(p) && moduleName === "Composer" && ts.isStringLiteral(node) && node.text === "Whole video") return true;
      if (ts.isReturnStatement(p) && moduleName === "createdMixes")
        return ts.isStringLiteral(node) && node.text === "Main" || ts.isTemplateExpression(node) && node.head.text.startsWith("Created ");
      if (ts.isReturnStatement(p) && moduleName === "useWorkspaceQueue")
        return ts.isTemplateExpression(node) || ts.isStringLiteral(node) && /^(?:[A-Z]|, |final review)/.test(node.text);
      if (ts.isJsxExpression(p)) return !ts.isJsxAttribute(p.parent) || fields.test(p.parent.name.getText(src));
      if (ts.isTemplateSpan(p) && ts.isConditionalExpression(child)) return visible(p.parent);
      if (ts.isConditionalExpression(p) && p.condition !== child) continue;
      if (ts.isBinaryExpression(p) && p.right === child &&
          [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind)) continue;
      if (ts.isVariableDeclaration(p)) {
        const key = p.name.getText(src);
        return sentence || /label|title|message|hint|caption|placeholder|heading|tooltip|tip$|notice$|summary$|statusText$|deviceStatus$|error/i.test(key)
          || /^(holdSuffix|progressContent|choosing|LOADING_LATEST_EDIT|RATES_HINT|FINAL_CHECK|WORKING|PICKING_UP|newEditInstead|tagAct|cutWord|moveText)$/.test(key)
          || (moduleName === "ProjectUsageButton" && key === "cost")
          || (moduleName === "RunBundle" && key === "words")
          || (moduleName === "ProjectCard" && /^(step|reused)$/.test(key))
          || (moduleName === "Workspace" && key === "status")
          || /^(tip|transport|zoomShown|NOT_EXPORTED|NOTHING_CHANGED|TRANSCRIPT_WAIT|TIDYING)$/.test(key)
          || (moduleName === "threads" && /^(at|kept)$/.test(key))
          || (moduleName === "modelOptions" && /^(effortSummary|speedSummary)$/.test(key))
          || (moduleName === "LinkedDevicesSettings" && key === "accountStatus")
          || (moduleName === "ComputerUpdates" && key === "hereStatus")
          || (moduleName === "ListeningSettings" && /^(missingStatus|pickedName)$/.test(key))
          || (moduleName === "Composer" && key === "mode")
          || (moduleName === "ExportMenuItem" && key === "status")
          || (moduleName === "taskRun" && key === "verb");
      }
      if (ts.isCallExpression(p) && moduleName === "taskRun" && p.expression.getText(src) === "parts.join") return true;
      if (ts.isCallExpression(p) && moduleName === "editRowTooltip" && /^(parts[.]push|cutParts)$/.test(p.expression.getText(src))) return true;
      if (ts.isCallExpression(p) && sentence && /^(super|set[A-Z]\w*|fail|reject|warn|notify|toast)$/.test(p.expression.getText(src))) return true;
      if (ts.isCallExpression(p) && moduleName === "ShortcutsModal" && p.expression.getText(src) === "single")
        return p.arguments[1] === child || p.arguments[2] === child;
      if (ts.isCallExpression(p) && file.endsWith("/ReviewRail.tsx") && p.arguments[0] === child && /^(sectionLabel|section)$/.test(p.expression.getText(src))) return true;
      if (ts.isCallExpression(p)) return /^(named|setError|setMessage|setNotice|setStatusMessage|report)$/.test(p.expression.getText(src));
      if (ts.isReturnStatement(p) && file.endsWith("/Workspace.tsx") && ts.isTemplateExpression(node) && node.head.text === "Cut at ") return true;
      if (andy && (ts.isNewExpression(p) || ts.isReturnStatement(p))) return true;
      if (!ts.isParenthesizedExpression(p)) return false;
    }
    return false;
  }
  function visit(n: ts.Node) {
    if (ts.isTemplateExpression(n) && visible(n)) {
      // Edit literal ranges only. Interpolated expressions stay in place and run once.
      for (const part of [n.head, ...n.templateSpans.map(span => span.literal)]) {
        const key = part.text.trim().replace(/\s+/g, " ");
        if (!key || !Object.hasOwn(catalog, key)) continue;
        const raw = part.getText(src).slice(1, ts.isTemplateTail(part) ? -1 : -2);
        if (raw.replace(/\\n/g, "\n") !== part.text) continue;
        const leading = raw.match(/^(?:\s|\\n)*/)?.[0] ?? "";
        const trailing = raw.match(/(?:\s|\\n)*$/)?.[0] ?? "";
        const start = part.getStart(src) + 1 + leading.length;
        const translation = (catalog as Record<string, string>)[key]!;
        const pair = andy ? [part.text.trim(), translation] : [translation, part.text.trim()];
        edits.push({ start, end: start + raw.length - leading.length - trailing.length,
          value: "${__scarletText(" + pair.map(s => JSON.stringify(s)).join(",") + ")}" });
      }
    }
    if (ts.isJsxText(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const jsx = ts.isJsxText(n);
      const key = n.text.trim().replace(/\s+/g, " ");
      if (Object.hasOwn(catalog, key) && (jsx || visible(n))) {
        const original = jsx ? key.replaceAll("&amp;", "&") : n.text;
        const translated = (jsx ? "" : n.text.match(/^\s*/)?.[0] ?? "") + (catalog as Record<string, string>)[key]!
          + (jsx ? "" : n.text.match(/\s*$/)?.[0] ?? "");
        const pair = andy ? [original, translated] : [translated, original];
        const call = "__scarletText(" + pair.map(s => JSON.stringify(s)).join(",") + ")";
        const before = jsx ? n.text.length - n.text.trimStart().length : 0;
        const after = jsx ? n.text.length - n.text.trimEnd().length : 0;
        edits.push({ start: jsx ? n.pos + before : n.getStart(src), end: n.end - after,
          value: jsx || ts.isJsxAttribute(n.parent) ? "{" + call + "}" : call });
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(src);
  if (!edits.length) return;
  for (const e of edits.sort((a, b) => b.start - a.start)) code = code.slice(0, e.start) + e.value + code.slice(e.end);
  return 'import { uiText as __scarletText } from "/src/lib/language";\n' + code;
}

export function localize(): Plugin {
  return {
    name: "scarlet-ui-language", enforce: "pre",
    transform(code, id) {
      if (!id.includes("/apps/web/src/") || !/(\.tsx|\/(andyPlan|shortcuts|runNow|taskActivity|taskRun|threads|transcriptionProgress|editDetail|editRowTooltip|editKind|expandMediaPaths|localUpdateCheck|modelOptions|modelWarnings|subscriptionQuota|importQueue|cutReviewDetails|threadEditState|useCutAdjust|useWorkspaceQueue|chatFailure|sourceCaches|undo|projectUsage|createdMixes|useMediaProcessing|librarySync|reviewBarMarks|upload|workspaceHooks|appUpdate|exportDownload|otherComputersProviderUpdates|otherComputersUpdate|passCalls|recorder|requestError|requestStages|videoTools|youtube|useModelSelection|cutReview|deviceScope|modelPicker|useAppliedCut)\.ts)$/.test(id)
        || id.includes(".test.") || id.endsWith("/LanguageSettings.tsx")) return;
      const result = translateSource(code, id);
      if (result) return { code: result, map: null };
    },
  };
}
