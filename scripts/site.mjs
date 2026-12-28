#!/usr/bin/env node
// Builds and checks the project website (site/ -> .site-build/).
//
//   node scripts/site.mjs build   copy site/ and the demo recording into .site-build/
//   node scripts/site.mjs serve   build, then serve .site-build/ on http://localhost:4173 (PORT to change)
//   node scripts/site.mjs check   build, then fail if
//                                 - verifa11y/axe-core report any WCAG 2.x A/AA violation on the page (desktop and
//                                   375px wide), or the page scrolls sideways on a phone or tablet,
//                                 - a number marked data-metric differs from the benchmark reports, or
//                                 - the interactive examples, comparisons, results or setup search break.
//
// The page claims it is checked before every deploy; this is that check.

import assert from "node:assert/strict";
import { once } from "node:events";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, ".site-build");
const require = createRequire(import.meta.url);

async function build() {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await cp(path.join(ROOT, "site"), OUT, { recursive: true });
  await cp(path.join(ROOT, "docs/demo.svg"), path.join(OUT, "demo.svg"));
  await cp(path.join(ROOT, "bench/codemod/metrics.json"), path.join(OUT, "benchmark.json"));
  // Self-hosted fonts (OFL-1.1): no request ever leaves for a font CDN.
  await mkdir(path.join(OUT, "fonts"), { recursive: true });
  for (const [pkg, file] of [
    ["@fontsource-variable/geist", "geist-latin-wght-normal.woff2"],
    ["@fontsource-variable/geist-mono", "geist-mono-latin-wght-normal.woff2"],
  ]) {
    const dir = path.dirname(require.resolve(`${pkg}/package.json`));
    await cp(path.join(dir, "files", file), path.join(OUT, "fonts", file));
    await cp(path.join(dir, "LICENSE"), path.join(OUT, "fonts", `${file.split("-latin")[0]}-OFL.txt`));
  }
  // Tool logos from Simple Icons (CC0), inlined as <symbol>s: no request to a CDN. The brands themselves stay
  // their owners' trademarks; they are shown to say where verifa11y runs (MCP hosts, CLIs, CI).
  const index = path.join(OUT, "index.html");
  const html = await readFile(index, "utf8");
  await writeFile(index, html.replace("<!-- brand-icons -->", await brandSymbols()), "utf8");
  console.log(`built ${path.relative(ROOT, OUT)}/`);
}

const BRANDS = ["claudecode", "claude", "cursor", "windsurf", "zedindustries", "cline", "githubcopilot", "googlegemini", "jetbrains", "opencode", "warp", "amp", "ollama", "githubactions", "github"];

async function brandSymbols() {
  const dir = path.dirname(require.resolve("simple-icons/icons/github.svg"));
  const out = [];
  for (const slug of BRANDS) {
    const svg = await readFile(path.join(dir, `${slug}.svg`), "utf8");
    const d = /<path d="([^"]+)"/.exec(svg)?.[1];
    if (!d) throw new Error(`no path in simple-icons/${slug}.svg`);
    out.push(`<symbol id="lg-${slug}" viewBox="0 0 24 24"><path fill="currentColor" d="${d}"/></symbol>`);
  }
  return out.join("");
}

/* Numbers -------------------------------------------------------------- */

function wilson(k, n, z = 1.96) {
  if (n === 0) return [0, 1];
  const p = k / n;
  const den = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [k === 0 ? 0 : Math.max(0, mid - half), k === n ? 1 : Math.min(1, mid + half)];
}
const trim = (x) => (100 * x).toFixed(1).replace(/\.0$/, "");
const percentage = (k, n) => `${((100 * k) / n).toFixed(1)}%`;
const ci = (k, n) => {
  const [lo, hi] = wilson(k, n);
  return `[${trim(lo)}–${trim(hi)}]`;
};

async function expectedMetrics() {
  const read = async (f) => JSON.parse(await readFile(path.join(ROOT, f), "utf8"));
  const codemod = await read("bench/codemod/metrics.json");
  const naive = await read("bench/baselines/naive/metrics.json");
  const m = {};
  const sets = ["dev", "eval"];
  for (const s of sets) if (!codemod.bySet?.[s] || !naive.bySet?.[s]) throw new Error(`metrics.json has no "${s}" set`);
  m["codemod.version"] = codemod.versions["verifa11y-core"];
  m["codemod.all.regression"] = codemod.overall.regression;
  for (const [s, result] of Object.entries({ all: codemod, ...codemod.bySet })) {
    const { verified, detected, proposed } = result.overall;
    m[`codemod.${s}.detected`] = detected.toLocaleString("en-US");
    m[`codemod.${s}.fixRate`] = percentage(verified, detected);
    m[`codemod.${s}.precision`] = percentage(verified, proposed);
    const contrast = result.byRule["color-contrast"];
    m[`contrast.${s}.verified`] = contrast.verified;
    m[`contrast.${s}.skipped`] = contrast.skipped;
  }
  m["pages.all"] = codemod.pages;
  for (const s of sets) m[`pages.${s}`] = codemod.bySet[s].pages;
  for (const s of sets) {
    const c = codemod.bySet[s].byTier["0"];
    m[`codemod.${s}.verified`] = c.verified;
    m[`codemod.${s}.proposed`] = c.proposed;
    m[`codemod.${s}.ci`] = ci(c.verified, c.proposed);
    const n = naive.bySet[s].overall;
    m[`naive.${s}.verified`] = n.verified;
    m[`naive.${s}.proposed`] = n.proposed;
    m[`naive.${s}.precision`] = percentage(n.verified, n.proposed);
    m[`naive.${s}.ci`] = ci(n.verified, n.proposed);
    m[`naive.${s}.applied`] = n.applied;
    m[`naive.${s}.rejected`] = n.applied - n.verified;
    m[`naive.${s}.axeAccepted`] = n.axeAccepted;
    m[`naive.${s}.axeRejected`] = n.axeAccepted - n.verified;
    m[`naive.${s}.sourceAccepted`] = n.sourceAccepted;
    m[`naive.${s}.sourceRejected`] = n.sourceAccepted - n.verified;
  }
  m["codemod.all.verified"] = sets.reduce((t, s) => t + codemod.bySet[s].byTier["0"].verified, 0);
  m["codemod.all.proposed"] = sets.reduce((t, s) => t + codemod.bySet[s].byTier["0"].proposed, 0);
  m["naive.all.axeOnlyRejected"] = sets.reduce((t, s) => t + naive.bySet[s].overall.axeAccepted - naive.bySet[s].overall.verified, 0);
  return m;
}

async function checkMetrics(html) {
  const expected = await expectedMetrics();
  const errors = [];
  let count = 0;
  for (const match of html.matchAll(/<[^>]*\bdata-metric="([^"]+)"[^>]*>([^<]*)</g)) {
    count++;
    const [, key, shown] = match;
    if (!(key in expected)) errors.push(`unknown metric "${key}"`);
    else if (String(expected[key]) !== shown.trim()) errors.push(`${key}: page says "${shown.trim()}", reports say "${expected[key]}"`);
  }
  if (count === 0) errors.push("no data-metric numbers found");
  // Bar lengths (style="--v:N") must match the same reports.
  for (const match of html.matchAll(/<[^>]*\bdata-bar="([^"]+)"[^>]*style="--v:(\d+)"[^>]*>/g)) {
    count++;
    const [, key, v] = match;
    if (!(key in expected)) errors.push(`unknown bar metric "${key}"`);
    else if (String(expected[key]) !== v) errors.push(`bar ${key}: page draws ${v}, reports say ${expected[key]}`);
  }
  return { count, errors, expected };
}

/* Accessibility --------------------------------------------------------- */

async function checkAccessibility(file) {
  const { auditFile, closeBrowser } = await import("verifa11y-core");
  const { createCoreRegistry } = await import("verifa11y-rules-core");
  try {
    const r = await auditFile(file, { rules: createCoreRegistry().axeIds() });
    return r.all.map((v) => `${v.ruleId} at ${v.selector}${v.sourceLines ? ` (line ${v.sourceLines.start})` : ""}`);
  } finally {
    await closeBrowser();
  }
}

// axe cannot resolve clipped text. A paused link can sit at the faintest point of the mask.
async function checkMarqueeContrast(page) {
  const ratios = await page.locator(".marquee").evaluate(async (strip) => {
    const first = strip.querySelector("a");
    // Theme changes transition the link color even when triggered from the keyboard.
    await Promise.all(first.getAnimations().map((animation) => animation.finished));
    const { Color, getContrast } = globalThis.axe.commons.color;
    const parse = (css) => new Color().parseString(css);
    const mask = getComputedStyle(strip).maskImage;
    const stops = mask === "none" ? [] : mask.match(/rgba?\([^)]+\)/g);
    if (!stops) throw new Error(`Cannot measure the marquee mask: ${mask}`);
    const opacity = Math.min(1, ...stops.map((stop) => parse(stop).alpha));
    const background = parse(getComputedStyle(document.body).backgroundColor);
    const link = getComputedStyle(first);
    return [link.color, link.getPropertyValue("--accent").trim()].map((css) => {
      const foreground = parse(css);
      foreground.alpha *= opacity;
      return getContrast(background, foreground);
    });
  });
  for (const ratio of ratios) assert.ok(ratio >= 4.5, `Marquee link contrast at the edge: ${ratio}:1`);
}

// Serve the build over HTTP as on Pages. file: skips the asynchronous rule breakdown.
async function checkInteractive(expected) {
  const coreRequire = createRequire(path.join(ROOT, "packages/core/package.json"));
  const { chromium } = coreRequire("playwright");
  const browser = await chromium.launch();
  const server = siteServer();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    // Reduced motion: the settled page, not a frame halfway through an animation.
    const page = await browser.newPage({
      viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", colorScheme: "light",
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (response) => {
      if (response.request().resourceType() === "image" && !response.ok()) {
        errors.push(`Image returned ${response.status()} at ${response.url()}`);
      }
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForSelector(".rules tbody tr");
    await page.evaluate(() => document.fonts.ready);
    await page.addScriptTag({ path: coreRequire.resolve("axe-core/axe.min.js") });
    const found = await page.evaluate(async () => {
      const r = await globalThis.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
      return r.violations.map((v) => `${v.id} at ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    });
    await page.locator(".next").press("ArrowRight");
    assert.equal(await page.locator(".page-num b").textContent(), "2");
    await page.locator(".prev").click();
    assert.ok(await page.locator("#p-contrast").isVisible());

    // The looping strip must expose each link only once, including in reduced motion.
    const guides = page.locator(".mq-list a");
    const logos = await guides.allTextContents();
    assert.equal(logos.length, 17);
    assert.equal(new Set(logos).size, logos.length);
    await guides.first().focus();
    for (let i = 0; i < logos.length; i++) {
      if (i) await page.keyboard.press("Tab");
      const visible = await guides.nth(i).evaluate((link) => {
        const box = link.getBoundingClientRect();
        const bounds = link.closest(".marquee").getBoundingClientRect();
        return link === document.activeElement && box.left >= bounds.left && box.right <= bounds.right;
      });
      assert.ok(visible, `Tab should reveal the entire ${logos[i]} link`);
    }
    await page.locator('.mq-list [data-tool="gha"]').click();
    assert.ok(await page.locator("#p-gha").isVisible());

    await page.locator("#scan-progress").press("Home");
    assert.equal(await page.locator('[data-hud="ok"]').textContent(), "0");
    await page.locator(".scan-end").click();
    assert.equal(await page.locator('[data-hud="ok"]').textContent(), "3");
    assert.equal(await page.locator('[data-hud="no"]').textContent(), "1");

    const cases = page.locator(".scenario-list button");
    assert.equal(await cases.count(), 7);
    for (const [label, failures] of [["Navigation role", 0], ["Image description", 2]]) {
      await cases.filter({ hasText: label }).click();
      assert.equal(await page.locator(".scenario-content .va-checks li").count(), 6);
      assert.equal(await page.locator(".scenario-content .va-checks li.no").count(), failures);
    }
    assert.equal(await page.locator(".compare tbody tr:visible").count(), 7);
    assert.ok(await page.locator(".comparison table").isVisible());
    assert.ok(await page.locator(".bars").isVisible());

    for (const set of ["eval", "dev", "all"]) {
      await page.locator(`[data-set="${set}"]`).click();
      for (const key of ["detected", "verified", "proposed", "precision", "fixRate"]) {
        const shown = await page.locator(`[data-stat="${key}"]`).textContent();
        assert.equal(shown, String(expected[`codemod.${set}.${key}`]), `${set} ${key}`);
      }
    }
    await page.locator('[data-sort="verified"]').click();
    const counts = await page.locator(".rules tbody tr").evaluateAll((rows) => rows.map((row) => Number(row.cells[2].textContent)));
    assert.deepEqual(counts, [...counts].sort((a, b) => b - a));

    await page.locator("#tool-search").fill("codex");
    assert.ok(await page.locator("#p-codex").isVisible());
    await page.locator("#tool-search").fill("no-such-tool");
    assert.equal(await page.locator(".tool-panel:visible").count(), 0);
    await page.locator(".clear-search").click();
    assert.ok(await page.locator("#tool-search:focus").isVisible());
    assert.equal(await page.locator(".tool-panel:visible").count(), 1);

    await page.locator(".theme").click();
    await page.locator(".reset-link").click();
    await page.locator(".hold").click();
    assert.ok(await page.locator("#reset").isVisible(), "a short press must not reset preferences");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    await page.locator(".alternative").click();
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "light");

    for (const width of [375, 320, 900, 1440]) {
      await page.setViewportSize({ width, height: 812 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (overflow > 0) found.push(`the page scrolls sideways by ${overflow}px at ${width}px wide`);
      const selector = await page.locator(".scenario-list").boundingBox();
      const panel = await page.locator(".scenario-window").boundingBox();
      assert.equal(selector.x, panel.x, `scenario selector left edge at ${width}px`);
      assert.equal(selector.width, panel.width, `scenario selector width at ${width}px`);
    }

    // Check motion as well as the static fallback, without assuming a particular frame rate.
    const strip = page.locator(".mq-list");
    const pause = page.locator(".mq-toggle");
    assert.ok(await pause.isHidden());
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await strip.evaluate((list) => list.parentElement.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForFunction(() => parseFloat(document.querySelector(".mq-list").style.translate) < -2);
    await pause.press("Enter");
    const stopped = await strip.evaluate((list) => list.style.translate);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await strip.evaluate((list) => list.style.translate), stopped);
    await pause.press("Enter");
    await page.waitForFunction((previous) => document.querySelector(".mq-list").style.translate !== previous, stopped);
    await checkMarqueeContrast(page);
    await page.locator(".theme").press("Enter");
    await checkMarqueeContrast(page);
    assert.deepEqual(errors, [], "errors on the website");
    return found;
  } finally {
    server.close();
    await browser.close();
  }
}

const cmd = process.argv[2];
if (cmd === "build") {
  await build();
} else if (cmd === "check") {
  await build();
  const page = path.join(OUT, "index.html");
  const html = await readFile(page, "utf8");
  const metrics = await checkMetrics(html);
  const violations = await checkAccessibility(page);
  const phone = await checkInteractive(metrics.expected);
  for (const e of metrics.errors) console.error(`numbers: ${e}`);
  for (const v of violations) console.error(`accessibility: ${v}`);
  for (const v of phone) console.error(`accessibility (phone): ${v}`);
  if (metrics.errors.length || violations.length || phone.length) process.exit(1);
  console.log(`site check passed: ${metrics.count} numbers match the reports, interactions work, and axe-core reported no WCAG 2.x A/AA violation on desktop or phone.`);
} else if (cmd === "serve") {
  await build();
  const port = Number(process.env.PORT ?? 4173);
  siteServer().listen(port, "127.0.0.1", () => console.log(`serving ${path.relative(ROOT, OUT)}/ on http://localhost:${port}`));
} else {
  console.error("usage: node scripts/site.mjs build|serve|check");
  process.exit(2);
}

function siteServer() {
  const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".webp": "image/webp", ".json": "application/json", ".woff2": "font/woff2" };
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, "") || "index.html";
    const file = path.join(OUT, rel);
    if (!file.startsWith(OUT + path.sep)) return void res.writeHead(403).end();
    try {
      const body = await readFile(file.endsWith(path.sep) ? path.join(file, "index.html") : file);
      res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
}
