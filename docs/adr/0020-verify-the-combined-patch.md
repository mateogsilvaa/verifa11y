# 0020. Verify the combined patch, not only each fix

## Context
Every patch was verified alone against the original file. The accepted ones were then applied together, and the result
was only audited to count what was left. Two fixes that are right alone can be wrong together, and both were still
reported as verified and included:

- Two controls with the same `name` (any radio group whose options have their text in a `<span>`) got the same new
  id. The second radio button, "Pro", was announced as "Basic". axe treats duplicate ids as "needs review", not as a
  violation, so the summary said that nothing was left.
- In `h1, h3, h5`, one fix makes the `h3` an `h2` and another makes the `h5` an `h4`. Together they skip a level again.

A patch that overlapped another was dropped from the output and still listed as included, even if its violation stayed.

## Decision
- **Codemods never hand out the same new id twice on a page.** Each one sees the ids the others added.
- **The combined page is compared with the original**, like each patch was: no new WCAG A/AA violation (same
  `--regression-impact`), none of the fixed violations still there, and nothing lost from the accessibility tree or the
  tab order beyond what the patches did alone. Besides, every fixed element must keep the role and the name its own
  patch gave it.
- **When it fails, patches are left out until it passes.** A binary search finds a patch that breaks the ones before
  it. Verified patches go before suspicious ones, then file order, so the later or weaker one is left out.
- **A patch left out keeps its status** and gets a `leftOut` reason; `included` is false. `verified` still means "right
  by itself", so precision in the benchmark means what it did. The reports say to apply the patch and run again.
- **Pixels are not compared again.** What each patch may change adds up, and the limit is per patch.

## Consequences
- One extra accessibility-tree and focus probe per page, and a few more audits only when there is a clash.
- Some findings need a second run. In the heading example the second run gives the right answer (`h1, h2, h3`), which
  no order of the two original fixes does.
- A name that legitimately changes because of two fixes at once can be left out. That is a second run, not a wrong fix.
- In the GitHub Action, `unfixed` counts fixes left out, so `fail-on: unfixed` can fail where it did not.
