import assert from "node:assert/strict";
import { after, test } from "node:test";
import { auditSource, closeBrowser, DEFAULT_DEEP_CHECKS, runCodemod, verifyPatch } from "verifa11y-core";
import { colorContrast } from "../src/index.js";

after(closeBrowser);

const file = "contrast-rule.html";
const page = (style: string, foreground: string) =>
  `<!doctype html><html lang="en"><title>Contrast test</title><style>${style}</style><main style="background:#fff"><p style="${foreground}">Delivery times</p></main></html>`;

test("adjusts an isolated custom property against an inherited solid background", async () => {
  const src = page(":root { --secondary-ink: #aaa; }", "color:var(--secondary-ink)");
  const baseline = await auditSource(file, src, { rules: ["color-contrast"] });
  const finding = baseline.findings[0]!;
  assert.equal(finding.context.solidBackground, "rgb(255, 255, 255)");
  const { patch } = runCodemod(colorContrast, finding, src);
  assert.ok(patch);
  assert.match(patch.before, /--secondary-ink: #aaa/);
  const result = await verifyPatch({ file, src, finding, patch, baseline, checks: DEFAULT_DEEP_CHECKS });
  assert.equal(result.verification.status, "verified", result.verification.reason ?? undefined);
  assert.match(result.patched!, /color:var\(--secondary-ink\)/);
});

test("declines a token already used elsewhere", async () => {
  const src = page(":root { --secondary-ink: #aaa; }", "color:var(--secondary-ink)")
    .replace("</main>", '<aside style="color:var(--secondary-ink)">Other use</aside></main>');
  const { findings } = await auditSource(file, src, { rules: ["color-contrast"] });
  assert.ok(findings.length > 0);
  assert.equal(runCodemod(colorContrast, findings[0]!, src).patch, null);
});
