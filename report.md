# verifa11y benchmark report

**Status: the tier-1 (model) benchmark has not been run yet.** The environment this repository was built in had no
Anthropic API key, and this file only ever holds measured numbers. Generate it with:

```sh
export ANTHROPIC_API_KEY=...
npm run bench
```

That runs tier 0 (codemods) and tier 1 (`claude-opus-5-5`) over the 95 pages in [`corpus/`](corpus), overwrites this
file with the results broken down by tier, writes every patch, diff and verdict to `bench/auto/`, and compares the run
with the offline benchmark.

The [0.5.0 offline run](bench/codemod/report.md) verified 18 of 18 proposals on 73 held-out pages (2.4% fix rate)
and 139 of 139 on 22 development pages (21.0% fix rate). Across all 1,400 findings, the codemods proposed 157
fixes and skipped 1,243. See the [methodology](docs/benchmark.md) for the limits of these figures.

verifa11y does not guarantee WCAG conformance.
