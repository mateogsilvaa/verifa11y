// One shared headless Chromium for the whole run. Every audit gets its own
// browser context (cheap), so audits can run concurrently without sharing
// state.
//
// Pages are not loaded from file:// URLs. Instead every page is served from a
// fake origin through request interception: the page itself is served from
// memory (so the verifier can audit a patched copy without writing it next to
// the original), and local resources (CSS, images) are served from disk, where
// the original page would find them, so a patched copy renders exactly like the
// original would. Requests to any other origin are aborted, which keeps
// audits offline and deterministic. Stylesheets that could not be loaded are
// reported, because contrast cannot be judged without them (ADR 0019).

import { spawn } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { isInside, type UnloadedStylesheet } from "./input.js";
import { gitRoot } from "./patchfile.js";

const ORIGIN = "http://verifa11y.local";
/**
 * Files are served under this prefix, by their path from the resource root.
 * References relative to the page keep it; root-absolute ones (/css/x.css) do
 * not, which is how the two are told apart.
 */
const FILES = "/~/";

let browserPromise: Promise<Browser> | null = null;

/** The only browser verifa11y renders with: Playwright's headless Chromium. */
export const BROWSER = "chromium-headless-shell";

const require = createRequire(import.meta.url);

/** The exact command that installs the browser this Playwright version expects. */
export function browserInstallCommand(): string {
  const { version } = require("playwright/package.json") as { version: string };
  return `npx playwright@${version} install ${BROWSER}`;
}

/**
 * Install the browser with the Playwright CLI that verifa11y depends on, so the
 * revision always matches. Resolves with the installer's exit code.
 */
export function installBrowser(opts: { withDeps?: boolean } = {}): Promise<number> {
  const cli = path.join(path.dirname(require.resolve("playwright/package.json")), "cli.js");
  const args = [cli, "install", ...(opts.withDeps ? ["--with-deps"] : []), BROWSER];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: ["ignore", "inherit", "inherit"] });
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
}

export function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium.launch({ headless: true }).catch((err: unknown) => {
      browserPromise = null;
      const message = err instanceof Error ? err.message : String(err);
      if (/Executable doesn't exist/i.test(message)) {
        throw new Error(
          `verifa11y renders pages in Playwright's headless Chromium, which is not installed.
` +
            `Install it once with:  npx verifa11y install-browser
` +
            `(the same as: ${browserInstallCommand()})`,
        );
      }
      throw err;
    });
  }
  return browserPromise;
}

export async function closeBrowser(): Promise<void> {
  if (!browserPromise) return;
  const b = await browserPromise;
  browserPromise = null;
  await b.close();
}

const MIME: Record<string, string> = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".avif": "image/avif",
  ".html": "text/html; charset=utf-8",
};

/** What a page may load from outside its own folder: what changes how it looks, nothing else. */
const isAsset = (file: string) => /^(text\/css|image\/|font\/)/.test(MIME[path.extname(file).toLowerCase()] ?? "");

const posix = (p: string) => p.split(path.sep).join("/");

export interface PageOptions {
  /**
   * Local resources are only read inside this folder (symlinks resolved).
   * Default: the git work tree that holds the page, else the whole disk. Outside
   * the page's own folder only stylesheets, images and fonts are ever served.
   */
  resourceRoot?: string;
}

/**
 * Open `html` as if it were the file at `filePath`, run `fn` on the page,
 * and dispose of the context.
 *
 * Page scripts never run: verifa11y v1 targets static HTML, and scripts would
 * make the DOM diverge from the source we patch. We cannot simply disable
 * JavaScript in the context, because then timers stop firing and axe.run()
 * never resolves. Instead the page is served with a CSP of script-src 'none',
 * which blocks every inline and external page script and inline event
 * handler, while code injected over CDP (axe, our evaluate calls) still runs.
 */
export async function withPage<R>(
  filePath: string,
  html: string,
  fn: (page: Page, unloaded: UnloadedStylesheet[]) => Promise<R>,
  opts: PageOptions = {},
): Promise<R> {
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const abs = path.resolve(filePath);
  const dir = path.dirname(abs);
  const given = opts.resourceRoot === undefined ? null : path.resolve(opts.resourceRoot);
  const root = given && isInside(given, abs) ? given : given ? dir : (gitRoot(abs) ?? path.parse(abs).root);
  const pageUrl = `${ORIGIN}${FILES}${path.relative(root, abs).split(path.sep).map(encodeURIComponent).join("/")}`;
  const unloaded = new Map<string, UnloadedStylesheet>();

  /** The file a local URL points at, or null. */
  const read = async (pathname: string): Promise<{ file: string; body: Buffer } | null> => {
    const candidates: string[] = [];
    if (pathname.startsWith(FILES)) {
      candidates.push(path.resolve(root, pathname.slice(FILES.length)));
    } else {
      // Root-absolute: the site's root is not known, so the nearest folder
      // that has the file, from the page's own up to the resource root.
      for (let d = dir; ; d = path.dirname(d)) {
        candidates.push(path.resolve(d, pathname.replace(/^\/+/, "")));
        if (d === root || d === path.dirname(d)) break;
      }
    }
    for (const file of candidates) {
      if (!isInside(root, file) || (!isInside(dir, file) && !isAsset(file))) continue;
      try {
        if (given && !isInside(await realpath(root), await realpath(file))) continue;
        return { file, body: await readFile(file) };
      } catch {
        // Not there: try the next folder.
      }
    }
    return null;
  };

  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const missing = (ref: string, reason: string) => {
      if (route.request().resourceType() === "stylesheet") unloaded.set(ref, { ref, reason });
    };
    if (url.origin !== ORIGIN) {
      missing(url.origin + url.pathname, "remote: files are audited offline");
      return route.abort();
    }
    if (url.href.split("#")[0] === pageUrl) {
      return route.fulfill({
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": "script-src 'none'",
        },
        body: html,
      });
    }
    let pathname = url.pathname;
    try {
      pathname = decodeURIComponent(pathname);
    } catch {
      // A malformed escape: look for it as written.
    }
    const ref = pathname.startsWith(FILES) ? posix(path.relative(dir, path.resolve(root, pathname.slice(FILES.length)))) : pathname;
    const found = await read(pathname);
    if (!found) {
      missing(ref, given ? "not found inside the allowed folder" : "file not found");
      return route.fulfill({ status: 404, body: "" });
    }
    const type = MIME[path.extname(found.file).toLowerCase()] ?? "application/octet-stream";
    if (type !== "text/css") missing(ref, "not a .css file");
    return route.fulfill({ status: 200, headers: { "content-type": type }, body: found.body });
  });

  try {
    const page = await context.newPage();
    await page.goto(pageUrl, { waitUntil: "load", timeout: 30_000 });
    await page.evaluate("globalThis.__name = globalThis.__name || ((f) => f)");
    return await fn(page, [...unloaded.values()]);
  } finally {
    await context.close();
  }
}
