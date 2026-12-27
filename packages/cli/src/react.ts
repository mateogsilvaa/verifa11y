import { createRequire } from "node:module";
import path from "node:path";
import {
  DEFAULT_DEEP_CHECKS, allElements, attr, auditSource, elementStartingAt, escapeAttr,
  parseSource, runCodemod, setAttr, startTagOf, validatePatch, verifyPatch,
} from "verifa11y-core";
import { label } from "verifa11y-rules-core";

// The target project supplies React and the JavaScript TypeScript compiler.
// Only the parts of its API used by this integration are required.
interface Node {
  getStart(): number;
  getEnd(): number;
  getText(): string;
}

interface Attribute extends Node {
  name: Node;
  initializer?: Node;
}

interface Tag extends Node {
  tagName: Node;
  attributes: { properties: Node[] };
}

interface Compiler {
  ScriptTarget: { ES2022: number };
  ModuleKind: { CommonJS: number };
  JsxEmit: { ReactJSX: number };
  DiagnosticCategory: { Error: number };
  createSourceFile(file: string, source: string, target: number, setParents: boolean): Node;
  forEachChild(node: Node, visit: (node: Node) => void): void;
  isJsxOpeningElement(node: Node): node is Tag;
  isJsxSelfClosingElement(node: Node): node is Tag;
  isJsxAttribute(node: Node): node is Attribute;
  isStringLiteral(node: Node): node is Node & { text: string };
  transpileModule(source: string, options: {
    fileName: string;
    reportDiagnostics: boolean;
    compilerOptions: { jsx: number; module: number; target: number; esModuleInterop: boolean };
  }): { outputText: string; diagnostics?: { category: number; messageText: unknown }[] };
  flattenDiagnosticMessageText(message: unknown, newline: string): string;
}

type AttributeName = "aria-label" | "aria-labelledby";

export async function fixReactControl(file: string, source: string, id: string) {
  if (!/\.(?:tsx|jsx)$/i.test(file)) throw new Error("expected a React .tsx or .jsx component");
  if (!/^[\w-]+$/.test(id)) throw new Error("--id must be a non-empty literal id using letters, digits, underscores or hyphens");
  const absolute = path.resolve(file);
  const load = createRequire(absolute);
  const ts = load("typescript") as Compiler;
  if (typeof ts.createSourceFile !== "function" || typeof ts.transpileModule !== "function") {
    throw new Error("fix-react needs a project TypeScript compiler with the JavaScript API (for example TypeScript 5)");
  }
  const react = load("react") as { createElement(component: unknown): unknown };
  const { renderToStaticMarkup } = load("react-dom/server") as { renderToStaticMarkup(element: unknown): string };

  const render = (text: string) => {
    const result = ts.transpileModule(text, {
      fileName: absolute,
      reportDiagnostics: true,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
      },
    });
    const error = result.diagnostics?.find((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
    if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
    const loaded: { exports: { default?: unknown } } = { exports: {} };
    // Both runs execute the explicitly selected, trusted project component.
    const evaluate = new Function("require", "module", "exports", "__filename", "__dirname", result.outputText);
    evaluate(load, loaded, loaded.exports, absolute, path.dirname(absolute));
    if (typeof loaded.exports.default !== "function") throw new Error("expected a default-exported React component function");
    const markup = renderToStaticMarkup(react.createElement(loaded.exports.default));
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Component preview</title></head><body><main>${markup}</main></body></html>`;
  };

  const candidates: Tag[] = [];
  const visit = (node: Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
      if (attributes.some(({ name, initializer }) =>
        name.getText() === "id" && initializer && ts.isStringLiteral(initializer) && initializer.text === id)) {
        candidates.push(node);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(absolute, source, ts.ScriptTarget.ES2022, true));
  const tag = candidates[0];
  if (candidates.length !== 1 || !tag || !["input", "select", "textarea"].includes(tag.tagName.getText())) {
    throw new Error("expected one native JSX form control with the requested literal id");
  }
  const props = tag.attributes.properties;
  if (props.some((prop) => !ts.isJsxAttribute(prop) || ["aria-label", "aria-labelledby"].includes(prop.name.getText()))) {
    throw new Error("the target must have no spread props or existing accessible label");
  }

  const htmlFile = `${absolute}.html`;
  const before = render(source);
  const baseline = await auditSource(htmlFile, before, { rules: ["label", "select-name"] });
  const tree = parseSource(before);
  if (allElements(tree).filter((el) => attr(el, "id") === id).length !== 1) {
    throw new Error("the rendered id must occur exactly once");
  }
  const finding = baseline.findings.find((item) => item.context.attributes.id === id);
  const element = finding?.sourceRange ? elementStartingAt(tree, finding.sourceRange.start) : null;
  const start = element && startTagOf(before, element);
  if (!finding || !start || element?.tagName !== tag.tagName.getText()) {
    throw new Error("no matching label violation on the rendered form control");
  }

  const proposal = runCodemod(label, finding, before).patch;
  if (!proposal) throw new Error("the label rule could not derive a label from the rendered component");
  const htmlEdit = validatePatch(before, finding, proposal);
  if (!htmlEdit.ok) throw new Error(htmlEdit.reason);
  const candidate = allElements(parseSource(htmlEdit.applied.patched)).find((el) => attr(el, "id") === id);
  const name: AttributeName = candidate && attr(candidate, "aria-labelledby") ? "aria-labelledby" : "aria-label";
  const value = candidate && attr(candidate, name);
  if (!value) throw new Error("this component correction requires a single aria-label or aria-labelledby attribute");
  const expected = before.slice(0, start.range.start) + setAttr(start.text, name, value) + before.slice(start.range.end);
  if (expected !== htmlEdit.applied.patched) throw new Error("the label rule requires edits outside the target JSX element");

  const tagText = source.slice(tag.getStart(), tag.getEnd());
  const end = /\s*\/?>$/.exec(tagText);
  if (!end) throw new Error("could not locate the end of the JSX tag");
  const offset = tag.getStart() + end.index;
  const patched = source.slice(0, offset) + ` ${name}="${escapeAttr(value)}"` + source.slice(offset);
  const expectedTag = setAttr(start.text, name, value);
  const renderedTag = start.text.endsWith("/>") && !start.text.endsWith(" />")
    ? expectedTag.replace(/ \/>$/, "/>")
    : expectedTag;
  const rendered = render(patched);
  if (rendered !== before.slice(0, start.range.start) + renderedTag + before.slice(start.range.end)) {
    throw new Error("the patched component did not render exactly the proposed HTML change");
  }

  const { verification } = await verifyPatch({
    file: htmlFile, src: before, finding, patch: { ...proposal, before: start.text, after: renderedTag },
    baseline, rule: label, checks: DEFAULT_DEEP_CHECKS,
  });
  if (verification.status !== "verified") throw new Error(`${verification.status}: ${verification.reason}`);
  const line = source.slice(0, tag.getStart()).split("\n").length;
  return { patched, line, finding, verification };
}
