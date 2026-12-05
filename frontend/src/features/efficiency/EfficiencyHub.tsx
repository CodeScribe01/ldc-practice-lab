import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { get, newKey, post } from '../../lib/api.ts'
import { fmtDateTime, fmtMarks } from '../../lib/format.ts'
import { usePaperSpec } from '../../lib/queries.ts'
import type { EfficiencyAttempt, EfficiencyMode, PaperListItem } from '../../lib/types.ts'
import { AuthenticityBadge, paperTypeLabel } from '../library/AuthenticityBadge.tsx'
import { Alert, Button, Card, EmptyState, Loading, PageHeader, Select } from '../../ui/primitives.tsx'

interface Resumable {
  id: string
  mode: EfficiencyMode
  application: 'word' | 'excel'
  lastSavedAt: string
  deadlineAt: string | null
  paperTitle: string
}

export function useStartEfficiency() {
  const navigate = useNavigate()
  return useMutation({
    mutationFn: (v: { paperSlug: string; mode: EfficiencyMode }) => post<EfficiencyAttempt>('/efficiency-attempts', { clientKey: newKey(), ...v }),
    onSuccess: (a) => navigate(`/efficiency/${a.id}`),
  })
}

export default function EfficiencyHub({ application }: { application: 'word' | 'excel' }) {
  const spec = usePaperSpec(application === 'word' ? 3 : 4)
  const start = useStartEfficiency()
  const navigate = useNavigate()
  const [difficulty, setDifficulty] = useState('standard')
  const papers = useQuery({ queryKey: ['papers', 'efficiency', application], queryFn: ({ signal }) => get<PaperListItem[]>(`/papers?kind=efficiency&application=${application}`, signal) })
  const resumable = useQuery({ queryKey: ['efficiency-resumable'], queryFn: ({ signal }) => get<Resumable[]>('/efficiency-attempts/resumable', signal) })
  const generate = useMutation({
    mutationFn: (mode: EfficiencyMode) => post<{ slug: string }>('/model-papers', { kind: application, difficulty }).then((p) => ({ p, mode })),
    onSuccess: ({ p, mode }) => start.mutate({ paperSlug: p.slug, mode }),
  })
  const app = application === 'word' ? 'Word 2013' : 'Excel 2013'
  const list = (papers.data ?? []).filter((p) => p.paperType !== 'Practice' || !p.slug.startsWith('lesson-'))
  const mine = (resumable.data ?? []).filter((r) => r.application === application)
  const sortKey = (p: PaperListItem) => ({ OfficialSample: 0, PreviousYear: 1, Model: 2, Practice: 3 })[p.paperType] ?? 4

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${application === 'word' ? 'Hindi efficiency' : 'English efficiency'} · ${app}${spec ? ` · Paper ${spec.number}` : ''}`}
        subtitle={
          spec ? (
            <>
              {spec.durationSeconds / 60} minutes, {spec.maxMarks} marks, {spec.qualifyingMarks} to qualify. A simulated {app} window with the ribbon commands the tasks need;
              cut, copy, paste, right click, Select All and function keys are disabled as in the examination.
            </>
          ) : undefined
        }
        actions={
          <Link to={`/learn/${application}`}>
            <Button variant="secondary">{app} lessons</Button>
          </Link>
        }
      />
      {(start.error || generate.error) && <Alert tone="bad">{((start.error ?? generate.error) as Error).message}</Alert>}

      {mine.length > 0 && (
        <Card>
          <h2 className="mb-3 font-semibold text-ink">Unfinished</h2>
          <ul className="divide-y divide-line">
            {mine.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-medium text-ink">{r.paperTitle}</p>
                  <p className="text-xs text-ink-3">
                    {r.mode} · last saved {fmtDateTime(r.lastSavedAt)}
                    {r.deadlineAt ? ` · time ends ${fmtDateTime(r.deadlineAt)}` : ''}
                  </p>
                </div>
                <Button size="sm" onClick={() => navigate(`/efficiency/${r.id}`)}>
                  Resume
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="font-semibold text-brand">Guided practice</h2>
          <p className="mt-1 text-sm text-ink-2">No time limit. Use "Check my work" at any time to see which questions are right and why the others are not.</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Select aria-label="Difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="w-40">
              <option value="standard">Standard</option>
              <option value="hard">Hard</option>
            </Select>
            <Button variant="secondary" busy={generate.isPending} onClick={() => generate.mutate('guided')}>
              New model paper
            </Button>
          </div>
        </Card>
        <Card>
          <h2 className="font-semibold text-bad">Exam conditions</h2>
          <p className="mt-1 text-sm text-ink-2">
            {spec ? spec.durationSeconds / 60 : 10} minutes on the server clock, no feedback, no early submission, automatic submission when time is over.
          </p>
          <Button className="mt-4" busy={generate.isPending} onClick={() => generate.mutate('exam')}>
            New model paper (exam)
          </Button>
        </Card>
      </div>
      <p className="-mt-3 text-xs text-ink-3">New model papers are generated by this app in the pattern of the official sample — labelled MODEL PAPER, never as previous-year papers.</p>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold text-ink">Papers</h2>
          <Link to={`/papers?kind=efficiency&application=${application}`} className="text-sm text-brand hover:underline">
            Library →
          </Link>
        </div>
        {papers.isLoading ? (
          <Loading />
        ) : list.length === 0 ? (
          <EmptyState title="No papers yet">Generate a model paper above.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {[...list]
              .sort((a, b) => sortKey(a) - sortKey(b))
              .map((p) => (
                <li key={p.slug} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link to={`/papers/${p.slug}`} className="font-medium text-ink hover:underline">
                      {p.title}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                      <AuthenticityBadge authenticity={p.authenticity} />
                      <span>{paperTypeLabel[p.paperType] ?? p.paperType}</span>
                      <span>
                        {fmtMarks(p.maxMarks)} marks · {p.durationSeconds / 60} min
                      </span>
                      {p.difficulty && <span>{p.difficulty}</span>}
                      {p.attempts > 0 && <span>attempted {p.attempts}×</span>}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => start.mutate({ paperSlug: p.slug, mode: 'guided' })}>
                      Guided
                    </Button>
                    <Button size="sm" onClick={() => start.mutate({ paperSlug: p.slug, mode: 'exam' })}>
                      Exam mode
                    </Button>
                  </div>
                </li>
              ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
