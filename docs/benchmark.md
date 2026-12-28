# Benchmark and results

Use the **eval** rows when quoting results. Those 73 pages were held out. The 22 **dev** pages were used to
tune the codemods ([held-out rule](../corpus/README.md#held-out-rule)). The latest offline run used verifa11y
0.5.0 on 2026-12-28. The naive baseline is a separate 0.3.0 run from 2026-11-20 with the same browser and axe
versions. It measures the verifier available at that time.

| Who writes the patches | Set | Proposed | Verified | Precision vs the verifier | Fix rate | Report |
|---|---|---:|---:|---|---:|---|
| Tier 0: codemods (offline, no model) | eval | 18 | 18 | 100% [82.4–100] | 2.4% | [bench/codemod](../bench/codemod/report.md) |
| | dev | 139 | 139 | 100% [97.3–100] | 21.0% | |
| Naive baseline: unchecked quick fixes (a strawman, on purpose) | eval | 736 | 619 | 84.1% [81.3–86.6] | 83.9% | [bench/baselines/naive](../bench/baselines/naive/report.md) |
| | dev | 653 | 403 | 61.7% [57.9–65.4] | 60.9% | |
| Tier 1: a real model | | not measured yet | | | | [report.md](../report.md) |

## What changed in 0.5.0

- **Held out.** The verifier accepted all 18 proposals for 738 findings (2.4% fix rate). The codemod declined
  all 677 contrast findings. With only 18 proposals, the 95% Wilson interval for precision spans 82.4–100%.
  Repeated violations from one stylesheet can also make the intervals look narrower than they should.
- **Development.** Three new contrast fixes raised the count from 136 to 139 of 663 findings (21.0%).
  Two came from the [axe-core fixture](../bench/codemod/external/axe-core/color-contrast/verifa11y.patch)
  and one from the [pricing page](../bench/codemod/handwritten/06-pricing-contrast/f_0005.diff).
- **Combined.** The verifier accepted 157 of 157 individual proposals across 1,401 findings, with zero
  detected regressions. The final output kept 156 fixes because a [heading edit](../bench/codemod/handwritten/09-event-signup/summary.json)
  passed alone but failed alongside other changes. **Precision** divides verified proposals by proposals.
  **Fix rate** divides verified proposals by findings, including the 1,244 skipped here.
- **Limits.** Offline audits warned about unloaded stylesheets on 57 pages, which may affect contrast
  and visual checks. The benchmark measures HTML patches. React rendering and incremental site audits are
  covered separately by tests.

## What the earlier baseline measures

The [naive fixer](../bench/baselines/naive-fixer.mjs) produced patches a reviewer might reject even after
they passed verification. Examples include guessing a checkbox state, deleting an invalid live region
attribute and overriding text colors inline.

- **Human review matters.** A verified patch cleared the original violation and passed the regression checks.
  A person still has to judge whether the change matches the author's intent.
- **The verifier still earns its place.** Of the naive fixer's 653 patches it rejected 250 (38.3%) that a pipeline
  without it would have shipped as fixed; re-running axe alone would have let 223 of them through:

  | Verifier | Naive patches it would ship | Of those, rejected by the full verifier |
  |---|---:|---|
  | none (shape validation only) | 653 | 250 (38.3% [34.6–42.1]) |
  | axe only | 626 | 223 (35.6% [32–39.5]) |
  | axe + source checks | 407 | 4 (1.0% [0.4–2.5]) |
  | full (+ accessibility tree, focus order, pixels) | 403 | 0 |

- **Small samples are small.** Tier 0's 100% rests on n=122 for `aria-allowed-attr`; for `label` it is 5 of 5,
  an interval of 57–100%. Every report prints n and the interval per rule.

The [analysis](../bench/baselines/naive/report.md#analysis) goes rule by rule. Two gaps it found were closable without
judgment and are now suspicion checks ([ADR 0015](adr/0015-identifier-labels-and-dangling-id-references.md)):
an `aria-label` that only restates the field's `name` or `id` (`aria-label="first"`), and an id reference to no
element (`aria-controls="false"`). They moved 56 naive patches from verified to suspicious and flagged no tier-0
patch.

### A rejected patch

Here is the verdict from `verifa11y verify` for the [demo page](../demo/before/index.html).

```json
{
  "findingId": "f_0005",
  "ruleGone": true,
  "newViolations": [],
  "suspicious": true,
  "reason": "text alternative \"plot map\" only restates the file name \"plot-map.png\"; accessibility tree: <img> (line 30) has a name that only restates its file name: \"plot map\"",
  "status": "rejected_suspicious",
  "flaggedBy": ["static", "accessibility-tree"]
}
```

axe is satisfied (`ruleGone: true`, nothing new); the patch is rejected anyway, and the reason says why.

## Benchmark

The [corpus](../corpus) contains 95 HTML pages in two sets.

- **eval** (73 pages, held out): built pages of 14 Start Bootstrap templates, 20 Bootstrap 5.3.9 examples, 13 MDN
  learning-area accessibility pages and 7 axe-core fixtures not used in dev, each with its source and license. 29 of
  them have no violation of the patched rules; they stay, because choosing pages by how they score would bias the set.
- **dev** (22 pages, used for tuning): 10 hand-written pages with easy and deliberately ambiguous cases for every
  rule, the 4 inaccessible "before" pages of the W3C WAI
  [Before and After Demonstration](https://www.w3.org/WAI/demos/bad/), and 8 axe-core rule fixtures.

Every run below uses the full verifier (axe, static checks, accessibility tree, focus order, desktop pixels).

| Run | Set | Fix rate | Precision vs the verifier [95% CI] | False-fix | Regression | Report |
|---|---|---|---|---|---|---|
| Tier 0 only (no model, offline) | eval | 2.4% | **100% [82.4–100]**, 18/18 | 0.0% | 0.0% | [bench/codemod/report.md](../bench/codemod/report.md) |
| | dev | 21.0% | **100% [97.3–100]**, 139/139 | 0.0% | 0.0% | |
| Naive baseline (unchecked quick fixes) | eval | 83.9% | 84.1% [81.3–86.6], 619/736 | 2.4% | 1.8% | [bench/baselines/naive/report.md](../bench/baselines/naive/report.md) |
| | dev | 60.9% | 61.7% [57.9–65.4], 403/653 | 35.6% | 2.1% | |
| Tier 0 + tier 1 (a real model) | | not run yet | | | | [report.md](../report.md) |

The [analysis](../bench/codemod/report.md#analysis) explains which contrast cases qualify, why the codemods
skip ambiguous findings and how the benchmark exposed two heading-order bugs.

The naive baseline is there to measure the verifier: each report has a "What the verifier adds" table that judges the
same patches with no verifier, axe alone, axe plus source checks, and the full verifier. It runs offline too.

The tier-1 run needs a model, which the environment this was built in did not have, and this repository only
publishes measured numbers. `npm run bench` runs it with the built-in client, or pass `--generator-cmd` for any
other model. Bad numbers get published too. A tier-1 precision number also needs a human-reviewed sample next to it
(see the naive baseline for why), which is not done yet.

Every report gives eval and dev separately, each with its own summary, verifier ablation and per-rule table. Quote
eval. Pages in `corpus/eval/` are never used to write or tune codemods, rules, prompts or the verifier; a page that
is used moves to dev ([ADR 0017](adr/0017-held-out-eval-corpus.md)).

Engines are pinned (axe-core 4.14.1, Playwright 1.65.1) and recorded in every report: a benchmark is only comparable
with a run on the same engines.

On the W3C [tickets page](../corpus/external/w3c-bad/tickets.html#L233), Verdana extended outside a table
cell on Windows. That left the contrast of “Concession” undetermined. Normal line height lets axe measure
the same 3.88:1 on Windows and Ubuntu. The two runs now agree by set, rule and tier. The additional finding
is a skipped development case. The held-out results are unchanged. [ADR 0022](adr/0022-contrast-fixture-and-axe-targets.md)
explains how the auditor maps the finding to the correct cell.

The report also lists the full WCAG counts before and after each patch. Native control sizes and spacing can
vary by platform. In this run Ubuntu reported seven more `target-size` violations across three development
pages, both before and after patching. These checks still guard against regressions. They are outside the
eight rules counted in the benchmark and did not change any verdict.

The [report](../bench/codemod/report.md) and [metrics](../bench/codemod/metrics.json) cover the full 0.5.0
run. The three pages whose combined patches changed and the [tickets page](../bench/codemod/external/w3c-bad/tickets/summary.json)
also have updated records and a `verifa11y.patch` file.
The older `a11yfix.patch` files and the remaining per-page records come from the 0.3.0 run. To regenerate all
per-finding records with the current verifier, run `npm run bench:codemod`.

```sh
npm run bench:codemod   # offline, ~2 min
npm run bench:naive     # offline naive baseline, ~1 h, most of it on one eval page with 362 findings
npm run bench           # tier 0 + tier 1 with the built-in client; needs ANTHROPIC_API_KEY
npm run demo            # regenerate demo/after from demo/before
npm run demo:record     # re-record docs/demo.svg from real runs
```
