# Synthetic form comparison fixture

`synthetic-admissions.json` was authored for PaperBridge's demo. Its criteria,
dates, and validity window are invented test data, not a university's policy,
an admissions requirement, or an eligibility decision. No third-party text,
search result, model answer, or Google grounding content was used as its source.

The author is the PaperBridge team; source revision and rule version start at 1.
The validity dates deliberately exercise date checks and do not represent a
real institution's publication or expiry dates. This file adds no license grant
and does not change the repository's licensing terms.

The two rules compare a confirmed self fact against a major value using trim-only,
case-sensitive equality (punctuation and case are preserved), and an inclusive
enrollment-date cutoff. They are independently authored fixtures;
neither is derived from the public question catalog. The comparison stays local
and read-only. Missing, conflicting, expired, unavailable, or otherwise ineligible
facts must be reported as unknown, not converted into a negative eligibility
decision. A matching result does not authorize filling or submitting a form.

When changing this fixture, review every field, update both rule version and
source revision as appropriate, and retain an honest provenance description.
Comparison freshness must cover the entire rule content, source/fact revisions,
and evaluation date; version numbers alone do not prove that content is unchanged.
