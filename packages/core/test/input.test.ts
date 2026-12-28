// Inputs that used to give wrong results without a word: styles outside the
// page's folder, files that are not UTF-8 or not HTML, and unverified fixes.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { auditFile, closeBrowser, limiter, processPage, readHtml, readPatchableHtml, templateWarning, withPage } from "verifa11y-core";
import { createCoreRegistry } from "verifa11y-rules-core";

const registry = createCoreRegistry();
const rules = registry.axeIds();
after(() => closeBrowser());

const LOW = "p { color: #999; background: #fff; }";
const page = (head: string, body = "<p>Low contrast text</p>") =>
  `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>T</title>${head}</head>\n<body><main><h1>Title</h1>${body}</main></body>\n</html>\n`;
const link = (href: string) => `<link rel="stylesheet" href="${href}">`;

async function project(files: Record<string, string | Buffer>, git = true): Promise<string> {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "verifa11y in-")));
  if (git) execFileSync("git", ["init", "-q"], { cwd: dir });
  for (const [name, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), body);
  }
  return dir;
}
const contrast = (r: Awaited<ReturnType<typeof auditFile>>) => r.findings.filter((f) => f.ruleId === "color-contrast").length;
const processOpts = { registry, mode: "codemod" as const, llm: null, strict: true, genLimit: limiter(1), auditLimit: limiter(1) };

describe("contrast in the development corpus", () => {
  it("measures the ticket headings and maps Concession to the element axe checked", async () => {
    const file = fileURLToPath(new URL("../../../corpus/external/w3c-bad/tickets.html", import.meta.url));
    const audit = await auditFile(file, { rules });
    const findings = audit.findings.filter((f) => f.ruleId === "color-contrast");
    const concession = findings.find((f) => f.outerHTML.includes(">Concession<"));
    assert.ok(concession, "the cell must contain the text box even when Verdana is installed");
    assert.equal(findings.length, 45);
    assert.equal(concession.sourceSnippet, '<font face="verdana">Concession</font>');
    assert.equal(concession.context.text, "Concession");
    assert.equal(concession.context.solidBackground, "rgb(169, 184, 191)");
    assert.ok(audit.all.some((v) => v.ruleId === concession.ruleId && v.sourceRange?.start === concession.sourceRange?.start));

    // HTML matches face="Verdana" case-insensitively. The first match is Traffic, a different cell.
    await withPage(file, await readFile(file, "utf8"), async (p) => {
      assert.deepEqual(await p.locator(concession.selector).allTextContents(), ["Concession"]);
    });
  });
});

describe("stylesheets outside the page's folder", () => {
  for (const git of [true, false]) {
    for (const href of ["../css/s.css", "/css/s.css", "../css/s.css?v=3", "../css/import.css"]) {
      it(`loads ${href} ${git ? "in" : "outside"} a git repository`, async () => {
        const dir = await project({ "site/pages/a b.html": page(link(href)), "site/css/s.css": LOW, "site/css/import.css": '@import "s.css";' }, git);
        const r = await auditFile(path.join(dir, "site/pages/a b.html"), { rules });
        assert.equal(contrast(r), 1);
        assert.deepEqual(r.warnings, []);
      });
    }
  }

  it("prefers the nearest folder for a root-absolute reference, and the exact file for a relative one", async () => {
    const dir = await project({ "p/x.html": page(link("/s.css")), "p/y.html": page(link("../s.css")), "p/s.css": LOW, "s.css": "p { color: #000; }" });
    assert.equal(contrast(await auditFile(path.join(dir, "p/x.html"), { rules })), 1);
    assert.equal(contrast(await auditFile(path.join(dir, "p/y.html"), { rules })), 0);
  });

  it("warns about missing and remote stylesheets", async () => {
    const dir = await project({ "p/x.html": page(link("../nope.css") + link("https://cdn.example.com/b.css?k=1")) });
    const { warnings } = await auditFile(path.join(dir, "p/x.html"), { rules });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /^2 stylesheet\(s\) not loaded/);
    assert.match(warnings[0]!, /\.\.\/nope\.css \(file not found\)/);
    assert.match(warnings[0]!, /https:\/\/cdn\.example\.com\/b\.css \(remote/);
  });

  it("does not leave the git repository or the resource root", async () => {
    const dir = await project({ "repo/p/x.html": page(link("../../s.css")), "s.css": LOW }, false);
    execFileSync("git", ["init", "-q"], { cwd: path.join(dir, "repo") });
    const file = path.join(dir, "repo/p/x.html");
    const r = await auditFile(file, { rules });
    assert.equal(contrast(r), 0);
    assert.equal(r.warnings.length, 1);

    await writeFile(path.join(dir, "repo/s.css"), LOW);
    await writeFile(file, page(link("../s.css")));
    assert.equal(contrast(await auditFile(file, { rules })), 1);
    const limited = await auditFile(file, { rules, resourceRoot: path.join(dir, "repo/p") });
    assert.equal(contrast(limited), 0);
    assert.match(limited.warnings[0]!, /inside the allowed folder/);
  });

  it("does not follow a link out of the resource root", async (t) => {
    const dir = await project({ "root/x.html": page(link("css/s.css")), "out/s.css": LOW }, false);
    try {
      await symlink(path.join(dir, "out"), path.join(dir, "root/css"), "junction");
    } catch {
      return t.skip("cannot create links here");
    }
    const r = await auditFile(path.join(dir, "root/x.html"), { rules, resourceRoot: path.join(dir, "root") });
    assert.equal(contrast(r), 0);
    assert.equal(r.warnings.length, 1);
  });

  it("serves only styles, images and fonts from outside the page's folder", async () => {
    const dir = await project({ "p/x.html": page("", '<iframe title="s" src="../secret.txt"></iframe>'), "secret.txt": "secret" });
    const file = path.join(dir, "p/x.html");
    const status = await withPage(file, await readFile(file, "utf8"), (p) => p.evaluate(async () => (await fetch("../secret.txt")).status));
    assert.equal(status, 404);
  });
});

describe("encodings", () => {
  const latin1 = (declared: string) => Buffer.from(page("").replace("utf-8", declared).replace("Low contrast text", "Año nuevo") + "<!-- -->", "latin1");

  it("decodes a non-UTF-8 file by its declared charset, and refuses to patch it", async () => {
    const dir = await project({ "a.html": latin1("iso-8859-1"), "b.html": latin1("utf-8"), "c.html": latin1("nonsense") });
    for (const f of ["a.html", "b.html", "c.html"]) {
      const file = path.join(dir, f);
      const { text, encoding } = await readHtml(file);
      assert.equal(encoding, "windows-1252");
      assert.match(text, /Año nuevo/);
      assert.match((await auditFile(file, { rules })).warnings[0]!, /not UTF-8/);
      await assert.rejects(readPatchableHtml(file), /is not UTF-8 \(read as windows-1252\)/);
      await assert.rejects(processPage(file, [], { ...processOpts, verify: false }), /is not UTF-8/);
    }
  });

  it("keeps a UTF-8 byte order mark in the text", async () => {
    const dir = await project({ "a.html": `\uFEFF${page("")}` });
    assert.equal(await readPatchableHtml(path.join(dir, "a.html")), `\uFEFF${page("")}`);
  });
});

describe("files that are not HTML pages", () => {
  it("refuses other extensions", async () => {
    const dir = await project({ "App.jsx": "export default () => <img src='a.png' />;" });
    await assert.rejects(auditFile(path.join(dir, "App.jsx"), { rules }), /is not an \.html file/);
  });

  it("warns about template syntax, but not in code samples, scripts or comments", () => {
    assert.match(templateWarning("<p>a</p>\n{% if x %}<p>b</p>{% endif %}")!, /"\{%" on line 2/);
    for (const s of ["<p>{{ name }}</p>", "<p><%= x %></p>", "<p><?php echo 1 ?></p>"]) assert.ok(templateWarning(s), s);
    for (const s of ["<pre>{{ x }}</pre>", "<script>const a = {b:{{}}}</script>", "<!-- {% x %} -->", "<style>a{b:c}}</style>", '<?xml version="1.0"?><p>{x}</p>']) {
      assert.equal(templateWarning(s), null, s);
    }
  });
});

describe("fix without --verify", () => {
  const cli = fileURLToPath(new URL("../../cli/bin/verifa11y.js", import.meta.url));

  it("reports unverified, never verified, and writes no patch", async () => {
    const dir = await project({ "a.html": page("", "<h4>Skipped level</h4>") });
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout;
    };
    run("audit", "a.html");
    const out = run("fix", "findings.json", "--mode", "codemod");
    assert.match(out, /Nothing was verified/);
    const summary = JSON.parse(await readFile(path.join(dir, "patches/summary.json"), "utf8"));
    assert.deepEqual(summary.statuses, { unverified: 1 });
    assert.deepEqual(summary.included, []);
    assert.equal(await readFile(path.join(dir, "patches/verifa11y.patch"), "utf8"), "");
  });
});
