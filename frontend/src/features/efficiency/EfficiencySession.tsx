import { useEffect, useRef, useState } from 'react'
import { fmtClock } from '../../lib/format.ts'
import type { EfficiencyResult } from '../../lib/types.ts'
import { Alert, Badge, Button, cx, Loading, Modal } from '../../ui/primitives.tsx'
import { blockedEfficiencyKey } from './contract.ts'
import { Simulator } from './Simulator.tsx'
import { TaskPanel } from './TaskPanel.tsx'
import { useEfficiencySession } from './useEfficiencySession.ts'

const modeLabel = { guided: 'Guided practice', exam: 'Exam conditions', lesson: 'Lesson exercise' } as const

/**
 * One Word/Excel attempt. Exam mode: server-time clock, no feedback, no early submission, automatic submission when time
 * is over. All modes block the keys the RSSB directions disable (cut/copy/paste, right click, Select All, F-keys).
 */
export function EfficiencySession({ attemptId, onFinished, heading }: { attemptId: string; onFinished: (r: EfficiencyResult) => void; heading?: string }) {
  const s = useEfficiencySession(attemptId)
  const [notice, setNotice] = useState<string | null>(null)
  const [panelOpen, setPanelOpen] = useState(true)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const finished = useRef(false)

  useEffect(() => {
    if (s.phase === 'done' && s.result && !finished.current) {
      finished.current = true
      onFinished(s.result)
    }
  }, [s.phase, s.result, onFinished])

  // Official restrictions, enforced for the whole page while the paper is open.
  useEffect(() => {
    if (s.phase !== 'running') return
    const show = (m: string) => {
      setNotice(m)
      clearTimeout(noticeTimer.current)
      noticeTimer.current = setTimeout(() => setNotice(null), 3000)
    }
    const onKey = (e: KeyboardEvent) => {
      const reason = blockedEfficiencyKey(e)
      if (reason) {
        e.preventDefault()
        e.stopPropagation()
        show(reason)
      }
    }
    const onMenu = (e: MouseEvent) => {
      e.preventDefault()
      show('The right-click menu is disabled in the efficiency test.')
    }
    const onClipboard = (e: ClipboardEvent) => {
      e.preventDefault()
      show('Cut, Copy and Paste are disabled in the efficiency test.')
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('contextmenu', onMenu, true)
    window.addEventListener('copy', onClipboard, true)
    window.addEventListener('cut', onClipboard, true)
    window.addEventListener('paste', onClipboard, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('contextmenu', onMenu, true)
      window.removeEventListener('copy', onClipboard, true)
      window.removeEventListener('cut', onClipboard, true)
      window.removeEventListener('paste', onClipboard, true)
    }
  }, [s.phase])

  if (s.phase === 'loading') return <Loading label="Opening the paper…" />
  if (s.phase === 'error' && !s.attempt) return <Alert tone="bad" title="This paper could not be opened">{s.error}</Alert>
  const a = s.attempt
  if (!a || !s.initialState) return s.phase === 'done' ? <Loading label="Opening the result…" /> : null

  const exam = a.mode === 'exam'
  const low = s.remaining !== null && s.remaining <= 60
  const language = a.application === 'word' ? 'hi' : 'en'

  const clock =
    s.remaining !== null ? (
      <span className={cx('rounded px-2 py-0.5 font-mono font-semibold tabular-nums', low ? 'bg-[#fde4e1] text-[#b42318]' : 'bg-white/80 text-[#1f1f1f]')} role="timer">
        {fmtClock(s.remaining)}
      </span>
    ) : null

  return (
    <div className="flex min-h-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium tracking-wide text-ink-3 uppercase">{heading ?? (a.application === 'word' ? 'Hindi efficiency · Word 2013' : 'English efficiency · Excel 2013')}</p>
          <h1 className="truncate text-base font-semibold text-ink">{a.paper.title}</h1>
        </div>
        <Badge tone={exam ? 'bad' : 'brand'}>{modeLabel[a.mode]}</Badge>
        {a.paper.authenticity === 'ModelPaper' && <Badge tone="warn">MODEL PAPER</Badge>}
        <span className={cx('text-xs', s.saveState === 'local' ? 'text-warn' : 'text-ink-3')} aria-live="polite">
          {s.saveState === 'saving' ? 'Saving…' : s.saveState === 'local' ? 'Saved on this device' : 'Saved'}
        </span>
        {s.remaining !== null && (
          <div className={cx('rounded-lg px-3 py-1 font-mono text-2xl font-semibold tabular-nums', low ? 'bg-bad-soft text-bad' : 'bg-surface-2 text-ink')} aria-label={`Time left ${fmtClock(s.remaining)}`}>
            {fmtClock(s.remaining)}
          </div>
        )}
        <Button variant="ghost" size="sm" onClick={() => setPanelOpen((o) => !o)} aria-expanded={panelOpen}>
          {panelOpen ? 'Hide questions' : 'Show questions'}
        </Button>
        {!exam && (
          <Button variant="secondary" size="sm" busy={s.checking} onClick={() => void s.runCheck()} disabled={s.phase !== 'running'}>
            Check my work
          </Button>
        )}
        {!exam && (
          <Button size="sm" onClick={() => setConfirmSubmit(true)} disabled={s.phase !== 'running'}>
            Submit
          </Button>
        )}
      </div>

      {s.error && s.phase !== 'error' && <Alert tone="bad">{s.error}</Alert>}
      {s.phase === 'queued' && (
        <Alert tone="warn" title="Saved on this device — waiting for the connection">
          Your work is stored in this browser and will be submitted automatically as soon as the server can be reached. Keep this page open.
        </Alert>
      )}
      {s.phase === 'submitting' && <Loading label="Submitting and marking…" />}

      <div className={cx('grid min-h-0 flex-1 gap-2', panelOpen ? 'lg:grid-cols-[1fr_22rem]' : 'grid-cols-1')}>
        <div className="relative min-w-0">
          <Simulator
            application={a.application}
            initialState={s.initialState}
            onChange={s.change}
            onEvent={s.event}
            readOnly={s.phase !== 'running'}
            titleBarExtra={clock}
            height="calc(100vh - 9.5rem)"
          />
          {notice && (
            <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center" aria-live="assertive">
              <span className="rounded-lg bg-ink px-3 py-1.5 text-sm text-canvas shadow-lg">{notice}</span>
            </div>
          )}
        </div>
        {panelOpen && <TaskPanel tasks={a.tasks} check={exam ? null : s.check} language={language} className="max-h-[calc(100vh-9.5rem)]" />}
      </div>

      <p className="text-xs text-ink-3">
        Cut, Copy, Paste, right click, Select All and the function keys are disabled; Undo (Ctrl+Z) works. Formatting that a question does not ask for, or changing the text of a
        paragraph or table, cancels the marks of the questions on it.
        {!a.rules.unrequestedFormattingVerified && ' (How RSSB treats extra formatting is not published; this app applies the strict reading — configurable by the administrator.)'}
        {exam && ' The paper ends when the time is over; it cannot be submitted early.'}
      </p>

      <Modal
        open={confirmSubmit}
        onClose={() => setConfirmSubmit(false)}
        title="Submit this paper?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmSubmit(false)}>
              Continue working
            </Button>
            <Button
              onClick={() => {
                setConfirmSubmit(false)
                void s.submit()
              }}
            >
              Submit and see marks
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">Your work will be marked task by task. You cannot change it afterwards.</p>
      </Modal>
    </div>
  )
}
