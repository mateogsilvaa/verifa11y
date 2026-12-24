// Putting verified patches together, and verifying the result.
//
// Every patch is verified alone, against the original file. Two patches that
// are right alone can be wrong together: both add the same id, or one
// re-levels a heading the other counted on. So the combined page is compared
// with the original once more, and a patch that breaks it is left out:
//   - no violation that the original does not have, and none of the fixed
//     ones still there;
//   - no element that lost its name, role, state or place in the tab order,
//     beyond what the patches already did alone;
//   - every patched element still has the role and name its own patch gave it
//     when it was verified (axe does not report two fields that end up
//     sharing one label).
// Pixels are not compared again: each patch's own changes would add up.

import { diffLines } from "diff";
import type { AuditResult } from "./audit.js";
import { DEFAULT_DEEP_CHECKS, compareProbes, targetInfo, type DeepCheckOptions } from "./deepcheck.js";
import type { PatchOutcome } from "./pipeline.js";
import type { AxInfo } from "./probe.js";
import type { EditSpan } from "./apply.js";
import type { Impact } from "./types.js";
import { compareSpans, meetsImpact, summarize } from "./verify.js";

export interface SubEdit {
  start: number;
  end: number;
  text: string;
}

/**
 * Split one replacement into minimal line-level edits, in original-file
 * coordinates. A patch that re-levels two headings ten lines apart becomes
 * two small edits instead of one span that would collide with every other
 * patch in between.
 */
export function subEdits(src: string, start: number, end: number, after: string): SubEdit[] {
  const before = src.slice(start, end);
  const out: SubEdit[] = [];
  let offset = start;
  let pending: SubEdit | null = null;
  for (const part of diffLines(before, after)) {
    if (!part.added && !part.removed) {
      if (pending) out.push(pending);
      pending = null;
      offset += part.value.length;
      continue;
    }
    pending ??= { start: offset, end: offset, text: "" };
    if (part.removed) {
      offset += part.value.length;
      pending.end = offset;
    } else {
      pending.text += part.value;
    }
  }
  if (pending) out.push(pending);
  return out;
}

export interface Combined {
  text: string;
  /** Finding ids of patches that edit code another patch already changes. */
  skipped: string[];
  /** Where each edit is, before and after, in file order. */
  spans: EditSpan[];
}

/**
 * Apply every included patch to the original file. Each patch is atomic: if
 * any of its edits overlaps an edit already taken, the whole patch is
 * skipped (and reported), never half-applied.
 */
export function combine(src: string, accepted: PatchOutcome[]): Combined {
  const taken: SubEdit[] = [];
  const skipped: string[] = [];
  const overlaps = (a: SubEdit, b: SubEdit) => (a.start < b.end && b.start < a.end) || (a.start === a.end && b.start === b.end && a.start === b.start);
  const patches = accepted
    .filter((o) => o.editStart !== null && o.editEndOld !== null && o.after !== null)
    .sort((a, b) => a.editStart! - b.editStart!);
  for (const o of patches) {
    const edits = subEdits(src, o.editStart!, o.editEndOld!, o.after!);
    if (edits.some((e) => taken.some((t) => overlaps(e, t)))) {
      skipped.push(o.finding.id);
      continue;
    }
    taken.push(...edits);
  }
  taken.sort((a, b) => a.start - b.start || a.end - b.end);
  const spans: EditSpan[] = [];
  let text = "";
  let cursor = 0;
  for (const e of taken) {
    text += src.slice(cursor, e.start);
    spans.push({ oldStart: e.start, oldEnd: e.end, newStart: text.length, newEnd: text.length + e.text.length });
    text += e.text;
    cursor = e.end;
  }
  return { text: text + src.slice(cursor), skipped, spans };
}

/** A patch that is a candidate for the output, with what its own verification saw on its target element. */
export interface Candidate {
  outcome: PatchOutcome;
  target: AxInfo | null;
}

export interface CombinationOptions {
  checks?: DeepCheckOptions;
  regressionImpact?: Impact;
}

/** Messages about the patched page carry its line numbers, which move as patches are added. */
const withoutLines = (s: string) => s.replace(/ \(line \d+\)/g, "");

/** Why the combined page is worse than its patches promised; empty when it is not. */
export function combinationProblems(
  src: string,
  page: Combined,
  candidates: Candidate[],
  before: AuditResult,
  after: AuditResult,
  opts: CombinationOptions,
): string[] {
  const out: string[] = [];
  const { newViolations, persists } = compareSpans(
    before.all,
    after.all,
    candidates.map((c) => c.outcome.finding),
    page.spans,
  );
  const fresh = newViolations.filter((v) => meetsImpact(v.impact, opts.regressionImpact));
  if (persists.length) {
    out.push(`the violation is still there: ${persists.map((f) => `${f.ruleId} at ${f.sourceLines ? `line ${f.sourceLines.start}` : f.selector}`).join(", ")}`);
  }
  if (fresh.length) out.push(`${fresh.length} new violation(s): ${summarize(fresh)}`);

  if (before.probe && after.probe) {
    const deep = compareProbes(src, page.text, page.spans, before.probe, after.probe, opts.checks ?? DEFAULT_DEEP_CHECKS);
    const known = new Set(candidates.flatMap((c) => c.outcome.verification.checks?.ax ?? []).map(withoutLines));
    out.push(...(deep.ax ?? []).filter((r) => !known.has(withoutLines(r))));
    const alone = candidates.map((c) => c.outcome.verification.checks?.focus);
    const knownLost = new Set(alone.flatMap((f) => f?.lost ?? []));
    const lost = (deep.focus?.lost ?? []).filter((l) => !knownLost.has(l));
    if (lost.length) out.push(`removed from the tab order: ${lost.join(", ")}`);
    if (deep.focus?.reordered && !alone.some((f) => f?.reordered)) out.push("the Tab sequence of untouched elements changed");

    for (const { outcome, target } of candidates) {
      if (!target?.name) continue;
      const now = targetInfo(src, page.text, page.spans, after.probe, outcome.finding);
      const line = outcome.finding.sourceLines ? ` (line ${outcome.finding.sourceLines.start})` : "";
      const what = `<${outcome.finding.context.tagName || "element"}>${line}`;
      if (!now || now.ignored) out.push(`${what} is no longer exposed to assistive technology`);
      // A name built from content may grow when a fix inside it adds text.
      else if (!now.name.includes(target.name)) out.push(`${what} is named ${JSON.stringify(now.name)} instead of ${JSON.stringify(target.name)}`);
      else if (now.role !== target.role) out.push(`${what} has role ${now.role || "none"} instead of ${target.role}`);
    }
  }
  return out;
}

export interface Settled {
  page: Combined;
  /** Audit of the combined page. */
  audit: AuditResult;
  /** Finding id -> why the combined page does not have its fix. */
  leftOut: Map<string, string>;
}

/**
 * Combine as many candidates as possible into a page that passes the checks.
 * When all of them together fail, a binary search finds a patch that breaks
 * the ones before it; that one is left out, and the rest are tried again.
 * Verified patches come before suspicious ones, then file order, so the
 * later or weaker patch is the one that goes.
 */
export async function settle(
  src: string,
  candidates: Candidate[],
  before: AuditResult,
  audit: (text: string) => Promise<AuditResult>,
  opts: CombinationOptions,
): Promise<Settled> {
  const leftOut = new Map<string, string>();
  const overlapping = new Set(combine(src, candidates.map((c) => c.outcome)).skipped);
  for (const id of overlapping) leftOut.set(id, "it edits the same code as another fix in the patch");
  const rank = (c: Candidate) => (c.outcome.verification.status === "verified" ? 0 : 1);
  let kept = candidates
    .filter((c) => !overlapping.has(c.outcome.finding.id))
    .sort((a, b) => rank(a) - rank(b) || (a.outcome.editStart ?? 0) - (b.outcome.editStart ?? 0));

  const attempt = async (subset: Candidate[]) => {
    const page = combine(src, subset.map((c) => c.outcome));
    const after = await audit(page.text);
    // One patch alone is what the verifier already judged.
    const problems = subset.length < 2 ? [] : combinationProblems(src, page, subset, before, after, opts);
    return { page, audit: after, problems };
  };

  for (;;) {
    const all = await attempt(kept);
    if (all.problems.length === 0) {
      // Two fixes for the same code often fix both findings: then nothing is missing.
      for (const c of candidates) {
        if (!leftOut.has(c.outcome.finding.id)) continue;
        if (combinationProblems(src, all.page, [...kept, c], before, all.audit, opts).length === 0) leftOut.delete(c.outcome.finding.id);
      }
      return { page: all.page, audit: all.audit, leftOut };
    }
    let good = 1;
    let bad = kept.length;
    let problems = all.problems;
    while (bad - good > 1) {
      const mid = (good + bad) >> 1;
      const r = await attempt(kept.slice(0, mid));
      if (r.problems.length) {
        bad = mid;
        problems = r.problems;
      } else good = mid;
    }
    leftOut.set(kept[bad - 1]!.outcome.finding.id, `correct alone, but not together with the other fixes: ${problems.join("; ")}`);
    kept = kept.filter((_, i) => i !== bad - 1);
  }
}
