import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { post, put } from '../../lib/api.ts'
import { Alert, Badge, Button, Card, Field } from '../../ui/primitives.tsx'
import { isPlainObject, parseJson, pretty, readFileText } from './adminLib.ts'
import type { ImportResult, UpdateResult, ValidationReport } from './adminTypes.ts'
import { Checkbox, ConfirmModal, ErrorAlert, ReportView, TextArea } from './components.tsx'

type Result =
  | { kind: 'validate'; items: Array<{ slug: string; report: ValidationReport }> }
  | { kind: 'import'; items: ImportResult[] }
  | { kind: 'update'; result: UpdateResult }

async function validateAll(value: unknown) {
  const list = Array.isArray(value) ? value : [value]
  return Promise.all(
    list.map(async (p, i) => {
      if (!isPlainObject(p)) return { slug: `item ${i + 1}`, report: { errors: ['Not a JSON object.'], warnings: [], isValid: false } }
      return { slug: typeof p.slug === 'string' && p.slug ? p.slug : `item ${i + 1}`, report: await post<ValidationReport>('/admin/papers/validate', p) }
    }),
  )
}

/** JSON editor for papers: load a file, validate, import (object or array) or update one paper in place. */
export function PaperJsonEditor({ initialText, origin, onClose, onSaved }: { initialText: string; origin: string | null; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(initialText)
  const [overwrite, setOverwrite] = useState(false)
  const [fileName, setFileName] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [confirm, setConfirm] = useState<'import' | 'update' | null>(null)

  const parsed = useMemo(() => parseJson(text), [text])
  const value = parsed.ok ? parsed.value : undefined
  const isArray = Array.isArray(value)
  const single = isPlainObject(value) ? value : null
  const slug = single && typeof single.slug === 'string' ? single.slug : null
  const count = isArray ? (value as unknown[]).length : single ? 1 : 0

  const validate = useMutation({ mutationFn: validateAll, onSuccess: (items) => setResult({ kind: 'validate', items }) })

  const importMut = useMutation({
    mutationFn: (v: unknown) => post<ImportResult[]>(`/admin/papers/import?overwrite=${overwrite}`, v),
    onSuccess: (items) => {
      setConfirm(null)
      setResult({ kind: 'import', items })
      if (items.some((i) => i.imported)) onSaved()
    },
  })

  const update = useMutation({
    mutationFn: async (paper: Record<string, unknown>): Promise<Result> => {
      // Validate first so warnings are shown and an invalid paper is never sent.
      const report = await post<ValidationReport>('/admin/papers/validate', paper)
      if (report.errors.length > 0) return { kind: 'validate', items: [{ slug: String(paper.slug), report }] }
      return { kind: 'update', result: await put<UpdateResult>(`/admin/papers/${encodeURIComponent(String(paper.slug))}`, paper) }
    },
    onSuccess: (r) => {
      setConfirm(null)
      setResult(r)
      if (r.kind === 'update') onSaved()
    },
  })

  const busy = validate.isPending || importMut.isPending || update.isPending
  const error = validate.error ?? importMut.error ?? update.error

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setFileError(null)
    try {
      const content = await readFileText(file)
      setText(content)
      setFileName(file.name)
      setResult(null)
    } catch (e) {
      setFileError((e as Error).message)
    }
  }

  const reset = () => {
    validate.reset()
    importMut.reset()
    update.reset()
    setResult(null)
  }

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Paper JSON editor</h2>
          <p className="text-sm text-ink-2">
            {origin ? (
              <>
                Editing the export of <span className="font-mono">{origin}</span>. Validate, then use Update to replace the stored paper.
              </>
            ) : (
              'Paste paper JSON or load a file. Import accepts one paper object or an array of papers.'
            )}
          </p>
        </div>
        <Button variant="ghost" onClick={onClose}>
          Close editor
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2 focus-within:ring-2 focus-within:ring-brand/30">
          Load JSON file…
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => {
              void onFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        <Button variant="secondary" disabled={!parsed.ok} onClick={() => parsed.ok && setText(pretty(parsed.value))}>
          Format
        </Button>
        {fileName && <span className="text-xs text-ink-3">Loaded {fileName}</span>}
      </div>
      {fileError && <Alert tone="bad" title="The file could not be read">{fileError}</Alert>}

      <Field label="Paper JSON" hint="Same format as content/papers/*.json and the Export button.">
        {(id) => (
          <TextArea
            id={id}
            mono
            rows={22}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setResult(null)
            }}
            placeholder='{ "slug": "…", "title": "…", "kind": "efficiency", "paperType": "Model", "authenticity": "ModelPaper", … }'
          />
        )}
      </Field>
      <p className="text-xs" aria-live="polite">
        {parsed.ok ? (
          <span className="text-good">
            Valid JSON — {isArray ? `array of ${count} item(s)` : single ? `one paper${slug ? ` (${slug})` : ''}` : 'not an object or array'}
          </span>
        ) : (
          <span className={text.trim() ? 'text-bad' : 'text-ink-3'}>{parsed.error}</span>
        )}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" disabled={!parsed.ok || count === 0 || busy} busy={validate.isPending} onClick={() => {
            reset()
            validate.mutate(value)
          }}
        >
          Validate
        </Button>
        <Button
          disabled={!parsed.ok || count === 0 || busy}
          busy={importMut.isPending}
          onClick={() => {
            reset()
            if (overwrite) setConfirm('import')
            else importMut.mutate(value)
          }}
        >
          Import
        </Button>
        <Button
          variant="secondary"
          disabled={!single || !slug || busy}
          busy={update.isPending}
          title={single && slug ? `PUT /admin/papers/${slug}` : 'Update needs a single paper object with a slug'}
          onClick={() => {
            reset()
            setConfirm('update')
          }}
        >
          {slug ? `Update ${slug}` : 'Update'}
        </Button>
        <Checkbox checked={overwrite} onChange={setOverwrite} label="Import overwrites papers with the same slug" />
      </div>

      <ErrorAlert error={error} title="The request failed" />

      {result?.kind === 'validate' && (
        <div className="space-y-4">
          {result.items.map((it, i) => (
            <ReportView key={i} heading={<span className="font-mono">{it.slug}</span>} errors={it.report.errors} warnings={it.report.warnings} okText="Valid — no errors" />
          ))}
        </div>
      )}
      {result?.kind === 'import' && (
        <div className="space-y-4">
          <p className="text-sm text-ink-2">
            {result.items.filter((i) => i.imported).length} of {result.items.length} paper(s) imported.
          </p>
          {result.items.map((it, i) => (
            <ReportView
              key={i}
              heading={
                <span className="flex items-center gap-2">
                  <span className="font-mono">{it.slug ?? `item ${i + 1}`}</span>
                  <Badge tone={it.imported ? 'good' : 'bad'}>{it.imported ? 'Imported' : 'Not imported'}</Badge>
                </span>
              }
              errors={it.errors}
              warnings={it.warnings}
            />
          ))}
        </div>
      )}
      {result?.kind === 'update' && (
        <ReportView heading={<span className="font-mono">{result.result.slug}</span>} errors={[]} warnings={result.result.warnings} okText={`Paper "${result.result.slug}" was updated.`} />
      )}

      <details className="rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">
        <summary className="cursor-pointer font-medium text-ink">Format and labelling rules checked by the server</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Required: <code>slug</code> (lowercase letters, digits, hyphens), <code>title</code>, <code>kind</code> (typing | efficiency), <code>paperNumber</code> (1–4),{' '}
            <code>paperType</code> and <code>authenticity</code>.
          </li>
          <li>
            <code>paperType</code>: PreviousYear, OfficialSample, Model or Practice. <code>authenticity</code>: OfficialOriginal, VerifiedTranscription, ModelPaper or PracticeExercise
            (independent practice).
          </li>
          <li>A previous-year paper must be an official original or a verified transcription. A model paper must have authenticity ModelPaper — generated content is never a previous-year paper.</li>
          <li>
            Official originals and verified transcriptions must cite a <code>source</code> key from Sources. A transcription typed from a PDF is VerifiedTranscription, never OfficialOriginal.
          </li>
          <li>
            Typing papers need <code>passage.text</code>; for Hindi it must be DevLys 010 keystrokes (printable ASCII) — convert Unicode under Passages.
          </li>
          <li>
            Efficiency papers need <code>application</code> (word | excel), a <code>document</code> or <code>spreadsheet</code> template and tasks, each with at least one check. Task marks
            should add up to <code>maxMarks</code>.
          </li>
          <li>
            <code>published</code> and <code>active</code> are optional (default: published, active).
          </li>
        </ul>
      </details>

      <ConfirmModal
        open={confirm !== null}
        title={confirm === 'update' ? `Replace paper "${slug ?? ''}"?` : 'Import with overwrite?'}
        confirmLabel={confirm === 'update' ? 'Validate and update' : 'Import and overwrite'}
        danger
        busy={importMut.isPending || update.isPending}
        error={importMut.error ?? update.error}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm === 'update' && single) update.mutate(single)
          else if (confirm === 'import') importMut.mutate(value)
        }}
      >
        {confirm === 'update' ? (
          <p>The stored paper — its details, template and tasks — is replaced by this JSON. The JSON is validated first and nothing is saved if it has errors.</p>
        ) : (
          <p>Papers in this JSON whose slug already exists are replaced (details, template and tasks). Papers that fail validation are skipped.</p>
        )}
      </ConfirmModal>
    </Card>
  )
}
