# extract

PDFs go in, Claude extracts typed values with a verbatim quote for each, a reviewer approves or corrects every value, and a revised PDF keeps the reviews whose evidence didn't change. The full design, with the reasoning behind each choice, is in [docs/architecture.md](docs/architecture.md); this file is the short version.

## Run it

```sh
cp .env.example .env    # then set ANTHROPIC_API_KEY
docker compose up
```

Open <http://localhost:8080>. `docker compose up` applies the migrations, seeds version 1 of the three fixture documents, and the worker extracts them within seconds.

After pulling code changes, use `docker compose up --build`. `docker compose down -v` deletes the database but keeps the images, so a plain `up` runs the old code.

What to click first:

1. **Invoice — Meridian Office Supplies.** Each value sits beside its quote, highlighted in the document text on the right. Approve them all.
2. Under **Upload a new version**, pick `fixtures/documents/invoice-001.v2.pdf`. When it finishes extracting, `due_date` and `total_amount` come back for review with their v1 value and approval beside them, and the other three are carried over.
3. **Market report.** `median_household_income` is a gap with a reason: the report never states it.

Without a key the documents fail visibly with "ANTHROPIC_API_KEY is not set". Set it, run `docker compose up -d worker`, and press **Retry**. The model defaults to `claude-sonnet-5-5`; set `ANTHROPIC_MODEL=claude-haiku-5-5` for cheaper runs.

The API listens on <http://localhost:3001> at the brief's paths (`POST /documents`, `POST /documents/:id/versions`, `GET /documents/:id`, `POST /values/:id/review`, `GET /documents/:id/progress`), plus `GET /documents`, `GET /documents/:id/versions/:number` and `POST /documents/:id/retry`.

### Development

```sh
pnpm install
pnpm infra                                      # postgres + redis
pnpm dev                                        # api, worker, web (http://localhost:5173)
pnpm lint && pnpm typecheck && pnpm test        # unit tests: no database, cached
pnpm turbo run test:integration --concurrency=1 # real Postgres (app_test) and Redis db 1
```

## Layout

| Path            | What it is                                                                                                          | Depends on                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `apps/api`      | Express 5. Accepts uploads and reviews, rings the queue. Never parses a PDF or calls the LLM.                       | core, db, bullmq                   |
| `apps/worker`   | BullMQ worker and sweeper. The only place a PDF becomes text (`parsePdf`) and the only holder of the Anthropic key. | core, db, unpdf, Anthropic SDK     |
| `apps/web`      | Vite + React Router + TanStack Query + shadcn.                                                                      | `@workspace/core/api` (types only) |
| `packages/core` | Pure domain logic: normalization, evidence checks, carry-over, review status, the prompt and output schema. No IO.  | zod, chrono-node                   |
| `packages/db`   | Prisma 8 contract and migrations, plus the version state machine (claim, fence, commit, sweep, retry) in SQL.       | core                               |

The boundaries follow the dependencies: the API can't call Claude because it doesn't have the SDK, and the logic the brief tests (evidence, carry-over) is unit-tested in `core` without a database.

## Schema

```
documents ─┬─< versions ─┬─< extraction_attempts   (prompt and raw response per attempt)
           │             └─< extracted_values ─┬─< reviews (append-only)
           │                    previous_value_id ┘   carried_from_review_id
```

- **A version is immutable input.** Its PDF bytes, its sha256 and its parsed text are written once. Validation and the review screen for version N always read version N's own text, even after N+1 exists.
- **A version row is also the job:** `status`, `attempt` (the fencing token), `lease_until`.
- **`extracted_values`** are written once per version, under `UNIQUE(version_id, field)`. A gap is a row with `value` and `quote` null and a `gap_reason`. `previous_value_id` links a value to the same field in the version it was compared with.
- **`reviews`** are append-only, and each row stores the value it asserts. The effective value is the latest review's value, else the extracted one. A correction lives beside the extraction rather than overwriting it, so the UI can show both. A review carried to a new version is a new row pointing at the one it copied.

## How extraction is coordinated

Postgres is the system of record for everything a user can see, the job state included. Redis carries `{ versionId }` and nothing else.

1. An upload commits the version as `queued`, responds `202`, then adds a job without awaiting it.
2. A worker **claims** the version with a conditional update (`queued` to `extracting`, `attempt + 1`, a 30-second lease) and heartbeats the lease every 10 seconds.
3. It parses the PDF, calls Claude, validates each value, and **commits** values, carried reviews and status in one transaction. Every write is fenced on `attempt`, so a worker that lost its lease can't overwrite anyone.
4. A **sweeper** in the worker runs at boot and every 10 seconds. It returns expired leases to the queue (and fails a version on its third lost lease), then re-adds every `queued` version to Redis under a jobId BullMQ deduplicates.

When one side fails:

| Failure                      | What happens                                                                                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Redis flushed or restarted   | Nothing a user sees was in Redis. The sweep rebuilds the queue from `queued` rows. Compose runs Redis without persistence, so every restart is also a flush and exercises the same path. |
| Worker killed mid-extraction | The UI shows the version as stalled. Its lease expires, and the next sweep re-queues it. On a graceful stop the worker releases the lease at once.                                       |
| Redis down during an upload  | The upload still succeeds; the job is added by the next sweep.                                                                                                                           |
| LLM or parse error           | The version is `failed` with a reason, the prompt and raw response are kept, and **Retry** re-queues it.                                                                                 |
| Same version run twice       | The claim admits one runner, the fence admits one commit, and the unique constraint backs both.                                                                                          |

### Why Redis, if Postgres is the queue of record

They do different jobs. Redis delivers work: BullMQ hands a job to an idle worker the moment it's added, so workers don't poll the database. It also handles worker concerns (concurrency, rate limits against Anthropic, stall detection) outside the ledger, and lets the API ring a bell without knowing whether any worker is alive. Postgres keeps the truth. Losing Redis costs at most one sweep interval of latency and never any work: Redis may lose anything, Postgres may lose nothing.

## Decisions the brief left open

- **Worker placement:** a separate app from the same image. Killing it leaves the API and UI up, and only it holds the LLM key.
- **Hallucination defense:** the model gets unpdf's text, never the PDF, so quotes and validation use the same string. Matching ignores whitespace and typographic quotes, never case. A quote not found verbatim makes the value a gap. So does a value its own quote doesn't contain; dates are checked with chrono-node and `Temporal.PlainDate`, numeric dates read US month-first.
- **"Unchanged" for carry-over:** the old quote still occurs in the new text, and the new extraction reads the same value. The first rule alone isn't enough: v2 of the invoice adds a second `2025-09-14`. Comparing text, never offsets, survives the text shifting around. Gaps never carry over.
- **A new version while one is extracting:** the old one is superseded. Its in-flight result is discarded by the fence, and the new one compares against the latest extracted version.
- **Re-uploading the current file:** returns `duplicate: true` and creates nothing. Only the current version is compared, so re-uploading older bytes still works as a revert.
- **Reviews on an old version:** refused with `409` once a newer version exists, so carry-over never misses a review.
- **Polling, not streaming:** 2-second polling only while something is queued or extracting. A document changes state a handful of times, and push would need a worker-to-API channel for no visible gain.
- **Model:** Claude Sonnet 5.5 with structured outputs, no thinking or effort parameters, and a 90-second timeout so a hung call can't hold a lease for half an hour.

## Cut for time

| Cut                                                 | Why                                                                                                                   |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Auth and reviewer identity                          | One reviewer. Reviews are append-only, so adding an author later loses nothing.                                       |
| Concurrent-reviewer conflict detection              | One reviewer. The fix: send the latest review id seen, `409` on mismatch.                                             |
| Multi-file upload                                   | One file per request; batches need per-file results and partial failures.                                             |
| OCR for scanned PDFs                                | The fixtures have text. An empty text layer fails visibly.                                                            |
| Page numbers, bounding boxes, PDF rendering         | One-page fixtures; quotes are highlighted in the stored text.                                                         |
| Push updates (SSE, WebSockets)                      | Polling covers it (see above).                                                                                        |
| Object storage for PDFs                             | 2 KB files; `bytea` keeps Postgres the literal system of record.                                                      |
| Re-extracting a version in place                    | Values are immutable so reviews stay attached; upload a new version instead.                                          |
| Upload idempotency keys                             | Re-sending the current file is already a no-op.                                                                       |
| Currency                                            | All fixtures are USD; amounts are decimal strings.                                                                    |
| Automatic retry of LLM failures                     | A failure is a state and a human decides. Lost workers are recovered automatically.                                   |
| Prompt-injection defense beyond the evidence checks | A planted instruction is still verbatim text. The reviewer is the control.                                            |
| Browser end-to-end tests                            | Tests target what breaks: core on the real fixture text, and the queue state machine against real Postgres and Redis. |
| Live deployment                                     | There's no auth, so a public link would spend the API key for anyone.                                                 |

Next: carry-over from the newest version with identical text when a revert happens (`text_sha256` is already stored), reviewer identity, and a version diff view.

## At 10,000 documents

- PDFs move to object storage; Postgres keeps the hash and the key.
- Progress counts come from maintained counters rather than aggregating reviews per request. Indexes on `versions(status, lease_until)` and `reviews(value_id, id)` already exist for the sweeper and latest-review lookups.
- The sweep becomes a batched `FOR UPDATE SKIP LOCKED` with a limit; workers scale horizontally, with concurrency set by Anthropic rate limits.
- Bulk re-extraction goes through the Message Batches API at half price.
- The list gets pagination and server-side filters (needs review, failed).
