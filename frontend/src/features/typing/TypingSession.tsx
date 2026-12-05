import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtClock } from '../../lib/format.ts'
import type { TypingResult } from '../../lib/types.ts'
import { Alert, Badge, Button, cx, Loading, Modal } from '../../ui/primitives.tsx'
import { useDevlysFont } from './devlysFont.ts'
import { FontSetup, FontStatusBadge } from './FontSetup.tsx'
import { liveStates, nextChar, typedProgress } from './liveFeedback.ts'
import { passageTokens, PassageView, UnicodePreview } from './PassageView.tsx'
import { TypingInput } from './TypingInput.tsx'
import { useTypingSession } from './useTypingSession.ts'
import { fingerHint, VisualKeyboard } from './VisualKeyboard.tsx'

const modeLabel: Record<string, string> = { learning: 'Learning', practice: 'Practice', timed: 'Timed test', exam: 'Exam conditions' }

/**
 * One typing attempt, in any mode. Exam and timed modes look like the examination screen: no feedback while typing, a
 * server-time clock and automatic submission when time is over (no early submission in exam mode, as in the RSSB test).
 */
export function TypingSession({ attemptId, onFinished, heading }: { attemptId: string; onFinished: (r: TypingResult) => void; heading?: string }) {
  const s = useTypingSession(attemptId)
  const font = useDevlysFont()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [showKeyboard, setShowKeyboard] = useState(true)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const refusalTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const finished = useRef(false)

  useEffect(() => {
    if (s.phase === 'done' && s.result && !finished.current) {
      finished.current = true
      onFinished(s.result)
    }
  }, [s.phase, s.result, onFinished])

  const a = s.attempt
  const language = a?.language ?? 'en'
  const passageWords = useMemo(() => (a ? passageTokens(a.passage.text).map((t) => t.word) : []), [a])
  const mode = a?.mode ?? 'practice'
  const feedback = mode === 'practice' || mode === 'learning'
  const live = useMemo(() => (feedback ? liveStates(passageWords, s.text, language) : null), [feedback, passageWords, s.text, language])
  const progress = typedProgress(s.text)
  const next = mode === 'learning' ? nextChar(passageWords, s.text, language) : null
  const devlys = language === 'hi' && font.ready

  const refuse = (m: string) => {
    setRefusal(m)
    clearTimeout(refusalTimer.current)
    refusalTimer.current = setTimeout(() => setRefusal(null), 3500)
  }

  if (s.phase === 'loading') return <Loading label="Opening the test…" />
  if (s.phase === 'error' && !a) return <Alert tone="bad" title="This test could not be opened">{s.error}</Alert>
  if (!a) return null

  const timed = a.deadlineAt != null
  const low = s.remaining !== null && s.remaining <= 60
  const canSubmit = a.rules.earlySubmitAllowed && s.phase === 'running'

  return (
    <div className="flex min-h-full flex-col gap-3">
      {/* Title bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium tracking-wide text-ink-3 uppercase">{heading ?? (language === 'hi' ? 'Hindi typing (DevLys 010)' : 'English typing')}</p>
          <h1 className="truncate text-lg font-semibold text-ink" lang={language === 'hi' ? 'hi' : 'en'}>
            {a.passage.title}
          </h1>
        </div>
        <Badge tone={mode === 'exam' ? 'bad' : mode === 'timed' ? 'warn' : 'brand'}>{modeLabel[mode]}</Badge>
        {language === 'hi' && <FontStatusBadge />}
        <span className="text-sm text-ink-2 tabular-nums">
          {progress.words.length} / {passageWords.length} words
        </span>
        <span className={cx('text-xs', s.saveState === 'local' ? 'text-warn' : 'text-ink-3')} aria-live="polite">
          {s.saveState === 'saving' ? 'Saving…' : s.saveState === 'local' ? 'Saved on this device' : 'Saved'}
        </span>
        {timed ? (
          <div
            className={cx('rounded-lg px-3 py-1 font-mono text-2xl font-semibold tabular-nums', low ? 'bg-bad-soft text-bad' : 'bg-surface-2 text-ink')}
            role="timer"
            aria-label={`Time left ${fmtClock(s.remaining ?? 0)}`}
          >
            {fmtClock(s.remaining ?? 0)}
          </div>
        ) : (
          <div className="rounded-lg bg-surface-2 px-3 py-1 font-mono text-lg text-ink-2 tabular-nums" title="Active typing time (pauses after 5 seconds without a key)">
            {fmtClock(s.activeSeconds)}
          </div>
        )}
      </div>

      {language === 'hi' && !font.ready && font.status !== 'checking' && <FontSetup compact />}

      {s.error && s.phase !== 'error' && (
        <Alert tone="bad" className="py-2">
          {s.error}
        </Alert>
      )}

      <PassageView
        text={a.passage.text}
        language={language}
        devlysFont={devlys}
        currentWord={mode === 'exam' ? -1 : (live?.current ?? Math.min(progress.committed, passageWords.length - 1))}
        states={live?.states}
        className="h-[34vh] min-h-48"
      />

      <div className="relative">
        <TypingInput
          value={s.text}
          onChange={s.change}
          stats={s.stats}
          language={language}
          backspaceUntilSpace={mode !== 'learning' && a.rules.backspaceUntilSpaceOrEnter}
          blockAltCtrl={a.rules.blockAltAndCtrl}
          devlysFont={devlys}
          disabled={s.phase !== 'running'}
          autoFocus
          onRefused={refuse}
          className="h-[24vh] min-h-36"
        />
        <div aria-live="assertive" className="pointer-events-none absolute right-3 bottom-3 left-3 flex justify-center">
          {refusal && <span className="rounded-lg bg-ink px-3 py-1.5 text-sm text-canvas shadow-lg">{refusal}</span>}
        </div>
      </div>

      {language === 'hi' && !devlys && s.text && <UnicodePreview devlys={s.text} />}

      {mode === 'learning' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-ink-2" aria-live="polite">
              {next === null ? (progress.partial ? 'The current word has a mistake: press Backspace to correct it.' : 'Finished the passage.') : fingerHint(next, language)}
            </p>
            <Button variant="ghost" size="sm" onClick={() => setShowKeyboard((v) => !v)}>
              {showKeyboard ? 'Hide keyboard' : 'Show keyboard'}
            </Button>
          </div>
          {showKeyboard && <VisualKeyboard language={language} next={next} className="overflow-x-auto" />}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3">
        <p>
          {a.rules.backspaceUntilSpaceOrEnter && mode !== 'learning' ? 'Backspace corrects only the word you are typing. ' : ''}
          {a.rules.blockAltAndCtrl ? 'Alt, Ctrl and shortcut keys are disabled. ' : ''}
          {mode === 'exam' ? 'The test ends when the time is over; it cannot be submitted early.' : ''}
          {a.rules.relaxationApplied ? ` Qualifying mark shown with your relaxation setting: ${a.rules.qualifyingMarks}.` : ''}
        </p>
        {canSubmit && (
          <Button onClick={() => (timed && (s.remaining ?? 0) > 5 ? setConfirmSubmit(true) : void s.submit())} disabled={!s.text.trim()}>
            {timed ? 'Submit now' : 'Finish and see result'}
          </Button>
        )}
      </div>

      {s.phase === 'submitting' && <Loading label="Submitting…" />}
      {s.phase === 'queued' && (
        <Alert tone="warn" title="Saved on this device — waiting for the connection">
          Your typing is stored in this browser and will be submitted automatically as soon as the server can be reached. Keep this page open.
        </Alert>
      )}

      <Modal
        open={confirmSubmit}
        onClose={() => setConfirmSubmit(false)}
        title="Submit before the time is over?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmSubmit(false)}>
              Keep typing
            </Button>
            <Button
              onClick={() => {
                setConfirmSubmit(false)
                void s.submit()
              }}
            >
              Submit
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">
          {fmtClock(s.remaining ?? 0)} remain. Only the words typed so far will be marked. (In the real examination the test cannot be submitted early.)
        </p>
      </Modal>
    </div>
  )
}
