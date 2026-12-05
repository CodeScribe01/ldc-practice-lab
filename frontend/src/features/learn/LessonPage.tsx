import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { get, newKey, post } from '../../lib/api.ts'
import { useMe } from '../../lib/auth.tsx'
import type { EfficiencyAttempt, LessonDetail } from '../../lib/types.ts'
import { Alert, Badge, Button, Card, Loading, PageHeader, Tabs } from '../../ui/primitives.tsx'

/** Remembers which lesson an exercise attempt belongs to, so its result can update the lesson's progress. */
export const lessonForAttempt = (attemptId: string) => `ldc.lessonFor.${attemptId}`

export default function LessonPage() {
  const { slug = '' } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { data: me } = useMe()
  const [lang, setLang] = useState<'en' | 'hi'>(me?.authenticated && me.profile.preferredLanguage === 'hi' ? 'hi' : 'en')
  const q = useQuery({ queryKey: ['lesson', slug], queryFn: ({ signal }) => get<LessonDetail>(`/lessons/${slug}`, signal) })
  const l = q.data

  const progress = useMutation({
    mutationFn: (v: { status: 'started' | 'completed'; score?: number }) => post(`/lessons/${l!.slug}/progress`, v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lessons'] })
      void qc.invalidateQueries({ queryKey: ['lesson', slug] })
    },
  })
  const started = useRef(false)
  useEffect(() => {
    if (l && !l.progress && !started.current) {
      started.current = true
      progress.mutate({ status: 'started' })
    }
  }, [l, progress])

  const exercise = useMutation({
    mutationFn: async () => {
      const paper = await post<{ slug: string }>(`/lessons/${l!.slug}/exercise`)
      return post<EfficiencyAttempt>('/efficiency-attempts', { clientKey: newKey(), paperSlug: paper.slug, mode: 'lesson' })
    },
    onSuccess: (a) => {
      sessionStorage.setItem(lessonForAttempt(a.id), l!.slug)
      navigate(`/efficiency/${a.id}`)
    },
  })

  if (q.isLoading) return <Loading />
  if (q.error || !l) return <Alert tone="bad">{(q.error as Error)?.message ?? 'Lesson not found.'}</Alert>
  const c = l.content
  const hi = lang === 'hi'
  const steps = hi ? c.stepsHi : c.stepsEn
  const office = l.track === 'word' || l.track === 'excel'
  const typingLang = l.track === 'typing-hi' ? 'hi' : l.track === 'typing-en' ? 'en' : null

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={hi ? c.titleHi : c.titleEn}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Link to={`/learn/${l.track}`} className="text-brand hover:underline">
              {l.track === 'word' ? 'MS Word 2013' : l.track === 'excel' ? 'MS Excel 2013' : l.track === 'typing-hi' ? 'Hindi typing' : 'English typing'}
            </Link>
            <span>· Lesson {l.order}</span>
            {l.progress?.status === 'completed' && <Badge tone="good">Completed{l.progress.bestScore != null ? ` · best ${Math.round(l.progress.bestScore)}%` : ''}</Badge>}
          </span>
        }
        actions={
          <Tabs
            value={lang}
            onChange={setLang}
            items={[
              { value: 'en', label: 'English' },
              { value: 'hi', label: 'हिंदी' },
            ]}
          />
        }
      />

      <Card>
        <h2 className="text-sm font-medium tracking-wide text-ink-3 uppercase">{hi ? 'यह क्या है' : 'What it is'}</h2>
        <p className={hi ? 'mt-2 font-hindi text-lg text-ink' : 'mt-2 text-ink'} lang={lang}>
          {hi ? c.whatHi : c.whatEn}
        </p>
        {(hi ? c.ribbonHi : c.ribbonEn) && (
          <p className="mt-4 rounded-lg bg-surface-2 px-4 py-3 text-sm text-ink" lang={lang}>
            <span className="mr-2 font-semibold">{office ? (hi ? 'रिबन में:' : 'In the ribbon:') : hi ? 'कुंजियां:' : 'Keys:'}</span>
            {hi ? c.ribbonHi : c.ribbonEn}
          </p>
        )}
      </Card>

      <Card>
        <h2 className="text-sm font-medium tracking-wide text-ink-3 uppercase">{hi ? 'चरण' : 'Steps'}</h2>
        <ol className={hi ? 'mt-3 list-decimal space-y-2 pl-6 font-hindi text-base text-ink' : 'mt-3 list-decimal space-y-2 pl-6 text-ink'} lang={lang}>
          {steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
        {(hi ? c.tipHi : c.tipEn) && (
          <Alert tone="info" className="mt-4" title={hi ? 'परीक्षा के लिए सुझाव' : 'Exam tip'}>
            <span lang={lang} className={hi ? 'font-hindi' : ''}>
              {hi ? c.tipHi : c.tipEn}
            </span>
          </Alert>
        )}
        {office && (
          <p className="mt-4 text-xs text-ink-3">
            In the RSSB efficiency test, cut, copy, paste, right click, Select All (Ctrl+A) and the function keys are disabled; select with the mouse or Shift + arrow keys.
          </p>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold text-ink">Practise it</h2>
        {office && l.skillCode ? (
          <>
            <p className="mt-1 text-sm text-ink-2">A short exercise on this operation in the {l.track === 'word' ? 'Word' : 'Excel'} simulator, marked by the same rules as the examination.</p>
            <Button className="mt-3" busy={exercise.isPending} onClick={() => exercise.mutate()}>
              Start the exercise
            </Button>
            {exercise.error && <Alert tone="bad" className="mt-3">{(exercise.error as Error).message}</Alert>}
          </>
        ) : typingLang ? (
          <>
            <p className="mt-1 text-sm text-ink-2">Use the typing drills to practise this lesson; completing the matching drill marks it as done.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to={`/typing/${typingLang}/drills`}>
                <Button>Open drills</Button>
              </Link>
              <Button variant="secondary" busy={progress.isPending} onClick={() => progress.mutate({ status: 'completed' })} disabled={l.progress?.status === 'completed'}>
                {l.progress?.status === 'completed' ? 'Completed' : 'Mark as read'}
              </Button>
            </div>
          </>
        ) : null}
      </Card>

      <nav className="flex justify-between text-sm" aria-label="Lessons">
        {l.previous ? (
          <Link to={`/learn/lesson/${l.previous.slug}`} className="text-brand hover:underline">
            ← {l.previous.title}
          </Link>
        ) : (
          <span />
        )}
        {l.next && (
          <Link to={`/learn/lesson/${l.next.slug}`} className="text-brand hover:underline">
            {l.next.title} →
          </Link>
        )}
      </nav>
    </div>
  )
}
