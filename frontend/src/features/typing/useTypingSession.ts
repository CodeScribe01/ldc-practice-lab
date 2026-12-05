import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, get, newKey, noteServerTime, serverNow } from '../../lib/api.ts'
import { enqueue, onOutboxResult, pendingEntry, sendNow } from '../../lib/outbox.ts'
import { isFinalStatus, type SaveResult, type TypingAttempt, type TypingResult } from '../../lib/types.ts'
import type { TypingStats } from './TypingInput.tsx'

export type Phase = 'loading' | 'running' | 'submitting' | 'queued' | 'done' | 'error'

interface DraftBody {
  text: string
  keystrokes: number
  backspaces: number
  activeSeconds: number
  seq: number
}

const SAVE_DEBOUNCE_MS = 1500
const SAVE_MAX_INTERVAL_MS = 8000
const IDLE_AFTER_MS = 5000

function submissionKey(id: string) {
  const k = `ldc.submitKey.${id}`
  let v = localStorage.getItem(k)
  if (!v) {
    v = newKey()
    localStorage.setItem(k, v)
  }
  return v
}

/**
 * State and persistence of one typing attempt.
 * - The clock is the server's: the deadline comes from the attempt's persisted start time, corrected for clock skew.
 * - Every change is saved to IndexedDB and sent to the server (debounced); unsent work is restored after a reload.
 * - Submitting is idempotent (stable submission key) and works offline (queued until the connection returns).
 */
export function useTypingSession(id: string) {
  const [attempt, setAttempt] = useState<TypingAttempt | null>(null)
  const [text, setText] = useState('')
  const [stats, setStats] = useState<TypingStats>({ keystrokes: 0, backspaces: 0 })
  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<TypingResult | null>(null)
  const [now, setNow] = useState(() => serverNow())
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'local'>('saved')

  const draftKey = `typing:${id}:draft`
  const submitKey = `typing:${id}:submit`
  const r = useRef({ text: '', stats, seq: 0, savedSeq: 0, dirty: false, active: 0, lastKeyAt: 0, lastSentAt: 0, timer: 0 as ReturnType<typeof setTimeout> | 0, attempt: null as TypingAttempt | null, phase: 'loading' as Phase })
  r.current.phase = phase

  const fetchResult = useCallback(async () => {
    const res = await get<TypingResult>(`/typing-attempts/${id}/result`)
    setResult(res)
    setPhase('done')
    return res
  }, [id])

  // ------------------------------------------------------------------ load
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const a = await get<TypingAttempt>(`/typing-attempts/${id}`)
        if (cancelled) return
        noteServerTime(a.serverNow)
        r.current.attempt = a
        setAttempt(a)
        if (isFinalStatus(a.status)) {
          await fetchResult()
          return
        }
        let body: DraftBody = { text: a.draftText, keystrokes: a.keystrokes, backspaces: a.backspaces, activeSeconds: a.activeSeconds, seq: a.seq }
        const local = await pendingEntry(draftKey)
        if (local && local.seq > a.seq) body = local.body as DraftBody // newer work that never reached the server
        r.current.text = body.text
        r.current.stats = { keystrokes: body.keystrokes, backspaces: body.backspaces }
        r.current.seq = Math.max(a.seq, body.seq)
        r.current.savedSeq = a.seq
        r.current.active = body.activeSeconds
        setText(body.text)
        setStats(r.current.stats)
        setSaveState(local && local.seq > a.seq ? 'local' : 'saved')
        if (await pendingEntry(submitKey)) setPhase('queued')
        else setPhase('running')
      } catch (e) {
        if (cancelled) return
        setError((e as Error).message)
        setPhase('error')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, draftKey, submitKey, fetchResult])

  // ------------------------------------------------------------------ saving
  const save = useCallback(() => {
    const c = r.current
    if (c.timer) clearTimeout(c.timer)
    c.timer = 0
    if (!c.dirty) return
    c.dirty = false
    c.seq += 1
    const body: DraftBody = { text: c.text, keystrokes: c.stats.keystrokes, backspaces: c.stats.backspaces, activeSeconds: Math.round(c.active * 10) / 10, seq: c.seq }
    c.lastSentAt = Date.now()
    setSaveState('saving')
    void enqueue({ key: draftKey, method: 'PUT', path: `/typing-attempts/${id}/draft`, body, seq: c.seq })
  }, [draftKey, id])

  useEffect(
    () =>
      onOutboxResult((key, ok, response, err) => {
        if (key === draftKey) {
          const res = response as SaveResult | null
          if (ok && res) {
            r.current.savedSeq = Math.max(r.current.savedSeq, res.seq)
            setSaveState('saved')
            if (!res.accepted && isFinalStatus(res.status)) void fetchResult() // time ran out on the server
          } else if (!ok) setSaveState('local')
          if (!ok && err) setError(err.message)
        } else if (key === submitKey) {
          if (ok) {
            setResult(response as TypingResult)
            setPhase('done')
          } else {
            setError(err?.message ?? 'The submission was rejected.')
            setPhase('running')
          }
        }
      }),
    [draftKey, submitKey, fetchResult],
  )

  const change = useCallback(
    (next: string, nextStats: TypingStats) => {
      const c = r.current
      if (c.phase !== 'running') return
      c.text = next
      c.stats = nextStats
      c.lastKeyAt = Date.now()
      c.dirty = true
      setText(next)
      setStats(nextStats)
      if (c.timer) clearTimeout(c.timer)
      if (Date.now() - c.lastSentAt > SAVE_MAX_INTERVAL_MS) save()
      else c.timer = setTimeout(save, SAVE_DEBOUNCE_MS)
    },
    [save],
  )

  // ------------------------------------------------------------------ submit
  const submit = useCallback(async () => {
    const c = r.current
    if (c.phase !== 'running') return
    c.phase = 'submitting' // the clock may call submit again before the next render
    if (c.timer) clearTimeout(c.timer)
    setPhase('submitting')
    setError(null)
    const body = {
      submissionKey: submissionKey(id),
      text: c.text,
      keystrokes: c.stats.keystrokes,
      backspaces: c.stats.backspaces,
      activeSeconds: Math.round(c.active * 10) / 10,
    }
    try {
      const out = await sendNow<TypingResult>({ key: submitKey, method: 'POST', path: `/typing-attempts/${id}/submit`, body, seq: c.seq + 1 })
      if (out.queued) setPhase('queued')
      else {
        setResult(out.response)
        setPhase('done')
      }
    } catch (e) {
      const err = e as ApiError
      setError(err.message)
      setPhase(err.status === 409 && /not been submitted|stops only/i.test(err.message) ? 'running' : 'error')
    }
  }, [id, submitKey])

  // ------------------------------------------------------------------ clock
  useEffect(() => {
    if (phase !== 'running') return
    const a = r.current.attempt
    const timed = !!a?.deadlineAt
    const t = setInterval(() => {
      const c = r.current
      const n = serverNow()
      setNow(n)
      if (timed && a) {
        const start = Date.parse(a.startedAt)
        c.active = Math.min(a.durationSeconds ?? Infinity, Math.max(0, (n - start) / 1000))
        if (n >= Date.parse(a.deadlineAt!)) void submit()
      } else if (Date.now() - c.lastKeyAt < IDLE_AFTER_MS && document.visibilityState === 'visible') {
        c.active += 0.25
      }
    }, 250)
    return () => clearInterval(t)
  }, [phase, submit])

  // Save on leave, warn before closing with unsent work.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && r.current.phase === 'running') save()
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (r.current.phase === 'running' && (r.current.dirty || r.current.seq > r.current.savedSeq || r.current.attempt?.deadlineAt)) {
        save()
        e.preventDefault()
      }
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('beforeunload', onBeforeUnload)
      if (r.current.phase === 'running') save()
    }
  }, [save])

  const remaining = attempt?.deadlineAt ? Math.max(0, (Date.parse(attempt.deadlineAt) - now) / 1000) : null
  return { attempt, text, stats, phase, error, setError, result, remaining, activeSeconds: r.current.active, saveState, change, submit, fetchResult }
}
