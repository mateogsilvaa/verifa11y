## Analysis

**Held-out results.** On the 73 eval pages, the verifier accepted all 18 proposals (8 `heading-order`,
8 `aria-allowed-attr`, 2 `label`). The 95% Wilson interval for precision is wide at 82.4–100%.
The fix rate was 2.4% (18 of 738), unchanged from the previous run. The codemod declined all 677 contrast
findings on these pages. Of the 73 pages, 29 had no findings for the eight rules.

**What changed in 0.5.0.** The offline HTML run verified 157 of 157 individual proposals across 1,401 findings.
It skipped 1,244 and detected zero regressions. All three additional fixes came from `color-contrast` on dev
pages. Two were in the axe-core fixture and one changed the billing text from `#c4c4c4` to `#767676` on white
in the [pricing example](handwritten/06-pricing-contrast/f_0005.diff). The dev fix rate rose from 20.5% to
21.0% (139 of 663). This run uses no model and measures neither React repairs nor incremental site audits.

**Reproducibility.** The [tickets page](external/w3c-bad/tickets/summary.json) now uses normal table cell
line heights. Windows and Linux both report 3.88:1 for “Concession”, which requires 4.5:1. This accounts
for one more skipped development finding than the original Windows run. See [ADR 0022](../../docs/adr/0022-contrast-fixture-and-axe-targets.md).

**Combined output.** The final check kept 156 fixes. On the [event signup page](handwritten/09-event-signup/summary.json),
the heading change for “Dietary needs” passed by itself but left a heading-order violation alongside another edit.
The verifier excluded that change. Precision and fix rate above use individually verified proposals.

**Offline limits.** Chromium reported unloaded stylesheets on 57 pages (53 eval, 4 dev). Missing styles can
affect contrast detection and visual comparisons. Review these rates in the context of this corpus.

**Precision: every tier-0 patch verified.** No suspicious patches, no regressions, no patches that left the
violation in place. Getting there took two fixes to `heading-order` found by this benchmark: re-levelling a heading
without moving its siblings left a sibling skipping a level (a new violation the verifier caught), and dragging a
sub-heading that already skipped a level along with its parent kept that violation inside the edited span (reported
as "persists"). The current codemod moves siblings with the target, re-levels only headings the change would break,
leaves pre-existing problems to their own findings, and declines when keeping the outline intact would take more
than a small patch.

**Why findings were skipped on dev pages.** Image descriptions and required widget state need judgment.
Contrast repairs need an isolated local color and a measured solid background. Only 3 of 182 dev contrast
findings met the conditions. The other rules also decline ambiguous edits.

- `aria-allowed-attr` fixes most of its findings by removing attributes that assistive technology ignores anyway.
  It declines state attributes (`aria-checked` on a `<button>`, `aria-selected` on a link): those usually mean the
  role is wrong, and deleting them throws the author's intent away.
- `label` fixes only the unambiguous layouts (text and control alone in a parent, a two-cell table row). The W3C
  pages and the axe-core fixture mostly have controls with no visible text nearby, or several controls under one
  label: tier 1.
- `heading-order` declines the axe-core fixture because it uses `role="heading"` custom elements (the source outline
  would not match what assistive technology sees), and declines the CRLF page because its three sibling `h3`s
  would need three edits.
- `aria-valid-attr-value` and `aria-roles` decline most of the axe-core fixtures, which are adversarial on purpose:
  abstract roles, tokens like `aria-live="loud"`, and id references with no near match. The hand-written pages,
  closer to real mistakes (`role="buton"`, `aria-expanded="yes"`), are fixed.

**What 100% means here.** Precision is measured against the verifier: axe-clean, no new WCAG A/AA violation, no
suspicion check. Two tier-0 decisions are worth naming because the verifier cannot judge them. `aria-pressed="0"`
becomes `"false"`, which takes the author at their word even on a "Delete account" button that was probably never
meant to be a toggle. And removing a disallowed `aria-level` from a `<div>` keeps what users get today but does not
recover what the author meant (probably a heading). The accessibility-tree comparison can flag a change in
computed state. Only a person can judge whether that state is right for this control.

**Where the lesson came from.** The prototype had a naive "heuristic" generator instead of codemods. Its
file-name alt text (`q3-sales.png` → `alt="Q3 sales"`) passed axe 88% of the time on this corpus, until the verifier
learned to reject alt text that only restates the file name. That is why tier 0 does not touch `image-alt` at all,
and why the sabotage test includes file-name alt text.
