import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { devlysToUnicode } from '../../engines/devlys/index.ts'
import { ApiError, get, noteServerTime, post, serverNow } from '../../lib/api.ts'
import { fmtClock } from '../../lib/format.ts'
import type { EfficiencyResult, ExamAttempt, ExamStep, PaperSpec, TypingResult } from '../../lib/types.ts'
import { Alert, Button, Card, cx, Field, Input, Loading } from '../../ui/primitives.tsx'
import { EfficiencySession } from '../efficiency/EfficiencySession.tsx'
import { Simulator } from '../efficiency/Simulator.tsx'
import { useDevlysFont } from '../typing/devlysFont.ts'
import { FontSetup } from '../typing/FontSetup.tsx'
import { liveStates } from '../typing/liveFeedback.ts'
import { TypingInput, type TypingStats } from '../typing/TypingInput.tsx'
import { TypingSession } from '../typing/TypingSession.tsx'
import { buildDrill } from '../typing/drills.ts'
import { passageTokens, PassageView } from '../typing/PassageView.tsx'

const noop = () => undefined

function paperHeading(spec: PaperSpec | undefined, step: ExamStep) {
  return spec ? `Paper ${step.paperNumber} of 4 · ${spec.title}${spec.titleHi ? ` · ${spec.titleHi}` : ''}` : `Paper ${step.paperNumber}`
}

/**
 * Full examination in the official order (RSSB directions S1, workflow screenshots): instructions → optional practice
 * test → for each paper: test with its own clock → preview + password confirmation → … → "files uploaded" screen.
 */
export default function ExamRunner() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['exam', id],
    queryFn: async ({ signal }) => {
      const e = await get<ExamAttempt>(`/exam-attempts/${id}`, signal)
      noteServerTime(e.serverNow)
      return e
    },
    refetchOnWindowFocus: true,
  })
  const [intro, setIntro] = useState<'terms' | 'practice' | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const exam = q.data
  const step = exam && exam.status === 'in-progress' ? exam.steps[exam.currentStep] : undefined
  const spec = step && exam ? exam.papers.find((p) => p.number === step.paperNumber) : undefined
  const notStarted = !!exam && exam.steps.every((s) => s.status === 'pending')

  useEffect(() => {
    if (notStarted && intro === null) setIntro('terms')
  }, [notStarted, intro])

  const refresh = useCallback(async () => {
    const e = await get<ExamAttempt>(`/exam-attempts/${id}`)
    noteServerTime(e.serverNow)
    qc.setQueryData(['exam', id], e)
    return e
  }, [id, qc])

  const startStep = useCallback(
    async (index: number) => {
      setStarting(true)
      setError(null)
      try {
        await post(`/exam-attempts/${id}/steps/${index}/start`)
        await refresh()
      } catch (e) {
        setError((e as ApiError).message)
      } finally {
        setStarting(false)
      }
    },
    [id, refresh],
  )

  if (q.isLoading) return <Loading label="Loading the examination…" />
  if (q.error || !exam) return <div className="p-6"><Alert tone="bad">{(q.error as Error)?.message ?? 'Examination not found.'}</Alert></div>

  if (exam.status !== 'in-progress') return <UploadedScreen exam={exam} />

  if (notStarted && intro === 'terms') return <Instructions exam={exam} onAgree={() => setIntro('practice')} />
  if (notStarted && intro === 'practice')
    return <PracticeTest seconds={exam.workflow.practiceTestSeconds} onDone={() => setIntro(null)} starting={starting} onStart={() => void startStep(0)} error={error} />

  if (!step) return <Loading />

  return (
    <div className="mx-auto flex min-h-full max-w-[1600px] flex-col gap-2 p-2 sm:p-3">
      <StepTracker exam={exam} />
      {error && <Alert tone="bad">{error}</Alert>}
      {step.status === 'pending' && <NextPaper step={step} spec={spec} starting={starting} onStart={() => void startStep(step.index)} auto={!notStarted} />}
      {step.status === 'in-progress' && step.attemptId && (
        step.kind === 'typing' ? (
          <TypingSession key={step.attemptId} attemptId={step.attemptId} heading={paperHeading(spec, step)} onFinished={(r) => {
            qc.setQueryData(['exam-preview', step.attemptId], { kind: 'typing', typing: r })
            void refresh()
          }} />
        ) : (
          <EfficiencySession key={step.attemptId} attemptId={step.attemptId} heading={paperHeading(spec, step)} onFinished={(r) => {
            qc.setQueryData(['exam-preview', step.attemptId], { kind: 'efficiency', efficiency: r })
            void refresh()
          }} />
        )
      )}
      {step.status === 'awaiting-confirmation' && <Confirmation key={step.index} exam={exam} step={step} spec={spec} onConfirmed={refresh} />}
    </div>
  )
}

function StepTracker({ exam }: { exam: ExamAttempt }) {
  return (
    <ol className="flex flex-wrap gap-1 text-xs" aria-label="Examination progress">
      {exam.steps.map((s) => {
        const spec = exam.papers.find((p) => p.number === s.paperNumber)
        const current = s.index === exam.currentStep
        return (
          <li
            key={s.index}
            aria-current={current ? 'step' : undefined}
            className={cx(
              'rounded-full border px-3 py-1',
              s.status === 'confirmed' ? 'border-good/40 bg-good-soft text-good' : current ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-3',
            )}
          >
            {s.status === 'confirmed' ? '✓ ' : ''}
            {s.paperNumber}. {spec?.title ?? s.kind}
          </li>
        )
      })}
    </ol>
  )
}

// ------------------------------------------------------------------------------------------ before the first paper

function Instructions({ exam, onAgree }: { exam: ExamAttempt; onAgree: () => void }) {
  const [agree, setAgree] = useState(false)
  const [keyOk, setKeyOk] = useState(false)
  const font = useDevlysFont()
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-8">
      <div>
        <p className="text-xs font-medium tracking-wide text-ink-3 uppercase">Full examination simulation</p>
        <h1 className="text-2xl font-semibold text-ink">Instructions</h1>
      </div>
      <Card>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-2">
          <li>
            There are four papers, taken one after another in this order:{' '}
            {exam.papers
              .slice()
              .sort((a, b) => a.number - b.number)
              .map((p) => `${p.number}. ${p.title} (${p.durationSeconds / 60} min)`)
              .join('; ')}
            .
          </li>
          <li>Each paper has its own clock. The clock cannot be paused (closing or refreshing the page does not stop it); when it reaches zero your work is submitted automatically. A paper cannot be submitted early.</li>
          <li>Typing tests: Backspace works only inside the word you are typing; Alt, Ctrl and shortcut keys do not work. Hindi is typed in DevLys 010 on the Remington-style layout.</li>
          <li>Efficiency tests: cut, copy, paste, right click, Select All and the function keys do not work; Undo (Ctrl+Z) does. Changing the text of a paragraph or table, or applying formatting that is not asked, cancels the marks of the questions on it.</li>
          <li>
            After each paper you see a preview of your work (editing is not possible) and confirm it
            {exam.workflow.requirePassword ? ' with your password' : ' (in the examination you confirm with your password; this edition has no accounts, so it asks only for the click)'}
            {exam.workflow.autoConfirmOnTimeout ? `; if you do not confirm within ${exam.workflow.confirmationSeconds} seconds it is confirmed automatically` : ''}.
            {!exam.workflow.confirmationSecondsVerified && ' (The length of this window is not published by RSSB; the screenshots show about one minute.)'}
          </li>
          <li>Each paper must be qualified separately (at least {exam.papers[0]?.qualifyingMarks} of {exam.papers[0]?.maxMarks} marks in each); marks of one paper do not make up for another.</li>
        </ol>
      </Card>
      {!font.ready && font.status !== 'checking' && <FontSetup />}
      <Card>
        <h2 className="font-semibold text-ink">Peripheral check</h2>
        <p className="mt-1 text-sm text-ink-2">Press any key on your keyboard to confirm it works.</p>
        <input
          className="mt-3 w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm"
          placeholder="Click here and press a key"
          aria-label="Keyboard check"
          onKeyDown={(e) => {
            e.preventDefault()
            setKeyOk(true)
          }}
          readOnly
        />
        {keyOk && <p className="mt-2 text-sm text-good">✓ Keyboard detected.</p>}
      </Card>
      <label className="flex items-start gap-3 text-sm text-ink">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>I have read the instructions. I understand this is a practice simulation by LDC Practice Lab, not the RSSB examination.</span>
      </label>
      <div className="flex justify-between gap-3">
        <Link to="/exam">
          <Button variant="ghost">Back</Button>
        </Link>
        <Button disabled={!agree || !keyOk} onClick={onAgree}>
          I agree — continue
        </Button>
      </div>
    </div>
  )
}

/** Optional practice test before the examination (S1 workflow step 2). Nothing is saved or marked. */
function PracticeTest({ seconds, onDone, onStart, starting, error }: { seconds: number; onDone: () => void; onStart: () => void; starting: boolean; error: string | null }) {
  const [lang, setLang] = useState<'hi' | 'en' | null>(null)
  const [typed, setTyped] = useState('')
  const [stats, setStats] = useState<TypingStats>({ keystrokes: 0, backspaces: 0 })
  const [endsAt, setEndsAt] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const font = useDevlysFont()
  const text = useMemo(() => (lang ? buildDrill(lang, 'words', 42, 40) : ''), [lang])
  const words = useMemo(() => passageTokens(text).map((t) => t.word), [text])
  useEffect(() => {
    if (!endsAt) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [endsAt])
  const left = endsAt ? Math.max(0, (endsAt - now) / 1000) : seconds
  const over = endsAt !== null && left <= 0
  const correct = over ? liveStates(words, typed + ' ', lang ?? 'en').states.filter((s) => s === 'correct').length : 0

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-8">
      <h1 className="text-2xl font-semibold text-ink">Practice test (अभ्यास परीक्षण)</h1>
      <p className="text-sm text-ink-2">An optional {Math.round(seconds / 60)}-minute typing practice to get used to the screen. It is not saved or marked.</p>
      {error && <Alert tone="bad">{error}</Alert>}
      {!lang ? (
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => setLang('hi')}>
            Practise Hindi
          </Button>
          <Button variant="secondary" onClick={() => setLang('en')}>
            Practise English
          </Button>
          <Button busy={starting} onClick={onStart}>
            Skip practice test — start Paper 1
          </Button>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <span className="text-sm text-ink-2">{lang === 'hi' ? 'Hindi (DevLys 010)' : 'English'}</span>
            <span className="rounded-lg bg-surface-2 px-3 py-1 font-mono text-xl tabular-nums">{fmtClock(left)}</span>
          </div>
          <PassageView text={text} language={lang} devlysFont={lang === 'hi' && font.ready} currentWord={-1} className="h-40" />
          <TypingInput
            value={typed}
            onChange={(v, s) => {
              if (endsAt === null) setEndsAt(Date.now() + seconds * 1000)
              setTyped(v)
              setStats(s)
            }}
            stats={stats}
            language={lang}
            backspaceUntilSpace
            blockAltCtrl
            devlysFont={lang === 'hi' && font.ready}
            disabled={over}
            autoFocus
            className="h-32"
          />
          {over && <Alert tone="info" title="Practice test over">{correct} of {words.length} words typed correctly (not saved).</Alert>}
          <div className="flex justify-between">
            <Button variant="ghost" onClick={() => { setLang(null); setTyped(''); setEndsAt(null); onDone() }}>
              Back
            </Button>
            <Button busy={starting} onClick={onStart}>
              Start Paper 1
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ between papers

function NextPaper({ step, spec, starting, onStart, auto }: { step: ExamStep; spec: PaperSpec | undefined; starting: boolean; onStart: () => void; auto: boolean }) {
  // No breaks between papers (the RSSB workflow goes straight on): the next paper starts by itself after a short notice.
  const [count, setCount] = useState(auto ? 5 : -1)
  const started = useRef(false)
  useEffect(() => {
    if (count < 0) return
    if (count === 0 && !started.current) {
      started.current = true
      onStart()
      return
    }
    const t = setTimeout(() => setCount((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [count, onStart])
  return (
    <Card className="mx-auto mt-10 max-w-xl text-center">
      <p className="text-sm text-ink-3">Next</p>
      <h1 className="mt-1 text-xl font-semibold text-ink">{paperHeading(spec, step)}</h1>
      <p className="mt-2 text-sm text-ink-2">{spec ? `${spec.durationSeconds / 60} minutes · ${spec.maxMarks} marks · qualifying ${spec.qualifyingMarks}` : ''}</p>
      {count > 0 && <p className="mt-4 text-sm text-ink-2">Starts in {count} s…</p>}
      <Button className="mt-5" size="lg" busy={starting} onClick={() => { started.current = true; onStart() }}>
        Start now
      </Button>
    </Card>
  )
}

interface Preview {
  kind: 'typing' | 'efficiency'
  typing?: TypingResult
  efficiency?: EfficiencyResult
}

function Confirmation({ exam, step, spec, onConfirmed }: { exam: ExamAttempt; step: ExamStep; spec: PaperSpec | undefined; onConfirmed: () => Promise<ExamAttempt> }) {
  const font = useDevlysFont()
  const preview = useQuery({
    queryKey: ['exam-preview', step.attemptId],
    queryFn: async (): Promise<Preview> =>
      step.kind === 'typing'
        ? { kind: 'typing', typing: await get<TypingResult>(`/typing-attempts/${step.attemptId}/result`) }
        : { kind: 'efficiency', efficiency: await get<EfficiencyResult>(`/efficiency-attempts/${step.attemptId}/result`) },
    staleTime: Infinity,
  })
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(serverNow())
  const deadline = step.confirmationDeadline ? Date.parse(step.confirmationDeadline) : null
  const left = deadline ? Math.max(0, (deadline - now) / 1000) : null
  const polled = useRef(false)

  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), 500)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    // When the window closes the server confirms automatically (if configured); ask it for the new state.
    if (left === 0 && exam.workflow.autoConfirmOnTimeout && !polled.current) {
      polled.current = true
      void onConfirmed()
    }
  }, [left, exam.workflow.autoConfirmOnTimeout, onConfirmed])

  const confirm = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await post(`/exam-attempts/${exam.id}/steps/${step.index}/confirm`, { password: exam.workflow.requirePassword ? password : null })
      await onConfirmed()
    } catch (err) {
      setError((err as ApiError).message)
      setBusy(false)
    }
  }

  const typed = preview.data?.typing?.typedText ?? ''
  const hindi = step.language === 'hi'
  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_22rem]">
      <Card className="min-w-0">
        <p className="text-xs font-medium tracking-wide text-ink-3 uppercase">{paperHeading(spec, step)}</p>
        <h1 className="mt-1 text-lg font-semibold text-ink">
          {step.kind === 'typing' ? `${hindi ? 'Hindi' : 'English'} typed content preview` : `${hindi ? 'Hindi' : 'English'} efficiency test — confirmation`}
        </h1>
        <p className="text-sm text-warn">Here editing is not permitted.</p>
        <div className="mt-3">
          {preview.isLoading ? (
            <Loading />
          ) : step.kind === 'typing' ? (
            <div
              className={cx('max-h-[60vh] overflow-y-auto rounded-lg border border-line bg-white p-4 whitespace-pre-wrap text-[#111]', hindi && font.ready ? 'font-devlys text-2xl' : hindi ? 'font-hindi text-xl' : 'text-lg')}
              style={!hindi ? { fontFamily: 'Calibri, Carlito, sans-serif' } : undefined}
            >
              {hindi && !font.ready ? devlysToUnicode(typed) : typed || <span className="text-ink-3">(nothing typed)</span>}
            </div>
          ) : preview.data?.efficiency?.state ? (
            <Simulator application={step.application === 'word' ? 'word' : 'excel'} initialState={preview.data.efficiency.state} onChange={noop} readOnly height="60vh" />
          ) : (
            <Alert>No saved work.</Alert>
          )}
        </div>
      </Card>
      <Card className="h-fit">
        <h2 className="font-semibold text-ink">Confirmation</h2>
        {left !== null && (
          <p className="mt-2 text-sm text-ink-2">
            Time left to confirm: <span className="font-mono font-semibold text-ink tabular-nums">{fmtClock(left)}</span>
          </p>
        )}
        <form onSubmit={confirm} className="mt-4 space-y-3">
          {exam.workflow.requirePassword && (
            <Field label="Please enter your password and confirm your work">
              {(id) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />}
            </Field>
          )}
          {error && <Alert tone="bad">{error}</Alert>}
          <Button type="submit" className="w-full" busy={busy} disabled={exam.workflow.requirePassword && !password}>
            Confirm
          </Button>
        </form>
        {exam.workflow.autoConfirmOnTimeout && <p className="mt-3 text-xs text-ink-3">If you do not confirm in time, your work is confirmed automatically{exam.workflow.autoConfirmVerified ? '' : ' (app setting; not stated by RSSB)'}.</p>}
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------------------------------ after the last paper

function UploadedScreen({ exam }: { exam: ExamAttempt }) {
  const navigate = useNavigate()
  return (
    <div className="mx-auto max-w-xl p-6 sm:p-10">
      <Card className="text-center">
        <p className="text-4xl" aria-hidden="true">
          ✓
        </p>
        <h1 className="mt-2 text-xl font-semibold text-ink">Your files uploaded successfully</h1>
        <ul className="mx-auto mt-5 max-w-sm space-y-2 text-left text-sm">
          {exam.steps.map((s) => {
            const spec = exam.papers.find((p) => p.number === s.paperNumber)
            return (
              <li key={s.index} className="flex items-center gap-2">
                <span className={s.status === 'confirmed' ? 'text-good' : 'text-ink-3'}>{s.status === 'confirmed' ? '✓' : '–'}</span>
                <span className="text-ink">{spec?.title ?? `Paper ${s.paperNumber}`}</span>
                {s.autoConfirmed && <span className="text-xs text-ink-3">(confirmed automatically)</span>}
              </li>
            )
          })}
        </ul>
        <Button className="mt-6" onClick={() => navigate(`/exam/${exam.id}/result`)}>
          View result sheet
        </Button>
      </Card>
    </div>
  )
}
