import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { get, newKey, post } from '../../lib/api.ts'
import { fmtDateTime, fmtMarks } from '../../lib/format.ts'
import { usePaperSpec } from '../../lib/queries.ts'
import type { PaperListItem, PassageListItem, TypingAttempt, TypingMode } from '../../lib/types.ts'
import { AuthenticityBadge } from '../library/AuthenticityBadge.tsx'
import { Alert, Button, Card, EmptyState, Loading, PageHeader, Select, Tabs } from '../../ui/primitives.tsx'
import { FontSetup } from './FontSetup.tsx'

interface Resumable {
  id: string
  mode: TypingMode
  language: 'hi' | 'en'
  passageTitle: string
  lastSavedAt: string
  deadlineAt: string | null
}

const levels = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced (exam length)' },
] as const

export function useStartTyping() {
  const navigate = useNavigate()
  return useMutation({
    mutationFn: (v: { passageSlug?: string; paperSlug?: string; mode: TypingMode; durationSeconds?: number }) =>
      post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), ...v }),
    onSuccess: (a) => navigate(`/typing/session/${a.id}`),
  })
}

export default function TypingHub() {
  const { lang } = useParams()
  const language = lang === 'en' ? 'en' : lang === 'hi' ? 'hi' : null
  if (!language) return <Navigate to="/typing/hi" replace />
  return <Hub key={language} language={language} />
}

function Hub({ language }: { language: 'hi' | 'en' }) {
  const spec = usePaperSpec(language === 'hi' ? 1 : 2)
  const start = useStartTyping()
  const navigate = useNavigate()
  const [level, setLevel] = useState<(typeof levels)[number]['value']>('beginner')
  const [duration, setDuration] = useState(300)

  const passages = useQuery({ queryKey: ['passages', language], queryFn: ({ signal }) => get<PassageListItem[]>(`/passages?language=${language}`, signal) })
  const papers = useQuery({ queryKey: ['papers', 'typing', language], queryFn: ({ signal }) => get<PaperListItem[]>(`/papers?kind=typing&language=${language}`, signal) })
  const resumable = useQuery({ queryKey: ['typing-resumable'], queryFn: ({ signal }) => get<Resumable[]>('/typing-attempts/resumable', signal) })

  const generate = useMutation({
    mutationFn: () => post<{ slug: string }>('/model-papers', { kind: language === 'hi' ? 'typing-hi' : 'typing-en' }),
    onSuccess: (p) => start.mutate({ paperSlug: p.slug, mode: 'exam' }),
  })

  const name = language === 'hi' ? 'Hindi' : 'English'
  const list = (passages.data ?? []).filter((p) => p.difficulty === level)
  const examPapers = (papers.data ?? []).filter((p) => (p.wordCount ?? 0) >= (spec?.passageWords ?? 0) * 0.9)
  const mine = (resumable.data ?? []).filter((r) => r.language === language)

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${name} typing${spec ? ` · Paper ${spec.number}` : ''}`}
        subtitle={
          spec ? (
            <>
              Official pattern: a {spec.passageWords}-word passage in {spec.durationSeconds / 60} minutes{spec.font ? `, ${spec.font} font` : ''}. Marks = correct words ×{' '}
              {spec.marksPerWord} (maximum {spec.maxMarks}); {spec.qualifyingMarks} marks needed to qualify this paper. Speed and accuracy figures are practice aids only.
            </>
          ) : undefined
        }
        actions={
          <Link to={`/typing/${language === 'hi' ? 'en' : 'hi'}`}>
            <Button variant="secondary">{language === 'hi' ? 'English typing' : 'Hindi typing'} →</Button>
          </Link>
        }
      />

      {language === 'hi' && <FontSetup compact />}
      {start.error && <Alert tone="bad">{(start.error as Error).message}</Alert>}
      {generate.error && <Alert tone="bad">{(generate.error as Error).message}</Alert>}

      {mine.length > 0 && (
        <Card>
          <h2 className="mb-3 font-semibold text-ink">Unfinished</h2>
          <ul className="divide-y divide-line">
            {mine.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-medium text-ink">{r.passageTitle}</p>
                  <p className="text-xs text-ink-3">
                    {r.mode} · last saved {fmtDateTime(r.lastSavedAt)}
                    {r.deadlineAt ? ` · time ends ${fmtDateTime(r.deadlineAt)}` : ''}
                  </p>
                </div>
                <Button size="sm" onClick={() => navigate(`/typing/session/${r.id}`)}>
                  Resume
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <ModeCard title="Learn" tone="brand" text="Key-by-key drills with an on-screen keyboard and finger hints. Free correction with Backspace.">
          <Link to={`/typing/${language}/drills`}>
            <Button variant="secondary" className="w-full">
              Open drills
            </Button>
          </Link>
        </ModeCard>
        <ModeCard title="Practice" text="Choose a passage below. Words turn green or red as you type. No time limit.">
          <a href="#passages">
            <Button variant="secondary" className="w-full">
              Choose a passage
            </Button>
          </a>
        </ModeCard>
        <ModeCard title="Timed test" tone="warn" text="A countdown and no feedback while typing. Backspace only inside the current word.">
          <div className="flex gap-2">
            <Select aria-label="Duration" value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="flex-1">
              <option value={120}>2 minutes</option>
              <option value={300}>5 minutes</option>
              <option value={600}>10 minutes</option>
            </Select>
          </div>
          <p className="mt-2 text-xs text-ink-3">Then press "Timed" on a passage below.</p>
        </ModeCard>
        <ModeCard title="Exam conditions" tone="bad" text={`Full ${spec?.passageWords ?? ''}-word paper, ${spec ? spec.durationSeconds / 60 : 10} minutes, no early submission, official marking.`}>
          <Button className="w-full" busy={generate.isPending || start.isPending} onClick={() => generate.mutate()}>
            New model paper
          </Button>
          <p className="mt-2 text-xs text-ink-3">Generated from the app's own original text — labelled MODEL PAPER, not a previous-year paper.</p>
        </ModeCard>
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-ink">Exam-length papers</h2>
          <Link to={`/papers?kind=typing&language=${language}`} className="text-sm text-brand hover:underline">
            All papers →
          </Link>
        </div>
        {papers.isLoading ? (
          <Loading />
        ) : examPapers.length === 0 ? (
          <EmptyState title="No exam-length papers yet">Generate a model paper above.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {examPapers.map((p) => (
              <li key={p.slug} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium text-ink">{p.title}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                    <AuthenticityBadge authenticity={p.authenticity} />
                    <span>{p.wordCount} words</span>
                    {p.attempts > 0 && <span>attempted {p.attempts}×</span>}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => start.mutate({ paperSlug: p.slug, mode: 'practice' })}>
                    Practice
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

      <Card>
        <div id="passages" className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-ink">Passages</h2>
          <Tabs value={level} onChange={setLevel} items={levels.map((l) => ({ value: l.value, label: l.label }))} />
        </div>
        {passages.isLoading ? (
          <Loading />
        ) : list.length === 0 ? (
          <EmptyState title="No passages at this level" />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((p) => (
              <li key={p.slug} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium text-ink" lang={language}>
                    {p.title}
                  </p>
                  <p className="text-xs text-ink-3">
                    {p.wordCount} words{p.topic ? ` · ${p.topic}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" onClick={() => start.mutate({ passageSlug: p.slug, mode: 'learning' })}>
                    Learn
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => start.mutate({ passageSlug: p.slug, mode: 'practice' })}>
                    Practice
                  </Button>
                  <Button size="sm" onClick={() => start.mutate({ passageSlug: p.slug, mode: 'timed', durationSeconds: duration })}>
                    Timed ({duration / 60} min)
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-xs text-ink-3">
        Practice passages are original text written for this app; model papers are generated from it. Neither is a previous-year RSSB paper.
        {spec && <> Qualifying mark for this paper: {fmtMarks(spec.qualifyingMarks)}.</>}
      </p>
    </div>
  )
}

function ModeCard({ title, text, tone, children }: { title: string; text: string; tone?: 'brand' | 'warn' | 'bad'; children: React.ReactNode }) {
  return (
    <Card className="flex flex-col">
      <h2 className={tone === 'bad' ? 'font-semibold text-bad' : tone === 'warn' ? 'font-semibold text-warn' : tone === 'brand' ? 'font-semibold text-brand' : 'font-semibold text-ink'}>{title}</h2>
      <p className="mt-1 mb-4 flex-1 text-sm text-ink-2">{text}</p>
      {children}
    </Card>
  )
}
