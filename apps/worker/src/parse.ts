import { extractText, getDocumentProxy } from "unpdf"

// The only place a PDF becomes text. Evidence is validated against what this
// returns, so it runs on the server and nowhere else.
export async function parsePdf(bytes: Uint8Array): Promise<string> {
  // pdf.js may transfer the buffer it is handed; give it a copy.
  const pdf = await getDocumentProxy(new Uint8Array(bytes))
  const { text } = await extractText(pdf, { mergePages: true })
  return text
}
