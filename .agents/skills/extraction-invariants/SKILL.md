---
name: extraction-invariants
description: Rules the extraction pipeline must keep. Use when changing version states (claim, lease, sweep, retry, supersede), evidence validation, carry-over, reviews, or tests built on the fixture PDFs.
---

# Extraction invariants

Each rule's reasons and edge cases live in [docs/architecture.md](../../../docs/architecture.md): §2 for coordination, §4 for extraction. Change a rule there first, then here.

## Version states

- The `versions` row is the job and Postgres decides. Redis delivers `{ versionId }` under the jobId from `extractionJobId` (`${versionId}.${attempt + 1}`), with `attempts: 1`, `removeOnComplete` and `removeOnFail`.
- Every worker write to `versions` after the claim carries the fence `id = $v AND attempt = $a AND status = 'extracting'`. Zero rows means the work is discarded. Attempt records are keyed by `(version_id, attempt)`, and only a `running` one is closed. The commit (values, carried reviews, status, attempt record) is one transaction.
- Transitions follow the §2 table. `extracted` and `superseded` are terminal; retry moves `failed` to `queued` on the current version only.
- Lease time is Postgres `now()`. The sweeper requeues expired leases and fails a version on its third lost lease.
- On SIGTERM the worker releases its leases in one fenced statement that also closes the attempt record, retried while Postgres restarts alongside it.
- Enqueue after the commit, in the background of the request.

## Evidence

- `text` and `text_sha256` are written once per version, in the fenced statement after the claim. Validation and highlighting read that version's own text.
- A text over `MAX_TEXT_CHARS` fails the attempt before the model call and is never stored.
- Checks run in order: `not_stated`, `no_quote`, `invalid_format`, `quote_not_found`, `value_not_in_quote`. The first failure stores a gap: `value` and `quote` null, `gap_reason` set.
- One `normalize` (NFKC, typographic folding, whitespace collapse, case kept) serves validation, `locate` and carry-over.
- Dates: only components chrono-node knows, compared as `Temporal.PlainDate`, US month-first for numeric dates.

## Carry-over and reviews

- Compare with the latest earlier `extracted` version. Carry only when its quote occurs in the new normalized text and the canonical extracted values match; copy its latest review with `carried_from_review_id`. Gaps start pending.
- `extracted_values` rows are written once, at commit, under `UNIQUE(version_id, field)`.
- Reviews are append-only, store the value they assert, and land on the current version only. Effective value: the latest review's value, else the extracted value.

## Fixture traps

- Invoice v2 also changes its header, payment terms, a line item, subtotal and tax. Exactly `due_date` and `total_amount` come back for review.
- Invoice v2 contains `2025-09-14` twice.
- The market report states no median household income: that field is a gap.
- Neighbouring figures are bait: vacancy 4.2% vs 4.9% vs "below 5%", rent growth 3.8% vs "toward 3%", rents $1,985 and $2,540.
- unpdf breaks lines mid-sentence; the lease puts straight quotes around `"Tenant"` and writes the start date as "March 1, 2025".
