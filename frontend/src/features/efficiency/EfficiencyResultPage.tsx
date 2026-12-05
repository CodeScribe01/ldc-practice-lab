import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { get, newKey, post } from '../../lib/api.ts'
import { fmtDateTime, fmtMarks } from '../../lib/format.ts'
import type { EfficiencyAttempt, EfficiencyResult } from '../../lib/types.ts'
import { AuthenticityBadge } from '../library/AuthenticityBadge.tsx'
import { lessonForAttempt } from '../learn/LessonPage.tsx'
import { Alert, Badge, Button, Card, cx, Loading, PageHeader, Tabs } from '../../ui/primitives.tsx'
import { Simulator } from './Simulator.tsx'
import { outcomeLabel, outcomeTone } from './TaskPanel.tsx'

const noop = () => undefined

export default function EfficiencyResultPage() {
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: ['efficiency-result', id], queryFn: ({ signal }) => get<EfficiencyResult>(`/efficiency-attempts/${id}/result`, signal) })
  if (q.isLoading) return <Loading label="Loading result…" />
  if (q.error || !q.data) return <Alert tone="bad">{(q.error as Error)?.message ?? 'Result not found.'}</Alert>
  return <EfficiencyResultView r={q.data} />
}

export function EfficiencyResultView({ r, compact }: { r: EfficiencyResult; compact?: boolean }) {
  const navigate = useNavigate()
  const [view, setView] = useState<'tasks' | 'work'>('tasks')
  const relaxed = r.qualifyingMarks !== r.officialQualifyingMarks
  const app = r.application === 'word' ? 'Word' : 'Excel'
  const retry = useMutation({
    mutationFn: () => post<EfficiencyAttempt>('/efficiency-attempts', { clientKey: newKey(), paperSlug: r.paper.slug, mode: r.mode === 'lesson' ? 'lesson' : 'guided' }),
    onSuccess: (a) => navigate(`/efficiency/${a.id}`),
  })
  const scaled = r.maxMarks !== 25
  const qc = useQueryClient()
  const [lessonSlug] = useState(() => (r.mode === 'lesson' ? sessionStorage.getItem(lessonForAttempt(r.attemptId)) : null))
  useEffect(() => {
    // A lesson exercise updates the lesson's progress once (score = % of the exercise's marks).
    if (!lessonSlug) return
    sessionStorage.removeItem(lessonForAttempt(r.attemptId))
    const score = r.maxMarks > 0 ? Math.round((r.marks / r.maxMarks) * 100) : 0
    void post(`/lessons/${lessonSlug}/progress`, { status: r.qualified ? 'completed' : 'started', score }).then(() => qc.invalidateQueries({ queryKey: ['lessons'] }))
  }, [lessonSlug, r, qc])

  return (
    <div className="space-y-6">
      {!compact && (
        <PageHeader
          title={`${app} result`}
          subtitle={
            <>
              {r.paper.title} · {r.mode === 'exam' ? 'Exam conditions' : r.mode === 'lesson' ? 'Lesson exercise' : 'Guided practice'} · {fmtDateTime(r.submittedAt)}
              {r.status === 'auto-submitted' && ' · submitted automatically when the time was over'}
            </>
          }
          actions={
            <>
              {r.examAttemptId && (
                <Link to={`/exam/${r.examAttemptId}/result`}>
                  <Button variant="secondary">Exam result sheet</Button>
                </Link>
              )}
              {lessonSlug && (
                <Link to={`/learn/lesson/${lessonSlug}`}>
                  <Button variant="secondary">Back to the lesson</Button>
                </Link>
              )}
              <Button variant="secondary" busy={retry.isPending} onClick={() => retry.mutate()}>
                Try this paper again
              </Button>
              <Link to={`/${r.application}`}>
                <Button>More {app} papers</Button>
              </Link>
            </>
          }
        />
      )}
      {retry.error && <Alert tone="bad">{(retry.error as Error).message}</Alert>}

      <div className="grid gap-4 md:grid-cols-[1fr_2fr]">
        <Card className={cx('border-2', r.qualified ? 'border-good/40' : 'border-bad/40')}>
          <p className="text-sm font-medium tracking-wide text-ink-3 uppercase">Marks</p>
          <p className="mt-2 text-4xl font-semibold text-ink tabular-nums">
            {fmtMarks(r.marks)} <span className="text-xl text-ink-3">/ {fmtMarks(r.maxMarks)}</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={r.qualified ? 'good' : 'bad'}>{r.qualified ? 'Qualified' : 'Not qualified'}</Badge>
            <span className="text-sm text-ink-2">
              needs {fmtMarks(r.qualifyingMarks)}
              {relaxed && ` (with your relaxation setting; general: ${fmtMarks(r.officialQualifyingMarks)})`}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <AuthenticityBadge authenticity={r.paper.authenticity} />
          </div>
          {scaled && <p className="mt-2 text-xs text-ink-3">This paper is worth {fmtMarks(r.maxMarks)} marks, so the qualifying mark is scaled from 9/25.</p>}
        </Card>
        <Card>
          <p className="text-sm font-medium tracking-wide text-ink-3 uppercase">Summary</p>
          <ul className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            {(['correct', 'partial', 'incorrect', 'voided'] as const).map((o) => (
              <li key={o} className="rounded-lg bg-surface-2 px-3 py-2">
                <span className="block text-2xl font-semibold text-ink tabular-nums">{r.tasks.filter((t) => t.outcome === o).length}</span>
                <span className="text-ink-2">{outcomeLabel[o]}</span>
              </li>
            ))}
          </ul>
          {r.issues.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-medium text-ink">Changes the questions did not ask for</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-ink-2">
                {r.issues.slice(0, 8).map((i, n) => (
                  <li key={n}>
                    <span className="font-medium">{i.blockOrArea}</span>: {i.detail}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      <Tabs
        value={view}
        onChange={setView}
        items={[
          { value: 'tasks', label: 'Marks per question' },
          { value: 'work', label: r.application === 'word' ? 'Your document' : 'Your workbook' },
        ]}
      />

      {view === 'tasks' ? (
        <ol className="space-y-2">
          {r.tasks.map((t) => (
            <li key={t.order}>
              <Card className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className={cx('text-ink', r.application === 'word' && 'font-hindi')} lang={r.application === 'word' ? 'hi' : 'en'}>
                      <span className="mr-2 font-semibold text-ink-3">{t.order}.</span>
                      {t.instruction}
                    </p>
                    {t.instructionEn && r.application === 'word' && <p className="mt-0.5 text-xs text-ink-3">{t.instructionEn}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={outcomeTone[t.outcome]}>{outcomeLabel[t.outcome]}</Badge>
                    <span className="font-semibold text-ink tabular-nums">
                      {fmtMarks(t.marksAwarded)} / {fmtMarks(t.marksPossible)}
                    </span>
                  </div>
                </div>
                {t.voidReason && <p className="mt-2 text-sm text-bad">{t.voidReason}</p>}
                {t.checks.length > 0 && (
                  <details className="mt-2" open={t.outcome !== 'correct' && !t.voidReason}>
                    <summary className="cursor-pointer text-sm text-ink-2">What was checked ({t.checks.filter((c) => c.passed).length}/{t.checks.length} passed)</summary>
                    <table className="mt-2 w-full text-left text-sm">
                      <thead className="text-xs text-ink-3">
                        <tr>
                          <th className="py-1 pr-3 font-medium">Check</th>
                          <th className="py-1 pr-3 font-medium">Expected</th>
                          <th className="py-1 pr-3 font-medium">Found</th>
                          <th className="py-1 font-medium">Result</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {t.checks.map((c, i) => (
                          <tr key={i} className="align-top">
                            <td className="py-1 pr-3 text-ink">{c.label}</td>
                            <td className="py-1 pr-3 text-ink-2">{c.expected}</td>
                            <td className="py-1 pr-3 text-ink-2">{c.actual}</td>
                            <td className={cx('py-1', c.passed ? 'text-good' : 'text-bad')}>{c.passed ? '✓' : (c.problem ?? '✗')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                )}
              </Card>
            </li>
          ))}
        </ol>
      ) : r.state ? (
        <Simulator application={r.application} initialState={r.state} onChange={noop} readOnly height="70vh" />
      ) : (
        <Alert>No saved work for this attempt.</Alert>
      )}
      <p className="text-xs text-ink-3">Marked by evaluator {r.engineVersion}. Marks are computed from the saved document model, not from a screenshot.</p>
    </div>
  )
}
