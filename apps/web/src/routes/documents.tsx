import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useNavigate } from "react-router"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select"
import { Skeleton } from "@workspace/ui/components/skeleton"

import {
  DOCUMENT_TYPE_LABELS,
  formatDateTime,
  isActive,
  isDocumentType,
  VERSION_STATUS_LABELS,
} from "@/lib/format.ts"
import { documentsQuery, useUpload } from "@/queries/documents.ts"
import type { DocumentSummary, DocumentType } from "@workspace/core/api"

function UploadForm() {
  const upload = useUpload()
  const navigate = useNavigate()
  const [type, setType] = useState<DocumentType>("invoice")
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState("")
  return (
    <Card>
      <CardHeader>
        <CardTitle>Upload a PDF</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!file) return
            upload.mutate(
              { type, file, title },
              {
                onSuccess: (result) => {
                  setTitle("")
                  void navigate(`/documents/${result.documentId}`)
                },
              }
            )
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="type">Type</Label>
            <NativeSelect
              id="type"
              value={type}
              onChange={(e) => {
                if (isDocumentType(e.target.value)) setType(e.target.value)
              }}
            >
              {Object.entries(DOCUMENT_TYPE_LABELS).map(([value, label]) => (
                <NativeSelectOption key={value} value={value}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="file">PDF</Label>
            <Input
              id="file"
              type="file"
              accept="application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="grid min-w-48 flex-1 gap-1.5">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              value={title}
              maxLength={200}
              placeholder="Optional: written from the PDF if left blank"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={!file || upload.isPending}>
            {upload.isPending ? "Uploading…" : "Upload"}
          </Button>
        </form>
        {upload.error && (
          <p className="mt-3 text-sm text-destructive">
            {upload.error.message}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function DocumentRow({ doc }: { doc: DocumentSummary }) {
  const { progress, version } = doc
  const needs = progress.pending
  return (
    <Link
      to={`/documents/${doc.id}`}
      className="grid grid-cols-[1fr_auto] items-center gap-2 border-b px-4 py-3 last:border-b-0 hover:bg-muted/50 sm:grid-cols-[2fr_1fr_1fr_1.5fr]"
    >
      <div className="min-w-0">
        <div className="truncate font-medium">{doc.title}</div>
        <div className="text-xs text-muted-foreground">
          {DOCUMENT_TYPE_LABELS[doc.type]}
          {version.extractedAt && (
            <>
              {" · Extracted "}
              <time dateTime={version.extractedAt}>
                {formatDateTime(version.extractedAt)}
              </time>
            </>
          )}
        </div>
      </div>
      <div className="text-sm">v{version.number}</div>
      <div>
        <Badge
          variant={
            version.status === "failed"
              ? "destructive"
              : isActive(version.status)
                ? "secondary"
                : "outline"
          }
        >
          {version.stalled ? "Stalled" : VERSION_STATUS_LABELS[version.status]}
        </Badge>
      </div>
      <div className="col-span-2 text-sm sm:col-span-1">
        {version.status !== "extracted" ? (
          <span className="text-muted-foreground">—</span>
        ) : needs > 0 ? (
          <span className="font-medium">{needs} need review</span>
        ) : (
          <span className="text-muted-foreground">All reviewed</span>
        )}
        {progress.carriedOver > 0 && (
          <span className="text-muted-foreground">
            {" "}
            · {progress.carriedOver} carried over
          </span>
        )}
        <span className="text-muted-foreground">
          {" "}
          · {progress.total} values
        </span>
      </div>
    </Link>
  )
}

export function DocumentsPage() {
  const documents = useQuery(documentsQuery())
  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <header className="flex items-baseline justify-between">
        <h1 className="text-lg font-semibold">Documents</h1>
        {documents.isFetching && !documents.isLoading && (
          <span className="text-xs text-muted-foreground">Refreshing…</span>
        )}
      </header>
      {documents.error && documents.data && (
        <p className="text-xs text-destructive">
          Showing the last loaded list. Refresh failed:{" "}
          {documents.error.message}
        </p>
      )}
      <UploadForm />
      <Card className="py-0">
        {documents.isLoading ? (
          <div className="grid gap-2 p-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : documents.error && !documents.data ? (
          <Alert variant="destructive" className="m-4 w-auto">
            <AlertTitle>Could not load documents</AlertTitle>
            <AlertDescription>{documents.error.message}</AlertDescription>
          </Alert>
        ) : documents.data?.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            No documents yet. Upload a PDF to start.
          </p>
        ) : (
          documents.data?.map((doc) => <DocumentRow key={doc.id} doc={doc} />)
        )}
      </Card>
    </div>
  )
}
