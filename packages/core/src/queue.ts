export const EXTRACTION_QUEUE = "extraction"

// Redis carries only the version id; everything else is read from Postgres.
export type ExtractionJob = { versionId: string }

// BullMQ ignores an add whose jobId it still holds, so the id names the claim
// the job will trigger (`attempt + 1`): a retry or a re-enqueue after a lost
// lease always gets an id no earlier job used.
export function extractionJobId(versionId: string, attempt: number): string {
  if (versionId.includes(":")) {
    throw new Error(`BullMQ job ids cannot contain ':': ${versionId}`)
  }
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new Error(`attempt must be a non-negative integer: ${attempt}`)
  }
  return `${versionId}.${attempt + 1}`
}

// Retry policy belongs to Postgres. BullMQ also ignores an add whose jobId it
// still holds, so a kept job (one that threw before its claim, say) would block
// the sweeper's re-add of the same id.
const EXTRACTION_JOB_OPTIONS = {
  attempts: 1,
  removeOnComplete: true,
  removeOnFail: true,
} as const

// The arguments of `queue.add`, so the API and the sweeper enqueue alike.
export function extractionJob(versionId: string, attempt: number) {
  const data: ExtractionJob = { versionId }
  return [
    "extract",
    data,
    { ...EXTRACTION_JOB_OPTIONS, jobId: extractionJobId(versionId, attempt) },
  ] as const
}
