import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { get, newKey, post } from '../../lib/api.ts'
import { fmtDateTime, fmtMarks } from '../../lib/format.ts'
import { useExamCycle } from '../../lib/queries.ts'
import type { ExamAttempt, ExamListItem, PaperListItem } from '../../lib/types.ts'
import { Alert, Badge, Button, Card, EmptyState, Loading, PageHeader, Select } from '../../ui/primitives.tsx'
import { useDevlysFont } from '../typing/devlysFont.ts'
import { FontSetup } from '../typing/FontSetup.tsx'

const slotKeys = { 1: 'hindiTypingPaper', 2: 'englishTypingPaper', 3: 'wordPaper', 4: 'excelPaper' } as const

export default function ExamHub() {
  const navigate = useNavigate()
  const cycle = useExamCycle()
  const font = useDevlysFont()
  const exams = useQuery({ queryKey: ['exams'], queryFn: ({ signal }) => get<ExamListItem[]>('/exam-attempts', signal) })
  const papers = useQuery({ queryKey: ['papers', 'all'], queryFn: ({ signal }) => get<PaperListItem[]>('/papers', signal) })
  const [choice, setChoice] = useState<Record<number, string>>({})
  const start = useMutation({
    mutationFn: () => {
      const body: Record<string, string> = { clientKey: newKey() }
      for (const [n, slug] of Object.entries(choice)) if (slug) body[slotKeys[Number(n) as 1 | 2 | 3 | 4]] = slug
      return post<ExamAttempt>('/exam-attempts', body)
    },
    onSuccess: (e) => navigate(`/exam/${e.id}`),
  })
  const specs = cycle.data?.config.papers.slice().sort((a, b) => a.number - b.number) ?? []
  const open = (exams.data ?? []).find((e) => e.status === 'in-progress')

  const eligible = (n: number) => {
    const spec = specs.find((s) => s.number === n)
    return (papers.data ?? []).filter(
      // Full-length papers only (same rule as local/exam.ts), so the four papers always add up to the official total.
      (p) =>
        p.paperNumber === n &&
        !!spec &&
        p.kind === spec.kind &&
        Math.abs(p.maxMarks - spec.maxMarks) < 0.001 &&
        (p.kind !== 'typing' || (p.wordCount ?? 0) >= (spec.passageWords ?? 0) * 0.9),
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Full examination simulation"
        subtitle={
          cycle.data ? (
            <>
              All four Phase-II papers in the official order, as described in the RSSB directions ({cycle.data.noticeReference}): each paper with its own{' '}
              {specs[0]?.durationSeconds ? specs[0].durationSeconds / 60 : 10}-minute clock, no pause, automatic submission, a preview and confirmation after each paper, then the
              result sheet.{' '}
              {specs.length > 0 && `Total ${specs.reduce((t, s) => t + s.maxMarks, 0)} marks.`}
            </>
          ) : undefined
        }
      />
      {start.error && <Alert tone="bad">{(start.error as Error).message}</Alert>}
      {font.status === 'missing' && <FontSetup compact />}

      {open && (
        <Alert tone="warn" title="You have an examination in progress">
          Started {fmtDateTime(open.startedAt)}. The clock of a started paper keeps running.{' '}
          <Link to={`/exam/${open.id}`} className="font-medium underline">
            Continue it
          </Link>
        </Alert>
      )}

      <Card>
        <h2 className="font-semibold text-ink">Papers for this simulation</h2>
        <p className="mt-1 text-sm text-ink-2">By default the app picks, for each paper, a full-length paper you have attempted least. You can choose specific ones. The short official sample papers (5 marks) are left out here; practise them from the Paper library.</p>
        {papers.isLoading || cycle.isLoading ? (
          <Loading />
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {specs.map((s) => (
              <label key={s.number} className="block text-sm">
                <span className="font-medium text-ink">
                  {s.number}. {s.title}
                </span>
                <span className="ml-2 text-xs text-ink-3">
                  {s.durationSeconds / 60} min · {s.maxMarks} marks · qualify {s.qualifyingMarks}
                </span>
                <Select className="mt-1" value={choice[s.number] ?? ''} onChange={(e) => setChoice((c) => ({ ...c, [s.number]: e.target.value }))}>
                  <option value="">Automatic</option>
                  {eligible(s.number).map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.title}
                      {p.authenticity === 'ModelPaper' ? ' (model paper)' : p.authenticity === 'VerifiedTranscription' ? ' (verified transcription)' : ''}
                      {p.attempts ? ` · attempted ${p.attempts}×` : ''}
                    </option>
                  ))}
                </Select>
                {eligible(s.number).length === 0 && <span className="mt-1 block text-xs text-warn">No full-length paper available — generate a model paper first.</span>}
              </label>
            ))}
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button size="lg" busy={start.isPending} onClick={() => start.mutate()} disabled={!!open}>
            Start the examination
          </Button>
          <span className="text-xs text-ink-3">Allow about 50 minutes. You will read the instructions first; the first clock starts when you begin Paper 1.</span>
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold text-ink">Your simulations</h2>
        {exams.isLoading ? (
          <Loading />
        ) : (exams.data ?? []).length === 0 ? (
          <EmptyState title="No simulations yet">Your result sheets will appear here.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-ink-3 uppercase">
                <tr>
                  <th className="py-2 pr-3 font-medium">Started</th>
                  {[1, 2, 3, 4].map((n) => (
                    <th key={n} className="py-2 pr-3 font-medium">
                      Paper {n}
                    </th>
                  ))}
                  <th className="py-2 pr-3 font-medium">Result</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(exams.data ?? []).map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-3 whitespace-nowrap text-ink-2">{fmtDateTime(e.startedAt)}</td>
                    {[1, 2, 3, 4].map((n) => {
                      const s = e.steps.find((x) => x.paperNumber === n)
                      return (
                        <td key={n} className={s?.qualified === true ? 'py-2 pr-3 text-good tabular-nums' : s?.qualified === false ? 'py-2 pr-3 text-bad tabular-nums' : 'py-2 pr-3 text-ink-3'}>
                          {s?.marks != null ? fmtMarks(s.marks) : '—'}
                        </td>
                      )
                    })}
                    <td className="py-2 pr-3">
                      {e.status === 'completed' ? <Badge tone={e.qualifiedAll ? 'good' : 'bad'}>{e.qualifiedAll ? 'Qualified in all' : 'Not qualified'}</Badge> : <Badge tone="warn">In progress</Badge>}
                    </td>
                    <td className="py-2 text-right">
                      <Link to={e.status === 'completed' ? `/exam/${e.id}/result` : `/exam/${e.id}`} className="text-brand hover:underline">
                        {e.status === 'completed' ? 'Result sheet' : 'Continue'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
