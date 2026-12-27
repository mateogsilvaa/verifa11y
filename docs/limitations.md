# Limitations

What verifa11y does not do, and what "verified" does not mean.

**axe-core is still the first judge, and no automated check is a person.** The accessibility-tree, focus and visual
comparisons catch what changed for users, not whether the result is good: an `alt` can be specific and still wrong
about what the image means, and a `label` can be present and confusing. "Verified" means *the violation is gone and
none of these checks found anything worse*. Review the patch before merging it.

**Component patching is limited.** The standard workflow patches static HTML. The CLI can also patch an isolated
server-rendered React form control identified by a literal JSX id. Site mode reports findings against the rendered
page. Use the source component and its literal id to run [`fix-react`](cli.md#patch-a-react-component).

**Remote stylesheets are not loaded.** File mode is offline, so a page styled from a CDN is judged without those
styles, and contrast results can be wrong or missing. verifa11y warns when that happens; use `verifa11y site` on the
running page instead. Missing local stylesheets and template syntax get the same kind of warning.

**Automatic contrast repairs cover simple colors.** The codemod handles a local text color against a measured solid
background. It edits an isolated CSS custom property when the declaration and its single use are in the HTML.
Shared tokens, external CSS, image backgrounds and other complex cases still require judgment.

**Cost and latency.** Every patch costs a browser re-audit with the extra probes (about 0.3 s per patch on the
corpus) and, in tier 1, a model call. One shared Chromium (a fresh context per audit), bounded concurrency, prompt
caching per page, tier 0 for everything mechanical, `--limit`, and incremental site runs keep this under control.

**Eight rules are patched** (`image-alt`, `label`, `heading-order`, `aria-roles`, `aria-required-attr`,
`aria-allowed-attr`, `aria-valid-attr-value`, `color-contrast`). Everything else axe finds is used to detect
regressions and is reported in site mode.
