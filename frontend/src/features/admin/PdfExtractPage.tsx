import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { devlysToUnicode } from '../../engines/devlys/index.ts'
import { api, get } from '../../lib/api.ts'
import { Alert, Badge, Button, Card, Field, PageHeader, Select } from '../../ui/primitives.tsx'
import { downloadApiFile, downloadText, qk, sourceKindLabel } from './adminLib.ts'
import type { AdminSource, PdfExtract, PdfPageText } from './adminTypes.ts'
import { Checkbox, ErrorAlert, TextArea } from './components.tsx'

const MAX_BYTES = 25 * 1024 * 1024

export function PdfExtractPage() {
  const sources = useQuery({ queryKey: qk.sources, queryFn: ({ signal }) => get<AdminSource[]>('/admin/sources', signal) })
  const [file, setFile] = useState<File | null>(null)
  const [sourceKey, setSourceKey] = useState('')
  const [clientError, setClientError] = useState<string | null>(null)

  const upload = useMutation({
    mutationFn: (v: { file: File; sourceKey: string }) => {
      const form = new FormData()
      form.append('file', v.file, v.file.name)
      // The endpoint binds sourceKey from the query string (minimal API simple parameter).
      const qs = v.sourceKey ? `?sourceKey=${encodeURIComponent(v.sourceKey)}` : ''
      return api<PdfExtract>(`/admin/pdf-extract${qs}`, { method: 'POST', form })
    },
  })
  const r = upload.data
  const uploaded = upload.variables

  const submit = () => {
    setClientError(null)
    if (!file) return setClientError('Choose a PDF file first.')
    if (file.size > MAX_BYTES) return setClientError('The PDF is larger than 25 MB.')
    upload.mutate({ file, sourceKey })
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="PDF extraction"
        subtitle="Store an official PDF as evidence and extract its text as the starting point for a transcription."
      />

      <Alert tone="warn" title="Extracted text is only a starting point">
        <ul className="list-disc space-y-1 pl-5">
          <li>Automatic extraction misses image-only pages and garbles tables, line breaks and legacy Hindi fonts (Kruti Dev / DevLys text comes out as ASCII).</li>
          <li>
            Check every line against the original PDF before importing the result. Only then may it be labelled <strong>Verified transcription — typed from an official source, checked</strong>, with the
            source cited.
          </li>
          <li>A transcription is never presented as the official board-issued PDF. The stored file below is kept so anyone can compare the transcription with the original.</li>
        </ul>
      </Alert>

      <Card className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="PDF file" hint="At most 25 MB. The file is stored on the server with its SHA-256 hash.">
            {(id) => (
              <input
                id={id}
                type="file"
                accept="application/pdf,.pdf"
                className="block w-full text-sm text-ink-2 file:mr-3 file:rounded-lg file:border file:border-line-strong file:bg-surface file:px-3 file:py-2 file:text-sm file:font-medium file:text-ink hover:file:bg-surface-2"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            )}
          </Field>
          <Field label="Source (optional)" hint="Links the stored file to a source reference.">
            {(id) => (
              <Select id={id} value={sourceKey} onChange={(e) => setSourceKey(e.target.value)}>
                <option value="">No source</option>
                {(sources.data ?? []).map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.key} — {sourceKindLabel(s.kind)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="flex items-center gap-3">
          <Button onClick={submit} busy={upload.isPending}>
            Upload and extract
          </Button>
          {file && (
            <span className="text-xs text-ink-3">
              {file.name} · {(file.size / 1024).toFixed(0)} KB
            </span>
          )}
        </div>
        {clientError && <Alert tone="bad" title={clientError} />}
        <ErrorAlert error={upload.error} title="The PDF could not be processed" />
      </Card>

      {r && (
        <div className="space-y-4">
          <Card className="space-y-2">
            <h2 className="text-base font-semibold text-ink">Stored file</h2>
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-ink-3">File</dt>
              <dd className="text-ink">
                {uploaded?.file.name} <span className="text-ink-3">(id {r.fileId})</span>
              </dd>
              <dt className="text-ink-3">SHA-256</dt>
              <dd className="font-mono text-xs break-all text-ink">{r.sha256}</dd>
              <dt className="text-ink-3">Source</dt>
              <dd className="text-ink">{uploaded?.sourceKey || '—'}</dd>
              <dt className="text-ink-3">Pages</dt>
              <dd className="text-ink">
                {r.pages.length} ({r.pages.filter((p) => !p.text.trim()).length} without text)
              </dd>
            </dl>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void downloadApiFile(`/admin/files/${r.fileId}`, uploaded?.file.name ?? `document-${r.fileId}.pdf`).catch((e: Error) => alert(e.message))}
              >
                Download stored PDF
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => downloadText(`${(uploaded?.file.name ?? 'extract').replace(/\.pdf$/i, '')}-extracted.txt`, r.pages.map((p) => `--- Page ${p.number} ---\n${p.text}`).join('\n\n'), 'text/plain')}
              >
                Download extracted text
              </Button>
            </div>
            <p className="text-xs text-ink-3">{r.note}</p>
          </Card>
          {r.pages.map((p) => (
            <PageText key={p.number} page={p} />
          ))}
        </div>
      )}
    </div>
  )
}

function PageText({ page }: { page: PdfPageText }) {
  const [decode, setDecode] = useState(false)
  const [copied, setCopied] = useState(false)
  const text = decode ? devlysToUnicode(page.text) : page.text
  const empty = !page.text.trim()
  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
          Page {page.number} <Badge tone={empty ? 'warn' : 'neutral'}>{empty ? 'No text (image-only?)' : `${page.words} words`}</Badge>
        </h3>
        {!empty && (
          <div className="flex flex-wrap items-center gap-3">
            <Checkbox checked={decode} onChange={setDecode} label="Decode legacy DevLys / Kruti Dev text to Unicode" />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void navigator.clipboard?.writeText(text).then(() => {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1500)
                })
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        )}
      </div>
      {!empty && (
        <TextArea
          aria-label={`Extracted text of page ${page.number}${decode ? ', decoded to Unicode' : ''}`}
          readOnly
          rows={Math.min(16, Math.max(4, text.split('\n').length + 1))}
          value={text}
          mono={!decode}
          lang={decode ? 'hi' : undefined}
          className={decode ? 'font-hindi' : undefined}
        />
      )}
      {decode && <p className="text-xs text-ink-3">Decoding treats the whole page as DevLys keystrokes; English text on the page will be garbled in this view.</p>}
    </Card>
  )
}
