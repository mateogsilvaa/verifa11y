# 0022. Keep table text inside its background and map the node axe measured

Status: accepted.

## Context

The W3C tickets development page set line height equal to font size. At 12 px, bold Verdana on Windows
gave “Concession” a 15 px text box in a 14 px cell. axe classified the background as partially obscured
(`incomplete`). On Ubuntu, Chromium fell back to Liberation Serif. Its 14 px box fit and axe reported
3.88:1 against a required 4.5:1. DejaVu could also overflow the concert date headings.

The reported selector, `font[face="verdana"]`, matched four elements because HTML compares this attribute
without regard to case. Looking up the first match attributed the violation to “Traffic” on line 116,
even though axe had measured “Concession” on line 233.

## Decision

- Let the two table cell font declarations in the [development page](../../corpus/external/w3c-bad/tickets.html)
  use normal line height. Keep the colors, font sizes, text and missing stylesheet warning. Apply no style
  overrides to audited pages at runtime.
- Request element references from axe inside the browser. Compute the [source path](0003-dom-to-source-mapping.md)
  and context from the element itself. If the selector fails to identify that element uniquely, use the same
  child indexes to give report consumers a selector that does.

## Consequences

The extra contrast violation stays in the benchmark. The codemod skips it. The verifier still checks the full
WCAG regression set, and axe results marked incomplete stay incomplete. The regression test exercises the
development page on both operating systems. Other pages can still depend on installed fonts.
