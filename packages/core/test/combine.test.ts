// Patches that are right alone and wrong together: the output patch must not contain both.
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { DEFAULT_DEEP_CHECKS, auditSource, closeBrowser, limiter, processPage, type Finding, type Generator, type PageOutcome } from "verifa11y-core";
import { createCoreRegistry } from "verifa11y-rules-core";

const registry = createCoreRegistry();
after(() => closeBrowser());

const html = (body: string) => `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>T</title></head>\n<body><main>\n${body}\n</main></body>\n</html>\n`;
const dir = mkdtemp(path.join(os.tmpdir(), "verifa11y-combine-"));
let n = 0;

async function fix(src: string, opts: { edit?: (f: Finding) => [string, string]; strict?: boolean } = {}): Promise<PageOutcome> {
  const file = path.join(await dir, `p${n++}.html`);
  await writeFile(file, src);
  const { edit } = opts;
  const llm: Generator | null = edit
    ? {
        name: "fake",
        async generate(f) {
          const [before, after] = edit(f);
          return {
            patch: { findingId: f.id, rationale: "x", before, after, confidence: "high" },
            error: null,
            attempts: 1,
            usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
            ms: 0,
            tier: 1,
          };
        },
      }
    : null;
  const { findings } = await auditSource(file, src, { rules: registry.axeIds(2) });
  return processPage(file, findings, {
    registry,
    mode: edit ? "llm" : "codemod",
    llm,
    verify: true,
    strict: opts.strict ?? true,
    checks: { ...DEFAULT_DEEP_CHECKS, visual: [] },
    genLimit: limiter(2),
    auditLimit: limiter(3),
  });
}

const names = async (page: PageOutcome, role: string) => {
  const { probe } = await auditSource(page.file, page.combined!, { probe: { ax: true } });
  return Object.values(probe!.ax!).filter((x) => x.role === role).map((x) => x.name);
};
const status = (p: PageOutcome) => p.outcomes.map((o) => `${o.verification.status}:${o.included}`);

const RADIOS = html(`<h1>Plan</h1>
<div><span>Basic</span> <input type="radio" name="plan" value="b"></div>
<div><span>Pro</span> <input type="radio" name="plan" value="p"></div>`);

describe("the combined page is verified too", () => {
  it("codemods never hand out the same new id twice on a page", async () => {
    const page = await fix(RADIOS);
    assert.deepEqual(status(page), ["verified:true", "verified:true"]);
    assert.deepEqual(await names(page, "radio"), ["Basic", "Pro"]);
  });

  it("leaves out a generated fix that takes another field's label, which axe does not report", async () => {
    const page = await fix(RADIOS, {
      edit: (f) => {
        const line = RADIOS.split("\n")[f.sourceLines!.start - 1]!;
        return [line, line.replace("<span>", '<span id="plan-label">').replace("<input", '<input aria-labelledby="plan-label"')];
      },
    });
    assert.deepEqual(status(page), ["verified:true", "verified:false"], "its own verdict stands; it is not in the patch");
    assert.match(page.outcomes[1]!.leftOut!, /named "Basic" instead of "Pro"/);
    assert.deepEqual(page.combinedSkipped, [page.outcomes[1]!.finding.id]);
    assert.equal(page.remaining!.length, 1, "the field left out still counts as a violation");
  });

  it("leaves out a heading fix that counted on a level another fix changes; the next run fixes it", async () => {
    const src = html("<h1>Report</h1>\n<h3>Sales</h3>\n<p>Text</p>\n<h5>Detail</h5>\n<p>Text</p>");
    const first = await fix(src);
    assert.deepEqual(status(first), ["verified:true", "verified:false"]);
    assert.match(first.outcomes[1]!.leftOut!, /the violation is still there: heading-order at line 8/);
    const second = await fix(first.combined!);
    assert.deepEqual(status(second), ["verified:true"]);
    assert.equal(second.remaining!.length, 0);
    assert.match(second.combined!, /<h2>Sales<\/h2>[^]*<h3>Detail<\/h3>/);
  });

  it("drops only the patch that clashes, wherever it is among the others", async () => {
    const imgs = ["one", "two", "three", "four"].map((x) => `<p>${x} <img src="${x}.png"></p>`);
    const src = html([RADIOS.split("\n").slice(4, 5), imgs[0], RADIOS.split("\n")[5], imgs[1], RADIOS.split("\n")[6], imgs[2], imgs[3]].join("\n"));
    const lines = src.split("\n");
    const page = await fix(src, {
      edit: (f) => {
        const line = lines[f.sourceLines!.start - 1]!;
        return f.ruleId === "image-alt"
          ? [line, line.replace("<img", `<img alt="Chart number ${/>(\w+) </.exec(line)![1]}"`)]
          : [line, line.replace("<span>", '<span id="plan-label">').replace("<input", '<input aria-labelledby="plan-label"')];
      },
    });
    assert.equal(page.outcomes.length, 6);
    const left = page.outcomes.filter((o) => !o.included);
    assert.equal(left.length, 1);
    assert.equal(left[0]!.finding.ruleId, "label");
    assert.match(left[0]!.finding.sourceSnippet!, /value="p"/);
  });

  it("keeps compatible fixes that change the same element's name together", async () => {
    const src = html('<h1>Shop</h1>\n<a href="/tea">\n<img src="a.png">\n<img src="b.png">\n</a>');
    const page = await fix(src, {
      edit: (f) => [f.sourceSnippet!, f.ruleId === "link-name" ? f.sourceSnippet! : f.sourceSnippet!.replace("<img", `<img alt="${f.sourceSnippet!.includes("a.png") ? "Green tea" : "Black tea"}"`)],
    });
    assert.ok(page.outcomes.every((o) => o.included && !o.leftOut), JSON.stringify(page.outcomes.map((o) => o.leftOut ?? o.verification.reason)));
    assert.deepEqual(await names(page, "link"), ["Green tea Black tea"]);
  });

  it("two fixes of the same code: both count when one edit solves both, only one when it does not", async () => {
    const src = html('<h1>Shop</h1>\n<p><img src="a.png"> <img src="b.png"></p>');
    const line = '<p><img src="a.png"> <img src="b.png"></p>';
    const both = '<p><img src="a.png" alt="Green tea"> <img src="b.png" alt="Black tea"></p>';
    const solved = await fix(src, { edit: () => [line, both] });
    assert.deepEqual(status(solved), ["verified:true", "verified:true"]);
    assert.equal(solved.remaining!.length, 0);
    // Each edit is wide but only fixes its own image; axe still sees the other one inside it.
    const half = await fix(src, {
      edit: (f) => (f.sourceSnippet!.includes("a.png") ? ['<img src="a.png"> <img', '<img src="a.png" alt="Green tea"> <img'] : ['"a.png"> <img src="b.png">', '"a.png"> <img src="b.png" alt="Black tea">']),
    });
    assert.equal(half.remaining!.length, 1);
    assert.deepEqual(half.outcomes.map((o) => o.included).sort(), [false, true]);
  });

  it("without --strict, does not reject the rest for what a suspicious patch already did alone", async () => {
    const src = html('<h1>Shop</h1>\n<p>One <img src="a.png"></p>\n<p>Two <img src="b.png"></p>');
    const page = await fix(src, {
      strict: false,
      edit: (f) => [f.sourceSnippet!, f.sourceSnippet!.replace("<img", f.sourceSnippet!.includes("a.png") ? '<img alt="image"' : '<img alt="Black tea"')],
    });
    assert.deepEqual(status(page), ["rejected_suspicious:true", "verified:true"]);
  });
});
