// Reading the HTML file under audit. What verifa11y cannot audit or patch
// faithfully is refused or reported here, never processed silently (ADR 0019).

import { readFile } from "node:fs/promises";
import path from "node:path";

export interface HtmlInput {
  text: string;
  /** "utf-8" (also for plain ASCII), or the encoding the file was decoded with. */
  encoding: string;
}

/** The charset a page declares in its first 1024 bytes, or windows-1252, the HTML default. */
function declaredEncoding(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  const label = /<meta[^>]+charset\s*=\s*["']?\s*([\w:.-]+)/i.exec(bytes.subarray(0, 1024).toString("latin1"))?.[1];
  try {
    const encoding = new TextDecoder(label).encoding;
    // The bytes are already known not to be UTF-8, whatever the page says.
    if (label && !encoding.startsWith("utf-")) return encoding;
  } catch {
    // Unknown label.
  }
  return "windows-1252";
}

/** Read an HTML file for auditing, in whatever encoding it is written. Refuses anything but .html and .htm. */
export async function readHtml(file: string): Promise<HtmlInput> {
  // Read first: a missing file or a directory has its own, better error.
  const bytes = await readFile(file);
  if (!/\.html?$/i.test(file)) {
    throw new Error(
      `${file} is not an .html file. Components and templates (JSX, Vue, PHP...) are not the HTML that users get: ` +
        "audit the rendered page saved as .html, or the running site with `verifa11y site <url>`",
    );
  }
  try {
    // ignoreBOM keeps the BOM in the text, so offsets and patches match the file.
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    const encoding = declaredEncoding(bytes);
    return { text: new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes), encoding };
  }
}

/** Read an HTML file that will be patched: patches are UTF-8 text, so the file must be too. */
export async function readPatchableHtml(file: string): Promise<string> {
  const { text, encoding } = await readHtml(file);
  if (encoding !== "utf-8") {
    throw new Error(`${file} is not UTF-8 (read as ${encoding}), so a patch would not apply to it. Convert the file, and its <meta charset>, to UTF-8 first`);
  }
  return text;
}

/** A warning when the source still holds template syntax, or null. Code samples, scripts and comments do not count. */
export function templateWarning(src: string): string | null {
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  const visible = src
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/<(script|style|pre|code|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, blank);
  const m = /\{%|\{\{|<%|<\?(?:php|=)/i.exec(visible);
  if (!m) return null;
  const line = visible.slice(0, m.index).split("\n").length;
  return `looks like a template ("${m[0]}" on line ${line}): it is audited as written, not as rendered, so results may not match what users get`;
}

export function encodingWarning(encoding: string): string | null {
  return encoding === "utf-8" ? null : `not UTF-8 (read as ${encoding}): it can be audited but not patched`;
}

export interface UnloadedStylesheet {
  /** As close as possible to how the page refers to it. */
  ref: string;
  reason: string;
}

export function stylesheetWarning(unloaded: UnloadedStylesheet[]): string | null {
  if (unloaded.length === 0) return null;
  const shown = unloaded.slice(0, 5).map((u) => `${u.ref} (${u.reason})`);
  if (unloaded.length > shown.length) shown.push(`and ${unloaded.length - shown.length} more`);
  return `${unloaded.length} stylesheet(s) not loaded, so contrast and visual results may be wrong or missing: ${shown.join(", ")}`;
}

/** Whether `child` is `dir` or inside it. */
export function isInside(dir: string, child: string): boolean {
  const rel = path.relative(dir, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}
