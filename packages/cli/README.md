<p align="center"><img alt="verifa11y: accessibility fixes that prove themselves" src="https://raw.githubusercontent.com/mateogsilvaa/verifa11y/main/docs/assets/banner-light.png" width="100%"></p>

# verifa11y

**An HTML accessibility checker that also fixes what it finds, and keeps only the patches a verifier proves.** verifa11y audits a
page with axe-core, writes a minimal patch for each violation (deterministic codemods; a model or any agent CLI only
where judgment is needed), applies it to a copy, and re-checks the page: axe with every WCAG 2.x A/AA rule, the
browser's accessibility tree, the keyboard focus order and the rendered pixels. What survives is a standard
`.patch` you can `git apply`.

> **Not a conformance audit.** "Verified" means the automatic checks found the violation gone and nothing else
> worse. It is not a human review, and verifa11y does not make a page "accessible". No telemetry, no account.

```sh
npx verifa11y install-browser          # once: the headless Chromium it renders with
npx verifa11y audit page.html --out findings.json
npx verifa11y fix findings.json --verify --strict --out patches
git apply patches/verifa11y.patch
```

Offline codemods use the markup and measurements from Chromium. Each skipped finding comes with a reason.
Use `--generator-cmd` to connect a model or agent CLI for harder cases. Its patches go through the same verifier.

## New in 0.5.0

- Fix local text colors on solid backgrounds, including a CSS variable used only once.
- With `site --db audit.sqlite --incremental`, loaded resources count toward the cache check in each viewport.
  A CSS change can trigger a fresh audit even when the HTML stays the same. SQLite requires Node.js 22.13+.
- Run `npx verifa11y fix-react Shipping.tsx --id shipping-note` to export a verified JSX label patch for one
  native control. Use only trusted components that render on the server without props.

The [offline HTML benchmark](https://mateogsilvaa.github.io/verifa11y/#results) verified 18 of 18 proposals for
738 held-out findings (2.4% fix rate). Across all 95 pages, 157 of 157 passed individually and 156 remained
in the combined patches. All three new contrast fixes came from the development set.

## Resources

- Documentation: [README](https://github.com/mateogsilvaa/verifa11y#readme), [how it works](https://github.com/mateogsilvaa/verifa11y/blob/main/docs/how-it-works.md), [the verifier](https://github.com/mateogsilvaa/verifa11y/blob/main/docs/verifier.md)
- [Command reference](https://github.com/mateogsilvaa/verifa11y/blob/main/docs/cli.md) for `verify`, `site`, `bench` and the other CLI commands
- [Benchmark methodology](https://github.com/mateogsilvaa/verifa11y/blob/main/docs/benchmark.md) and [limitations](https://github.com/mateogsilvaa/verifa11y/blob/main/docs/limitations.md)
- For AI agents: [AGENTS.md](https://github.com/mateogsilvaa/verifa11y/blob/main/AGENTS.md), and the MCP server [`verifa11y-mcp`](https://www.npmjs.com/package/verifa11y-mcp)
- GitHub Action: [docs/github-action.md](https://github.com/mateogsilvaa/verifa11y/blob/main/docs/github-action.md)

Node.js 20 or later. Version 0.x: the Rule API is experimental. Apache-2.0.
