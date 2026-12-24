# 0019. Refuse or report input that cannot be judged

## Context
Four kinds of input gave wrong results without a word, all found in 0.4.3:

- A page whose stylesheet is in another folder (`../css/s.css`, `/css/s.css`) was rendered without it, because only
  the page's own folder was served. Contrast problems disappeared: zero findings where the same page with the CSS
  alongside has one. Remote stylesheets are blocked on purpose, but nothing said so.
- A file that is not UTF-8 was decoded as if it were. Its patch was `verified` and did not apply.
- `fix` without `--verify` gave the status `verified` to patches nobody had checked.
- Any file was audited as HTML, JSX components included.

A tool whose one promise is that "verified" means something cannot be wrong silently.

## Decision
- **Local resources are found where the page would find them.** Relative references resolve as written, up to the
  root of the git work tree (without a repository, anywhere on the disk). The site's root is not known for a file, so
  a root-absolute reference uses the nearest folder that has the file, from the page's own up to the same limit.
  Outside the page's own folder only stylesheets, images and fonts are served. The MCP server's limit is the allowed
  root, with symlinks resolved. Other origins are still blocked.
- **What is missing is reported.** Audits carry `warnings`: stylesheets that were not loaded, template syntax in the
  source, an encoding other than UTF-8. The CLI prints them (as annotations in GitHub Actions), `fix` records them in
  `summary.json`, and the MCP tools return them.
- **Files that are not UTF-8 can be audited, decoded by their declared charset, but not patched or verified.** Patches
  are UTF-8 text; converting the file is the user's decision.
- **A new status, `unverified`**, for well-formed patches when verification is off. They are never `included`.
- **Only `.html` and `.htm` files are read**, as the MCP server already did. Templates with an `.html` name get a
  warning, not an error: the syntax also appears in legitimate text.

## Consequences
- Pages whose CSS now loads can show more findings than before, most of them contrast. They were always there.
- A root-absolute reference can pick the wrong folder when several have a file with the same path.
- Scripts that read `verified` from a `fix` run without `--verify`, or that audit files with other extensions, break.
- The verifier's checks did not change.
