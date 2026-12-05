import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { get, post } from '../../lib/api.ts'
import { fmtMarks } from '../../lib/format.ts'
import type { EfficiencyCheck, TaskEvaluation } from '../../lib/types.ts'
import { Alert, Badge, Button, Card, Field, Loading } from '../../ui/primitives.tsx'
import { parseJson, pretty, qk, readFileText } from './adminLib.ts'
import type { PaperJson } from './adminTypes.ts'
import { ErrorAlert, TextArea } from './components.tsx'

const outcomeTone = (o: TaskEvaluation['outcome']) => (o === 'correct' ? 'good' : o === 'partial' ? 'warn' : o === 'voided' ? 'bad' : 'neutral')

/** Runs the server evaluator on a state pasted by the administrator (default: the paper's own untouched template). */
export function PreviewEvaluation({ slug, onClose }: { slug: string; onClose: () => void }) {
  const paper = useQuery({
    queryKey: qk.paperJson(slug),
    queryFn: ({ signal }) => get<PaperJson>(`/admin/papers/${encodeURIComponent(slug)}`, signal),
    staleTime: 0,
  })
  const template = paper.data ? (paper.data.application === 'word' ? paper.data.document : paper.data.spreadsheet) : undefined
  const templateText = useMemo(() => (template === undefined ? '' : pretty(template)), [template])
  const [edited, setEdited] = useState<string | null>(null)
  const text = edited ?? templateText
  const parsed = useMemo(() => parseJson(text), [text])
  const untouched = edited === null || edited === templateText

  const evaluate = useMutation({
    mutationFn: (v: { state: unknown; untouched: boolean }) => post<EfficiencyCheck>(`/admin/papers/${encodeURIComponent(slug)}/preview-evaluate`, { state: v.state }),
  })
  const r = evaluate.data
  const evaluatedUntouched = evaluate.variables?.untouched === true

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Preview evaluation</h2>
          <p className="text-sm text-ink-2">
            <span className="font-mono">{slug}</span>
            {paper.data?.title ? ` — ${paper.data.title}` : ''}
          </p>
          <p className="mt-1 max-w-3xl text-sm text-ink-2">
            Runs the rubric on a {paper.data?.application === 'excel' ? 'workbook' : 'document'} state without saving anything. Start with the untouched template: a sound rubric awards 0 marks
            for it. Then paste a state exported from a practice attempt (or edit this one) to check the marks for a correct answer.
          </p>
        </div>
        <Button variant="ghost" onClick={onClose}>
          Close preview
        </Button>
      </div>

      {paper.isPending && <Loading label="Loading the paper template…" />}
      <ErrorAlert error={paper.error} title="The paper could not be loaded" />

      {paper.data && (
        <>
          <Field label="State JSON" hint={untouched ? 'This is the paper’s own template, untouched.' : 'Edited state.'}>
            {(id) => <TextArea id={id} mono rows={14} value={text} onChange={(e) => setEdited(e.target.value)} />}
          </Field>
          <p className="text-xs" aria-live="polite">
            {parsed.ok ? <span className="text-good">Valid JSON</span> : <span className="text-bad">{parsed.error}</span>}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={!parsed.ok} busy={evaluate.isPending} onClick={() => parsed.ok && evaluate.mutate({ state: parsed.value, untouched })}>
              Evaluate
            </Button>
            <Button variant="secondary" disabled={untouched} onClick={() => setEdited(null)}>
              Reset to template
            </Button>
            <label className="inline-flex h-10 cursor-pointer items-center rounded-lg px-4 text-sm font-medium text-ink-2 hover:bg-surface-2 hover:text-ink focus-within:ring-2 focus-within:ring-brand/30">
              Load state file…
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void readFileText(f).then(setEdited)
                }}
              />
            </label>
          </div>
        </>
      )}

      <ErrorAlert error={evaluate.error} title="Evaluation failed" />

      {r && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-2xl font-semibold text-ink tabular-nums">
              {fmtMarks(r.marks)} <span className="text-base font-normal text-ink-3">/ {fmtMarks(r.maxMarks)}</span>
            </p>
            {evaluatedUntouched && (
              <Badge tone={r.marks === 0 ? 'good' : 'bad'}>{r.marks === 0 ? 'Untouched template scores 0' : 'Untouched template earns marks — check the rubric'}</Badge>
            )}
          </div>
          {r.issues.length > 0 && (
            <Alert tone="warn" title="Integrity issues (changed pre-typed content)">
              <ul className="list-disc space-y-0.5 pl-5">
                {r.issues.map((i, k) => (
                  <li key={k}>
                    <span className="font-medium">{i.blockOrArea}</span> — {i.kind}: {i.detail}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <ol className="space-y-3">
            {r.tasks.map((t) => (
              <li key={`${t.order}-${t.code}`} className="rounded-lg border border-line p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">
                      {t.order}. <span lang={/[ऀ-ॿ]/.test(t.instruction ?? '') ? 'hi' : undefined}>{t.instruction ?? `Task ${t.code}`}</span>
                    </p>
                    <p className="font-mono text-xs text-ink-3">{t.skill}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={outcomeTone(t.outcome)}>{t.outcome}</Badge>
                    <span className="text-sm font-semibold text-ink tabular-nums">
                      {fmtMarks(t.marksAwarded)} / {fmtMarks(t.marksPossible)}
                    </span>
                  </div>
                </div>
                {t.voidReason && <p className="mt-1 text-xs text-bad">Voided: {t.voidReason}</p>}
                {t.checks.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs">
                    {t.checks.map((c, k) => (
                      <li key={k} className="grid gap-x-3 gap-y-0.5 rounded bg-surface-2 px-2 py-1.5 sm:grid-cols-[auto_1fr]">
                        <span className={c.passed ? 'font-semibold text-good' : 'font-semibold text-bad'}>{c.passed ? 'Pass' : 'Fail'}</span>
                        <span className="text-ink">
                          {c.label}
                          <span className="block text-ink-3">
                            Expected: {c.expected} · Actual: {c.actual}
                          </span>
                          {c.problem && <span className="block text-warn">{c.problem}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  )
}
