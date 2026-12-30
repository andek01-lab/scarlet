import ts from "typescript";
import type { Plugin } from "vite";
import pl from "./src/lib/pl.json";
import en from "./src/lib/andy-en.json";

const fields = /^(what|where|title|label|heading|aria-label|aria-description|placeholder|hint|description|body|message|subtitle|tooltip|detail|actionLabel|confirmLabel|valueLabel|emptyLabel|advice|tag|syncedLabel)$/;

// Only translate authored interface literals. Never read or rewrite rendered DOM,
// project data, file names, transcript text, model output or control values.
export function translateSource(code: string, file: string) {
  const andy = /\/(AndyReview\.tsx|andyPlan\.ts)$/.test(file);
  const catalog = andy ? en : pl;
  const src = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const edits: { start: number; end: number; value: string }[] = [];
  function visible(node: ts.Node) {
    let child = node;
    for (let p = node.parent; p; child = p, p = p.parent) {
      if (ts.isJsxAttribute(p) || ts.isPropertyAssignment(p))
        return fields.test(p.name.getText(src)) || (andy && ts.isPropertyAssignment(p));
      if (ts.isJsxExpression(p)) return !ts.isJsxAttribute(p.parent) || fields.test(p.parent.name.getText(src));
      if (ts.isConditionalExpression(p) && p.condition !== child) continue;
      if (ts.isBinaryExpression(p) && p.right === child &&
          [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind)) continue;
      if (ts.isVariableDeclaration(p)) return /label|title|message|hint|error|caption|placeholder|heading|tooltip/i.test(p.name.getText(src));
      if (ts.isCallExpression(p) && file.endsWith("/ReviewRail.tsx") && p.arguments[0] === child && /^(sectionLabel|section)$/.test(p.expression.getText(src))) return true;
      if (ts.isCallExpression(p)) return /^(named|setError|setMessage|setNotice|setStatusMessage|report)$/.test(p.expression.getText(src));
      if (andy && (ts.isNewExpression(p) || ts.isReturnStatement(p))) return true;
      if (!ts.isParenthesizedExpression(p)) return false;
    }
    return false;
  }
  function visit(n: ts.Node) {
    if (ts.isTemplateExpression(n) && visible(n)) {
      // Only replace the fixed prefix, keeping project and file names verbatim.
      const prefix = n.head.text.trimEnd();
      if (Object.hasOwn(catalog, prefix) && n.head.getText(src).startsWith("`" + prefix)) {
        const plText = (catalog as Record<string, string>)[prefix]!;
        edits.push({ start: n.head.getStart(src) + 1, end: n.head.getStart(src) + 1 + prefix.length,
          value: "${__scarletText(" + JSON.stringify(plText) + "," + JSON.stringify(prefix) + ")}" });
      }
    }
    if (ts.isJsxText(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const jsx = ts.isJsxText(n);
      const key = jsx ? n.text.trim().replace(/\s+/g, " ") : n.text;
      if (Object.hasOwn(catalog, key) && (jsx || visible(n))) {
        const original = jsx ? key.replaceAll("&amp;", "&") : key;
        const translated = (catalog as Record<string, string>)[key]!;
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
  for (const e of edits.reverse()) code = code.slice(0, e.start) + e.value + code.slice(e.end);
  return 'import { uiText as __scarletText } from "/src/lib/language";\n' + code;
}

export function localize(): Plugin {
  return {
    name: "scarlet-ui-language", enforce: "pre",
    transform(code, id) {
      if (!id.includes("/apps/web/src/") || !/(\.tsx|\/andyPlan\.ts|\/shortcuts\.ts)$/.test(id)
        || id.includes(".test.") || id.endsWith("/LanguageSettings.tsx")) return;
      const result = translateSource(code, id);
      if (result) return { code: result, map: null };
    },
  };
}
