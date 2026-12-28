<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
    <img alt="verifa11y: accessibility fixes that prove themselves" src="docs/assets/banner-light.png" width="100%">
  </picture>
</h1>

<p align="center">
  An open-source <b>HTML accessibility checker that also writes the fix</b>, then re-checks it in a real browser
  and keeps only the patches that hold.
</p>

<p align="center">
  <a href="https://github.com/mateogsilvaa/verifa11y/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/mateogsilvaa/verifa11y/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://www.npmjs.com/package/verifa11y"><img alt="npm" src="https://img.shields.io/npm/v/verifa11y?style=flat-square&color=4ade80"></a>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/github/license/mateogsilvaa/verifa11y?style=flat-square"></a>
  <img alt="Node 20 or later" src="https://img.shields.io/badge/node-%E2%89%A520-339933?style=flat-square">
  <img alt="WCAG 2.x A and AA" src="https://img.shields.io/badge/WCAG-2.x%20A%2FAA-0b7285?style=flat-square">
  <img alt="Includes an MCP server" src="https://img.shields.io/badge/MCP-server-6741d9?style=flat-square">
  <img alt="No telemetry" src="https://img.shields.io/badge/telemetry-none-555?style=flat-square">
</p>

<p align="center">
  <a href="https://mateogsilvaa.github.io/verifa11y/">Website</a> ·
  <a href="#new-in-050">New in 0.5.0</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#use-it-where-you-work">MCP and GitHub Action</a> ·
  <a href="#results">Results</a> ·
  <a href="docs/README.md">Docs</a>
</p>

<p align="center">
  <img alt="Terminal recording: verifa11y audits a page and finds 9 violations, fixes 4 with codemods the verifier accepts, shows the patch, then rejects a hand-written patch whose alt text only restates the image file name." src="docs/demo.svg" width="860">
</p>

## New in 0.5.0

- **Fix text contrast without a model.** When Chromium and axe agree on a solid background, the codemod adjusts
  an inline text color or a CSS variable used only once in the HTML. Shared colors and complex backgrounds still
  need review.
- **Catch CSS-only changes in [incremental audits](docs/site-mode.md).** Run
  `npx verifa11y site https://staging.example.com/ --db audit.sqlite --incremental` to compare rendered HTML
  and loaded resources in each viewport before reusing findings. Scripted pages and incomplete loads get a fresh
  audit. SQLite requires Node.js 22.13 or later.
- **[Patch a React form label](docs/cli.md#patch-a-react-component).** Run
  `npx verifa11y fix-react Shipping.tsx --id shipping-note` on a trusted component that renders on the server
  without props. The CLI finds one native control by its literal JSX ID, renders both versions and exports
  a source patch only if the change passes verification.

[Release notes](https://github.com/mateogsilvaa/verifa11y/releases/tag/v0.5.0) · [Benchmark results](#results)

## The problem

Accessibility tools hand you a report with hundreds of violations. Coding agents go further and write the fixes, then
confirm them by running the checker again. That check passes for the wrong reason more often than you would expect:
hide the element, paste the file name into the alt text, or add `aria-label="first"`, and axe reports nothing while the
page stays just as broken.

verifa11y checks the fix itself. It applies each patch to a copy of your page, loads the copy in Chromium and keeps
the patch only if the violation is gone, nothing new broke, and nothing was hidden or faked. You get a `.patch` file
you can `git apply`, and a report that says what it fixed, what it rejected and why.

```json
{
  "findingId": "f_0005",
  "ruleGone": true,
  "newViolations": [],
  "suspicious": true,
  "reason": "text alternative \"plot map\" only restates the file name \"plot-map.png\"",
  "status": "rejected_suspicious"
}
```

axe is satisfied by that patch (`ruleGone: true`, nothing new). verifa11y rejects it anyway and says why.

> **Scope.** verifa11y patches static HTML and can repair a label in an isolated React component. Live site audits
> produce reports only. A verified patch cleared the violation and passed the regression checks. A person still
> needs to review it. Automated checks cannot guarantee WCAG conformance.
>
> **No telemetry or account required.** HTML file audits run offline. Site audits load the requested pages and
> their resources. A model or agent receives input only if you configure one. React components execute locally,
> so run `fix-react` only on code you trust.

## Quick start

Requires Node.js 20 or later.

```sh
npx verifa11y install-browser                           # once: the headless Chromium it renders with
npx verifa11y audit page.html --out findings.json       # every violation, with rule, WCAG criterion and source lines
npx verifa11y fix findings.json --verify --strict --out patches
git apply patches/verifa11y.patch                       # after you have read the diff
```

No model is needed. Codemods use the markup and browser measurements to propose fixes. Each skipped finding
comes with a reason. To let a model or an AI agent attempt alt text, complex contrast cases and widget state,
add `--generator-cmd` (see [Use it where you work](#use-it-where-you-work)).

## What you get

| Step | What it does |
|---|---|
| **Find** | Audits with Playwright and axe-core, and maps every violation to exact source lines. |
| **Fix** | Deterministic codemods for what can be proven. Optionally any model or agent CLI for what needs judgment. |
| **Verify** | Six checks on every patch, whoever wrote it (below). A fix that fails any of them is thrown out. |
| **Review** | A standard `.patch`, a per-finding JSON verdict and a report. Suspicious patches are listed for a person. |

## How it works

```mermaid
flowchart LR
  A["HTML file"] --> B["Audit<br/>Playwright + axe-core"]
  B --> C["Findings<br/>with source lines"]
  C --> D{"Can a codemod<br/>prove the fix?"}
  D -- yes --> E["Tier 0<br/>codemod"]
  D -- "needs judgment" --> F["Tier 1<br/>model or agent (optional)"]
  E --> G["Verifier"]
  F --> G
  G -- "passes all six checks" --> H["verifa11y.patch"]
  G -- "fails any check" --> I["Rejected, with the reason"]
```

Every patch goes through the same six checks, including verifa11y's own codemods:

| # | Check | What it catches |
|---|---|---|
| 1 | **Gone** | axe-core still reports the violation on that element. |
| 2 | **Nothing new** | The patch broke a different WCAG 2.x A/AA rule anywhere on the page. |
| 3 | **Nothing faked** | Hidden elements, `aria-hidden`, `role="presentation"`, generic or file-name alt text, one-character labels. |
| 4 | **Accessibility tree** | An element lost its name, role, state or focusability, in Chromium's computed tree. |
| 5 | **Focus order** | Real Tab presses: an element left the tab order or the sequence changed. |
| 6 | **Pixels** | The page changed outside the patched elements, which a contrast "fix" that repaints everything does. |

Details: [how it works](docs/how-it-works.md) and [the verifier](docs/verifier.md). The test suite also generates
hundreds of deliberately fake fixes and fails if the verifier accepts a single one.

## Use it where you work

**Terminal and CI.** The commands above, or the [GitHub Action](docs/github-action.md), which reviews pull requests
and posts verified fixes as suggestions on the exact lines:

```yaml
- uses: actions/checkout@v4
  with:
    ref: ${{ github.event.pull_request.head.sha }}
    persist-credentials: false
- uses: actions/setup-node@v4
  with:
    node-version: 22
- uses: mateogsilvaa/verifa11y@v0.5.0
```

**Any AI agent, through MCP.** `verifa11y-mcp` gives Claude Code, Claude Desktop, Cursor, Windsurf, VS Code, Zed, Cline,
Gemini CLI, Codex, opencode, OpenClaw and any other MCP client four tools: `rules`, `audit`, `fix` and `verify`. The
agent writes the judgment fixes and verifa11y decides whether they hold. See [MCP server](docs/mcp.md) and the
[agent contract](docs/agents.md).

```sh
claude mcp add verifa11y -- npx -y verifa11y-mcp --root .
```

**Your own model, even offline.** Any command that reads a request on stdin and prints a patch works as tier 1:

```sh
npx verifa11y fix findings.json --verify --strict --generator-cmd "ollama run qwen3:8b --think=false"
npx verifa11y fix findings.json --verify --strict --generator-cmd "claude -p"
```

The verifier checks model output too. Review the surviving patches for meaning and intent.

## Results

On 73 held-out pages, the 0.5.0 codemods proposed **18 fixes for 738 findings**. All 18 passed verification.
Across all 95 HTML pages, the [offline benchmark](bench/codemod/report.md) recorded **157 of 157** proposals
verified individually, 1,244 skipped findings and zero detected regressions. The final check kept 156 fixes
in the combined patches. It [left out one heading change](bench/codemod/handwritten/09-event-signup/summary.json)
that failed alongside other edits.

| Set | Findings | Verified / proposed | Precision (95% Wilson interval) | Fix rate |
|---|---:|---:|---:|---:|
| Held out (73 pages) | 738 | 18 / 18 | 100% [82.4–100] | 2.4% |
| Development (22 pages) | 663 | 139 / 139 | 100% [97.3–100] | 21.0% |
| All pages | 1,401 | 157 / 157 | 100% [97.6–100] | 11.2% |

**Precision** measures how many proposals passed the verifier. **Fix rate** divides verified proposals by all
findings, including skips. The three extra fixes since the [previous run](https://github.com/mateogsilvaa/verifa11y/blob/v0.4.5/bench/codemod/report.md)
all improved contrast on development pages. The codemod skipped all 677 held-out contrast findings.
Missing stylesheets on 57 pages limit what this offline run can tell us about contrast.

The [earlier naive baseline](bench/baselines/naive/report.md) found 238 patches that passed axe alone but failed
the full verifier. Human review still matters. The corpus tests HTML fixes only. It does not measure React
repairs, site cache performance or a real model.

[Explore results by rule](https://mateogsilvaa.github.io/verifa11y/#results) · [Methodology and reproduction steps](docs/benchmark.md)

## How it compares

| | Auditors (axe, Lighthouse) | A coding agent alone | verifa11y |
|---|---|---|---|
| Finds violations | Yes | If it runs an auditor | Yes, to the source line |
| Writes the fix | No | Yes | Yes |
| Re-checks the fix in a real browser | No | Re-runs the auditor, at best | Six checks |
| Rejects fixes that only silence the checker | No | No | Yes |
| Says why a fix was rejected | No | No | Yes |
| Hands you a patch to review | No | Edits your files directly | A `.patch` file |
| Works offline, no account | Yes | Depends on the agent | Yes |

## Limitations

- **Source patching.** The main workflow targets static HTML. The CLI also supports
  [a form-label repair in server-rendered React](docs/cli.md#patch-a-react-component). Site mode reports
  findings on live pages.
- **Eight rules are patched:** `image-alt`, `label`, `heading-order`, `aria-roles`, `aria-required-attr`,
  `aria-allowed-attr`, `aria-valid-attr-value` and `color-contrast`. Everything else axe finds is used to detect
  regressions.
- **No automated check is a person.** An alt text can be specific and still wrong about what the image means. Review
  every patch before you merge it.

The full list is in [limitations](docs/limitations.md).

## Documentation

| Page | What it covers |
|---|---|
| [How it works](docs/how-it-works.md) | The pipeline, the two tiers, and plugging in any model or agent |
| [The verifier](docs/verifier.md) | The six checks in detail and the design decisions behind them |
| [Install and command line](docs/cli.md) | Every command and option, and installing from source |
| [MCP server](docs/mcp.md) · [Agent contract](docs/agents.md) | Using verifa11y as a tool, and what its results mean |
| [GitHub Action](docs/github-action.md) | Verified suggestions on pull requests |
| [Site mode](docs/site-mode.md) · [Sandbox](docs/sandbox.md) | Auditing a live site, and running it in a container |
| [Benchmark](docs/benchmark.md) | The corpus, every result and how to reproduce it |
| [Packages and the Rule API](docs/packages.md) · [Rule author guide](docs/rule-author-guide.md) | Embedding the engine and writing rules |
| [Architecture decisions](docs/adr) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) | Why it is built this way, and what comes next |

## Contributing

Contributions are welcome: a new codemod case, a rule proposal, a corpus page, a bug report. Start with
[CONTRIBUTING.md](CONTRIBUTING.md), and see [GOVERNANCE.md](GOVERNANCE.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). Two rules come before everything else: the verifier is never weakened to
improve a number, and tier 0 stays at 100% precision. Report security issues as described in
[SECURITY.md](SECURITY.md).

```sh
npm test               # builds, then runs every test with a real browser (includes both sabotage suites)
npm run bench:codemod  # required when you touch rules, the verifier or the pipeline
```

If verifa11y saves you review time, a star on this repository helps other people find it.

## License

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party corpus pages keep their own licenses (axe-core
fixtures: MPL-2.0; W3C BAD pages: W3C Software and Document License); see [corpus/README.md](corpus/README.md).
