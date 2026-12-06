import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { post } from '../../lib/api.ts'
import { fmtNumber } from '../../lib/format.ts'
import { Alert, Button, Card, cx, PageHeader, Stat } from '../../ui/primitives.tsx'
import { buildDrill, drillsFor, type Drill } from './drills.ts'
import { useDevlysFont } from './devlysFont.ts'
import { FontSetup } from './FontSetup.tsx'
import { liveStates, nextChar, typedProgress } from './liveFeedback.ts'
import { passageTokens, PassageView, UnicodePreview } from './PassageView.tsx'
import { TypingInput, type TypingStats } from './TypingInput.tsx'
import { fingerHint, VisualKeyboard } from './VisualKeyboard.tsx'

/**
 * Learning mode: short drills built from real words, with an on-screen keyboard and finger hints. Drills run in the
 * browser (they are exercises, not attempts); completing one records lesson progress on the server.
 */
export default function DrillsPage() {
  const { lang } = useParams()
  const language = lang === 'en' ? 'en' : lang === 'hi' ? 'hi' : null
  if (!language) return <Navigate to="/typing/hi/drills" replace />
  return <Drills key={language} language={language} />
}

function Drills({ language }: { language: 'hi' | 'en' }) {
  const drills = useMemo(() => drillsFor(language), [language])
  const [drill, setDrill] = useState<Drill>(drills[0])
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6))
  return (
    <div className="space-y-5">
      <PageHeader
        title={`${language === 'hi' ? 'Hindi (DevLys 010)' : 'English'} typing drills`}
        subtitle="Accuracy first: look at the screen, not the keyboard, and keep your fingers on the home row. Backspace is allowed here."
        actions={
          <Link to={`/typing/${language}`}>
            <Button variant="secondary">← {language === 'hi' ? 'Hindi' : 'English'} typing</Button>
          </Link>
        }
      />
      {language === 'hi' && <FontSetup compact />}
      <div className="grid gap-5 lg:grid-cols-[16rem_1fr]">
        <nav aria-label="Drills" className="space-y-1">
          {drills.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setDrill(d)
                setSeed(Math.floor(Math.random() * 1e6))
              }}
              className={cx('block w-full rounded-lg px-3 py-2 text-left', d.id === drill.id ? 'bg-brand-soft text-brand' : 'text-ink-2 hover:bg-surface-2')}
              aria-current={d.id === drill.id}
            >
              <span className="block text-sm font-medium">{d.title}</span>
              <span className="block text-xs opacity-80">{d.description}</span>
            </button>
          ))}
        </nav>
        <DrillRunner key={`${drill.id}-${seed}`} language={language} drill={drill} seed={seed} onNext={() => setSeed(Math.floor(Math.random() * 1e6))} />
      </div>
    </div>
  )
}

function DrillRunner({ language, drill, seed, onNext }: { language: 'hi' | 'en'; drill: Drill; seed: number; onNext: () => void }) {
  const text = useMemo(() => buildDrill(language, drill.id, seed), [language, drill.id, seed])
  const words = useMemo(() => passageTokens(text).map((t) => t.word), [text])
  const font = useDevlysFont()
  const devlys = language === 'hi' && font.ready
  const [typed, setTyped] = useState('')
  const [stats, setStats] = useState<TypingStats>({ keystrokes: 0, backspaces: 0 })
  const [refusal, setRefusal] = useState<string | null>(null)
  const started = useRef<number | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const qc = useQueryClient()
  const progress = useMutation({
    mutationFn: (score: number) => post(`/lessons/${drill.lessonSlug}/progress`, { status: 'completed', score }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lessons'] }),
  })

  const live = liveStates(words, typed, language)
  const done = typedProgress(typed).committed >= words.length || (typedProgress(typed).words.length === words.length && typed.endsWith(words[words.length - 1]))
  const next = done ? null : nextChar(words, typed, language)

  useEffect(() => {
    if (done) return
    const t = setInterval(() => {
      if (started.current !== null) setElapsed((Date.now() - started.current) / 1000)
    }, 500)
    return () => clearInterval(t)
  }, [done])

  const result = useMemo(() => {
    if (!done) return null
    // Judge the last word too (it is complete even without a final space), using the official alignment.
    const correct = liveStates(words, /\s$/.test(typed) ? typed : typed + ' ', language).states.filter((st) => st === 'correct').length
    const minutes = Math.max(elapsed, 1) / 60
    return { correct, accuracy: (correct / words.length) * 100, netWpm: correct / minutes, grossWpm: typedProgress(typed).words.length / minutes }
  }, [done, typed, words, elapsed, language])

  const reported = useRef(false)
  useEffect(() => {
    if (result && drill.lessonSlug && !reported.current) {
      reported.current = true
      progress.mutate(Math.round(result.accuracy))
    }
  }, [result, drill.lessonSlug, progress])

  return (
    <div className="min-w-0 space-y-3">
      <PassageView text={text} language={language} devlysFont={devlys} currentWord={live.current} states={live.states} className="max-h-60" />
      {result ? (
        <Card>
          <h2 className="font-semibold text-ink">Drill complete</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Accuracy" value={`${fmtNumber(result.accuracy)}%`} tone={result.accuracy >= 95 ? 'good' : result.accuracy >= 85 ? 'warn' : 'bad'} />
            <Stat label="Correct words" value={`${result.correct} / ${words.length}`} />
            <Stat label="Net speed" value={`${fmtNumber(result.netWpm)} wpm`} />
            <Stat label="Backspaces" value={stats.backspaces} />
          </div>
          <p className="mt-3 text-sm text-ink-2">
            {result.accuracy >= 95 ? 'Well done — move on, or repeat to build speed.' : 'Repeat this drill slowly until you reach 95% accuracy before speeding up.'}
            {progress.isSuccess && ' Lesson progress saved.'}
          </p>
          <div className="mt-4 flex gap-2">
            <Button onClick={onNext}>New set of words</Button>
          </div>
        </Card>
      ) : (
        <>
          <div className="relative">
            <TypingInput
              value={typed}
              onChange={(v, s) => {
                if (started.current === null) started.current = Date.now()
                setTyped(v)
                setStats(s)
              }}
              stats={stats}
              language={language}
              backspaceUntilSpace={false}
              blockAltCtrl
              devlysFont={devlys}
              autoFocus
              onRefused={(m) => {
                setRefusal(m)
                setTimeout(() => setRefusal(null), 3000)
              }}
              className="h-32"
              ariaLabel="Type the drill here"
            />
            {refusal && (
              <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex justify-center" aria-live="assertive">
                <span className="rounded-lg bg-ink px-3 py-1.5 text-sm text-canvas shadow-lg">{refusal}</span>
              </div>
            )}
          </div>
          {language === 'hi' && !devlys && typed && <UnicodePreview devlys={typed} />}
          <p className="text-sm text-ink-2" aria-live="polite">
            {next === null ? 'The current word has a mistake: press Backspace to correct it.' : fingerHint(next, language)}
          </p>
          <VisualKeyboard language={language} next={next} className="overflow-x-auto" />
        </>
      )}
      {progress.error && <Alert tone="warn">Progress could not be saved: {(progress.error as Error).message}</Alert>}
    </div>
  )
}
