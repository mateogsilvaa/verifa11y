# Install and command line

Everything the `verifa11y` command can do, and how to install it from npm or from source.

## Install

Requires Node.js 20+ (Node 22.13+ for `--db`).

```sh
npx verifa11y install-browser       # once: the headless Chromium verifa11y renders with
npx verifa11y audit page.html --out findings.json
```

Or install it: `npm install -g verifa11y` (the CLI), `verifa11y-mcp` (the MCP server), `verifa11y-core` (the
engine, to embed it). On Linux CI, `verifa11y install-browser --with-deps` also installs the system libraries.

From source, to work on verifa11y itself:

```sh
git clone https://github.com/mateogsilvaa/verifa11y.git
cd verifa11y
npm ci
npx playwright install chromium-headless-shell
npm run build
```

Tier 1 is optional, with either:

```sh
export ANTHROPIC_API_KEY=...                       # the built-in client
export VERIFA11Y_GENERATOR_CMD="ollama run qwen3:8b"  # or any model or agent CLI (same as --generator-cmd)
```

From source, run the CLI with `node packages/cli/dist/cli.js <command>` (or `npm run verifa11y -- <command>`), or in Docker:
`docker build -t verifa11y .` (see [docs/sandbox.md](sandbox.md)).

## Usage

```sh
verifa11y audit <file.html> --out findings.json [--level 1|2]
verifa11y fix findings.json --verify --out patches/ [--strict] [--mode auto|codemod|llm] [--generator-cmd CMD] [--db FILE]
verifa11y verify <file.html> <patch.json> [--findings findings.json]
verifa11y fix-react <component.tsx> --id <control-id> [--out DIR]
verifa11y site <url> [--depth N] [--max-pages N] [--viewports LIST] [--db FILE --incremental]
verifa11y bench --corpus ./corpus --report report.md [--mode ...] [--strict] [--compare metrics.json]
git apply patches/verifa11y.patch
```

- `--verify` is off by default for `fix` only to iterate quickly while developing; without it every
  well-formed patch is `unverified` and `verifa11y.patch` is empty.
- Verifier options (`fix`, `bench`): `--no-ax`, `--no-focus`, `--visual desktop,mobile|none`,
  `--max-visual-change <percent>`, `--max-layout-shift <n>`, `--regression-impact minor|moderate|serious|critical`.
- Tier 1: `--generator-cmd`, `--generator-input text|json`, `--model` (built-in client, default `claude-opus-5-5`),
  `--effort`, `--concurrency`. `--limit N` caps findings per file.

Input files must be `.html` or `.htm`, and UTF-8 to be patched (other encodings can be audited). Local stylesheets,
images and fonts load from anywhere in the git repository; for `/css/site.css`, the nearest folder that has the file
is used. A `warning:` on stderr means the results may be wrong: a stylesheet was not found or is remote, or the page
still has template syntax.

`fix` writes `verifa11y.patch` (paths relative to the repository root, for `git apply`) and,
per finding, `<id>.patch.json`, `<id>.verification.json` (with the accessibility-tree, focus and visual results) and
`<id>.diff`.

## Patch a React component

Start with an unlabeled native form control from an audit and find its literal JSX `id` in the component. The
component must default-export a function that renders synchronously with no required props. The project must
provide React, React DOM and a TypeScript compiler with the JavaScript API, such as TypeScript 5. Imports must
be resolvable by Node from the component directory. Run this command only on trusted local components.

```tsx
export default function Shipping() {
  return (
    <div>
      <span id="delivery-instructions">Delivery instructions</span>
      <input id="shipping-note" />
    </div>
  );
}
```

```sh
verifa11y fix-react Shipping.tsx --id shipping-note --out patches/shipping
git apply --check patches/shipping/verifa11y.patch
```

In this example, the patch adds `aria-labelledby="delivery-instructions"` to the source component. The CLI renders
both versions with React, requires the rendered change to match the proposed edit, then runs the full verifier.
It writes a patch and a JSON result with the component line when verification succeeds. This workflow covers
one control in an isolated server-rendered component. Verify hydrated behavior in the application separately.
