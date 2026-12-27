# 0021. Verify simple contrast and React repairs, and fingerprint rendered site inputs

Status: accepted.

## Context

The HTML-only cache missed deployments where the styles changed. Contrast repairs depended on a model even
when the page supplied both colors. Rendered site findings also lacked a way to return a patch to a component.

## Decision

- Resolve opaque backgrounds in Chromium and require agreement with axe. Deterministic contrast repairs adjust
  an isolated local color toward black or white by the smallest tested step that meets the ratio. A CSS custom
  property is editable when its single literal use and simple definition are both in the HTML. Complex cases
  remain eligible for a tier-1 proposal.
- Incremental site mode compares rendered markup and loaded responses in every viewport. It reuses stored
  accessibility results only when all fingerprints and audit options match. Active pages and incomplete loads
  are audited again. Older SQLite records miss the first comparison and get fresh results.
- The React CLI maps one literal JSX id to a unique native control in static React markup. It projects only
  a single label attribute from the existing label rule, renders the patched source, and exports the source
  diff only after the actual rendered change passes the HTML verifier.

## Consequences

Incremental runs still make browser requests and can render a changed page twice. The benefit on a hit is
skipping axe and reusing captures. Contrast remains conservative around shared styles. React repairs currently
need a trusted local project and a component that renders synchronously without props. Exposing a hydrated
app's state and mapping findings through component boundaries remain future work.
