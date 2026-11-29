import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useParams } from "react-router"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Textarea } from "@workspace/ui/components/textarea"
import { cn } from "@workspace/ui/lib/utils"

import type { DocumentView, ValueView } from "@workspace/core/api"
import {
  DOCUMENT_TYPE_LABELS,
  fieldLabel,
  formatDateTime,
  formatValue,
  isActive,
  STATUS_LABELS,
  VERSION_STATUS_LABELS,
} from "@/lib/format.ts"
import {
  documentQuery,
  useRetry,
  useReview,
  useUploadVersion,
  versionQuery,
} from "@/queries/documents.ts"

// Changed values first, then gaps, then the rest: what needs a human comes first.
const attentionOrder = (v: ValueView) =>
  v.change === "changed" ? 0 : v.extracted.value === null ? 1 : 2

function DocumentText({
  view,
  selected,
}: {
  view: DocumentView
  selected: string | null
}) {
  const text = view.text
  if (!text)
    return (
      <p className="text-sm text-muted-foreground">
        The text appears once the PDF is parsed.
      </p>
    )
  const ranges = view.values.flatMap((v) =>
    v.highlight
      ? [{ id: v.id, start: v.highlight.start, end: v.highlight.end }]
      : []
  )
  const cuts = [
    ...new Set([0, text.length, ...ranges.flatMap((r) => [r.start, r.end])]),
  ].toSorted((a, b) => a - b)
  return (
    <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap">
      {cuts.slice(0, -1).map((start, i) => {
        const end = cuts[i + 1]
        const covering = ranges.filter((r) => r.start <= start && r.end >= end)
        const piece = text.slice(start, end)
        if (covering.length === 0) return <span key={start}>{piece}</span>
        const active = covering.some((r) => r.id === selected)
        return (
          <mark
            key={start}
            className={cn(
              "rounded-sm px-0.5",
              active
                ? "bg-yellow-300 text-black dark:bg-yellow-500"
                : "bg-yellow-100 text-inherit dark:bg-yellow-900/50"
            )}
          >
            {piece}
          </mark>
        )
      })}
    </pre>
  )
}

function ValueCard({
  value,
  readOnly,
  documentId,
  onSelect,
  selected,
  onApproved,
}: {
  value: ValueView
  readOnly: boolean
  documentId: string
  onSelect: () => void
  selected: boolean
  onApproved?: ((valueId: string) => void) | undefined
}) {
  const review = useReview(documentId, { onApproved })
  const [correcting, setCorrecting] = useState(false)
  const [draft, setDraft] = useState(value.effectiveValue ?? "")
  const [note, setNote] = useState("")
  const gap = value.extracted.value === null
  // Approving again would assert nothing new. After a correction, approving
  // reverts to the extracted value; on a carried value it confirms it here.
  const approved = value.review?.action === "approve" && !value.review.carried
  const corrected =
    value.review?.action === "correct" &&
    value.review.value !== value.extracted.value
  return (
    <Card
      size="sm"
      className={cn(
        "cursor-default gap-2",
        selected && "ring-2 ring-yellow-400"
      )}
      onMouseEnter={onSelect}
      onFocus={onSelect}
      data-value-id={value.id}
    >
      <CardContent className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {fieldLabel(value.field)}
          </span>
          <div className="flex flex-wrap gap-1">
            {value.change === "changed" && value.previous && (
              <Badge variant="destructive">
                Changed since v{value.previous.version}
              </Badge>
            )}
            {gap && value.status === "pending" && (
              <Badge variant="secondary">Gap</Badge>
            )}
            <Badge variant={value.status === "pending" ? "default" : "outline"}>
              {value.status === "carried_over" && value.previous
                ? `Carried over from v${value.previous.version}`
                : STATUS_LABELS[value.status]}
            </Badge>
          </div>
        </div>
        <div className="text-base font-semibold">
          {formatValue(value.type, value.effectiveValue)}
          {corrected && value.extracted.value !== null && (
            <span className="ml-2 text-sm font-normal text-muted-foreground line-through">
              {formatValue(value.type, value.extracted.value)}
            </span>
          )}
        </div>
        {value.extracted.quote ? (
          <blockquote className="border-l-2 pl-2 font-mono text-xs whitespace-pre-wrap text-muted-foreground">
            {value.extracted.quote}
          </blockquote>
        ) : (
          <p className="text-xs text-muted-foreground">
            {value.extracted.gapReason}
          </p>
        )}
        {value.review?.note && (
          <p className="text-xs">Note: {value.review.note}</p>
        )}
        {value.change === "changed" && value.previous && (
          <div className="rounded-sm bg-muted px-2 py-1.5 text-xs">
            v{value.previous.version}:{" "}
            <span className="font-medium">
              {formatValue(value.type, value.previous.effectiveValue)}
            </span>{" "}
            {value.previous.review
              ? `(${value.previous.review.action === "approve" ? "approved" : "corrected"}${value.previous.review.note ? `: ${value.previous.review.note}` : ""})`
              : "(not reviewed)"}
            {value.previous.quote && (
              <div className="mt-1 font-mono text-muted-foreground">
                {value.previous.quote}
              </div>
            )}
          </div>
        )}
        {!readOnly && !correcting && (
          <div className="flex gap-2">
            <Button
              data-primary
              size="xs"
              variant={value.status === "pending" ? "default" : "outline"}
              disabled={approved || review.isPending}
              onClick={() =>
                review.mutate({
                  valueId: value.id,
                  input: { action: "approve" },
                })
              }
            >
              {approved
                ? "Approved"
                : gap
                  ? "Confirm not in document"
                  : "Approve"}
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setDraft(value.effectiveValue ?? "")
                setCorrecting(true)
              }}
            >
              Correct
            </Button>
          </div>
        )}
        {!readOnly && correcting && (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              review.mutate(
                {
                  valueId: value.id,
                  input: {
                    action: "correct",
                    value: draft,
                    ...(note.trim() ? { note } : {}),
                  },
                },
                { onSuccess: () => setCorrecting(false) }
              )
            }}
          >
            <Input
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens on the reviewer's click, so focus goes where they asked
              autoFocus
              aria-label="Corrected value"
              type={value.type === "date" ? "date" : "text"}
              inputMode={
                value.type === "string" || value.type === "date"
                  ? undefined
                  : "decimal"
              }
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Textarea
              aria-label="Note"
              placeholder="Note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
            />
            <div className="flex gap-2">
              <Button
                size="xs"
                type="submit"
                disabled={!draft.trim() || review.isPending}
              >
                Save correction
              </Button>
              <Button
                size="xs"
                type="button"
                variant="ghost"
                onClick={() => setCorrecting(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
        {review.error && (
          <p className="text-xs text-destructive">{review.error.message}</p>
        )}
      </CardContent>
    </Card>
  )
}

function NewVersion({ documentId }: { documentId: string }) {
  const upload = useUploadVersion(documentId)
  return (
    <div className="grid gap-1">
      <label className="text-xs text-muted-foreground">
        Upload a new version
        <Input
          className="mt-1"
          type="file"
          accept="application/pdf"
          disabled={upload.isPending}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) upload.mutate(file)
            e.target.value = ""
          }}
        />
      </label>
      {upload.data?.duplicate && (
        <p className="text-xs">
          Same file as v{upload.data.version.number}, nothing changed.
        </p>
      )}
      {upload.data && !upload.data.duplicate && (
        <p className="text-xs">
          Uploaded v{upload.data.version.number}; extracting.
        </p>
      )}
      {upload.error && (
        <p className="text-xs text-destructive">{upload.error.message}</p>
      )}
    </div>
  )
}

function Section({
  title,
  values,
  ...rest
}: { title: string; values: ValueView[] } & Omit<
  Parameters<typeof ValueCard>[0],
  "value" | "onSelect" | "selected"
> & { selected: string | null; onSelect: (id: string) => void }) {
  if (values.length === 0) return null
  return (
    <section className="grid gap-2">
      <h2 className="text-sm font-semibold">
        {title}{" "}
        <span className="font-normal text-muted-foreground">
          ({values.length})
        </span>
      </h2>
      {values.map((v) => (
        <ValueCard
          key={v.id}
          value={v}
          readOnly={rest.readOnly}
          documentId={rest.documentId}
          selected={rest.selected === v.id}
          onSelect={() => rest.onSelect(v.id)}
          onApproved={rest.onApproved}
        />
      ))}
    </section>
  )
}

// Cards select on hover and on focus. An approved card leaves its list, so the
// next one slides under a still cursor and gets no mouseenter: focus it instead.
// `list` is the list as it was when the reviewer clicked.
const focusNext = (list: ValueView[]) => (valueId: string) => {
  const at = list.findIndex((v) => v.id === valueId)
  const next = [...list.slice(at + 1), ...list.slice(0, at)][0]
  if (!next) return
  document
    .querySelector<HTMLElement>(
      `[data-value-id="${CSS.escape(next.id)}"] [data-primary]`
    )
    ?.focus()
}

function DocumentBody({
  view,
  refreshing,
  refreshError,
}: {
  view: DocumentView
  refreshing: boolean
  refreshError: Error | null
}) {
  const retry = useRetry(view.id)
  const [selected, setSelected] = useState<string | null>(null)
  const readOnly = !view.version.isCurrent
  const { progress, version } = view
  const needs = view.values
    .filter((v) => v.status === "pending")
    .toSorted((a, b) => attentionOrder(a) - attentionOrder(b))
  const carried = view.values.filter((v) => v.status === "carried_over")
  const done = view.values.filter(
    (v) => v.status === "approved" || v.status === "corrected"
  )
  return (
    <div className="mx-auto grid max-w-6xl gap-4 p-6">
      <Link to="/" className="text-xs text-muted-foreground hover:underline">
        ← All documents
      </Link>
      <header className="grid gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-lg font-semibold">{view.title}</h1>
          {refreshing && (
            <span className="text-xs text-muted-foreground">Refreshing…</span>
          )}
        </div>
        <p className="text-sm">
          {DOCUMENT_TYPE_LABELS[view.type]} · v{version.number} ·{" "}
          {version.stalled ? "Stalled" : VERSION_STATUS_LABELS[version.status]}
          {version.extractedAt && (
            <>
              {version.status === "extracted" ? " " : " · extracted "}
              <time dateTime={version.extractedAt}>
                {formatDateTime(version.extractedAt)}
              </time>
            </>
          )}
          {version.status === "extracted" && (
            <>
              {" · "}
              <span className={cn(progress.pending > 0 && "font-semibold")}>
                {progress.pending} need review
              </span>
              {" · "}
              {progress.carriedOver} carried over · {progress.gaps} gaps
            </>
          )}
        </p>
        {refreshError && (
          <p className="text-xs text-destructive">
            Showing the last loaded version. Refresh failed:{" "}
            {refreshError.message}
          </p>
        )}
        {version.textUnchangedFrom !== null && (
          <p className="text-xs text-muted-foreground">
            Text unchanged from v{version.textUnchangedFrom}.
          </p>
        )}
      </header>

      {readOnly && (
        <Alert>
          <AlertTitle>Version {version.number} is read-only</AlertTitle>
          <AlertDescription>
            A newer version exists.{" "}
            <Link className="underline" to={`/documents/${view.id}`}>
              Go to the current version
            </Link>
            .
          </AlertDescription>
        </Alert>
      )}
      {isActive(version.status) && (
        <Alert>
          <AlertTitle>
            {version.stalled
              ? "Waiting for a worker"
              : `Extracting v${version.number}`}
          </AlertTitle>
          <AlertDescription>
            {version.stalled
              ? "The worker handling this version stopped reporting. It is retried as soon as a worker is running."
              : "Values appear here when extraction finishes."}
          </AlertDescription>
        </Alert>
      )}
      {version.status === "failed" && (
        <Alert variant="destructive">
          <AlertTitle>Extraction failed</AlertTitle>
          <AlertDescription className="grid gap-2">
            <span>{version.error}</span>
            {!readOnly && (
              <Button
                size="xs"
                className="w-fit"
                disabled={retry.isPending}
                onClick={() => retry.mutate()}
              >
                Retry
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <div className="grid content-start gap-6">
          {version.status === "extracted" && view.values.length === 0 && (
            <p className="text-sm text-muted-foreground">
              This version has no fields to review.
            </p>
          )}
          <Section
            title="Needs review"
            values={needs}
            readOnly={readOnly}
            documentId={view.id}
            selected={selected}
            onSelect={setSelected}
            onApproved={focusNext(needs)}
          />
          <Section
            title="Carried over"
            values={carried}
            readOnly={readOnly}
            documentId={view.id}
            selected={selected}
            onSelect={setSelected}
            onApproved={focusNext(carried)}
          />
          <Section
            title="Reviewed"
            values={done}
            readOnly={readOnly}
            documentId={view.id}
            selected={selected}
            onSelect={setSelected}
          />
        </div>
        <aside className="grid content-start gap-4 lg:sticky lg:top-6 lg:self-start">
          <Card size="sm">
            <CardContent>
              <DocumentText view={view} selected={selected} />
            </CardContent>
          </Card>
          <div className="grid gap-2 text-xs">
            <div className="flex flex-wrap gap-2">
              <span className="text-muted-foreground">Versions:</span>
              {view.versions.map((v) => (
                <Link
                  key={v.number}
                  className={cn(
                    "underline-offset-2 hover:underline",
                    v.number === version.number && "font-semibold"
                  )}
                  to={
                    v.number === view.versions.at(-1)?.number
                      ? `/documents/${view.id}`
                      : `/documents/${view.id}/versions/${v.number}`
                  }
                >
                  v{v.number} ({VERSION_STATUS_LABELS[v.status].toLowerCase()})
                </Link>
              ))}
            </div>
            {!readOnly && <NewVersion documentId={view.id} />}
          </div>
        </aside>
      </div>
    </div>
  )
}

function DocumentState({
  query,
}: {
  query: {
    data?: DocumentView | undefined
    error: Error | null
    isLoading: boolean
    isFetching: boolean
  }
}) {
  if (query.isLoading) {
    return (
      <div className="mx-auto grid max-w-6xl gap-3 p-6">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
    )
  }
  if (!query.data) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <Alert variant="destructive">
          <AlertTitle>Could not load this document</AlertTitle>
          <AlertDescription>
            {query.error?.message ?? "Not found."}{" "}
            <Link className="underline" to="/">
              Back to documents
            </Link>
          </AlertDescription>
        </Alert>
      </div>
    )
  }
  return (
    <DocumentBody
      view={query.data}
      refreshing={query.isFetching}
      refreshError={query.error}
    />
  )
}

export function DocumentPage() {
  const { id = "" } = useParams()
  return <DocumentState query={useQuery(documentQuery(id))} />
}

function VersionState({ id, number }: { id: string; number: number }) {
  return <DocumentState query={useQuery(versionQuery(id, number))} />
}

export function VersionPage() {
  const { id = "", number = "" } = useParams()
  // A path that names no version is not found, never a fetch of /versions/NaN.
  if (!/^[1-9]\d*$/.test(number))
    return (
      <DocumentState
        query={{ error: null, isLoading: false, isFetching: false }}
      />
    )
  return <VersionState id={id} number={Number(number)} />
}
