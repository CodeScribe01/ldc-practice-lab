import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, get, newKey, noteServerTime, post, serverNow } from '../../lib/api.ts'
import { enqueue, onOutboxResult, pendingEntry, sendNow } from '../../lib/outbox.ts'
import { isFinalStatus, type EfficiencyAttempt, type EfficiencyCheck, type EfficiencyResult, type EfficiencyState, type SaveResult } from '../../lib/types.ts'
import type { SimulatorEvent } from './contract.ts'

export type Phase = 'loading' | 'running' | 'submitting' | 'queued' | 'done' | 'error'

interface DraftBody {
  state: EfficiencyState
  events: SimulatorEvent[]
  activeSeconds: number
  seq: number
}

const SAVE_DEBOUNCE_MS = 2000
const SAVE_MAX_INTERVAL_MS = 10000
const MAX_EVENTS = 3000

function submissionKey(id: string) {
  const k = `ldc.submitKey.${id}`
  let v = localStorage.getItem(k)
  if (!v) {
    v = newKey()
    localStorage.setItem(k, v)
  }
  return v
}

/** State and persistence of one Word/Excel attempt (see useTypingSession for the same model). */
export function useEfficiencySession(id: string) {
  const [attempt, setAttempt] = useState<EfficiencyAttempt | null>(null)
  const [initialState, setInitialState] = useState<EfficiencyState | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<EfficiencyResult | null>(null)
  const [now, setNow] = useState(() => serverNow())
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'local'>('saved')
  const [check, setCheck] = useState<EfficiencyCheck | null>(null)
  const [checking, setChecking] = useState(false)

  const draftKey = `efficiency:${id}:draft`
  const submitKey = `efficiency:${id}:submit`
  const r = useRef({
    state: null as EfficiencyState | null,
    events: [] as SimulatorEvent[],
    seq: 0,
    dirty: false,
    active: 0,
    mountedAt: Date.now(),
    lastSentAt: 0,
    lastActionAt: 0,
    timer: 0 as ReturnType<typeof setTimeout> | 0,
    attempt: null as EfficiencyAttempt | null,
    phase: 'loading' as Phase,
  })
  r.current.phase = phase

  const fetchResult = useCallback(async () => {
    const res = await get<EfficiencyResult>(`/efficiency-attempts/${id}/result`)
    setResult(res)
    setPhase('done')
    return res
  }, [id])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const a = await get<EfficiencyAttempt>(`/efficiency-attempts/${id}`)
        if (cancelled) return
        noteServerTime(a.serverNow)
        r.current.attempt = a
        setAttempt(a)
        if (isFinalStatus(a.status)) {
          await fetchResult()
          return
        }
        let body: DraftBody = { state: a.state ?? a.template, events: Array.isArray(a.events) ? (a.events as SimulatorEvent[]) : [], activeSeconds: a.activeSeconds, seq: a.seq }
        const local = await pendingEntry(draftKey)
        if (local && local.seq > a.seq) body = local.body as DraftBody
        r.current.state = body.state
        r.current.events = body.events ?? []
        r.current.seq = Math.max(a.seq, body.seq)
        r.current.active = body.activeSeconds
        setInitialState(body.state)
        setSaveState(local && local.seq > a.seq ? 'local' : 'saved')
        setPhase((await pendingEntry(submitKey)) ? 'queued' : 'running')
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

  const save = useCallback(() => {
    const c = r.current
    if (c.timer) clearTimeout(c.timer)
    c.timer = 0
    if (!c.dirty || !c.state) return
    c.dirty = false
    c.seq += 1
    c.lastSentAt = Date.now()
    setSaveState('saving')
    const body: DraftBody = { state: c.state, events: c.events, activeSeconds: Math.round(c.active), seq: c.seq }
    void enqueue({ key: draftKey, method: 'PUT', path: `/efficiency-attempts/${id}/draft`, body, seq: c.seq })
  }, [draftKey, id])

  useEffect(
    () =>
      onOutboxResult((key, ok, response, err) => {
        if (key === draftKey) {
          const res = response as SaveResult | null
          if (ok && res) {
            setSaveState('saved')
            if (!res.accepted && isFinalStatus(res.status)) void fetchResult()
          } else if (!ok) {
            setSaveState('local')
            if (err) setError(err.message)
          }
        } else if (key === submitKey) {
          if (ok) {
            setResult(response as EfficiencyResult)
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
    (state: EfficiencyState) => {
      const c = r.current
      if (c.phase !== 'running') return
      c.state = state
      c.dirty = true
      c.lastActionAt = Date.now()
      if (c.timer) clearTimeout(c.timer)
      if (Date.now() - c.lastSentAt > SAVE_MAX_INTERVAL_MS) save()
      else c.timer = setTimeout(save, SAVE_DEBOUNCE_MS)
    },
    [save],
  )

  const event = useCallback((e: SimulatorEvent) => {
    const c = r.current
    if (c.events.length < MAX_EVENTS) c.events.push(e)
  }, [])

  const submit = useCallback(async () => {
    const c = r.current
    if (c.phase !== 'running' || !c.state) return
    c.phase = 'submitting'
    if (c.timer) clearTimeout(c.timer)
    setPhase('submitting')
    setError(null)
    const body = { submissionKey: submissionKey(id), state: c.state, events: c.events, activeSeconds: Math.round(c.active) }
    try {
      const out = await sendNow<EfficiencyResult>({ key: submitKey, method: 'POST', path: `/efficiency-attempts/${id}/submit`, body, seq: c.seq + 1 })
      if (out.queued) setPhase('queued')
      else {
        setResult(out.response)
        setPhase('done')
      }
    } catch (e) {
      const err = e as ApiError
      setError(err.message)
      c.phase = 'running'
      setPhase('running')
    }
  }, [id, submitKey])

  /** Guided/lesson modes only: evaluates the current work without submitting it. */
  const runCheck = useCallback(async () => {
    const c = r.current
    if (!c.state) return
    setChecking(true)
    setError(null)
    try {
      setCheck(await post<EfficiencyCheck>(`/efficiency-attempts/${id}/check`, { state: c.state }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setChecking(false)
    }
  }, [id])

  useEffect(() => {
    if (phase !== 'running') return
    const a = r.current.attempt
    const t = setInterval(() => {
      const c = r.current
      const n = serverNow()
      setNow(n)
      if (a?.deadlineAt) {
        c.active = Math.min(a.durationSeconds ?? Infinity, Math.max(0, (n - Date.parse(a.startedAt)) / 1000))
        if (n >= Date.parse(a.deadlineAt)) void submit()
      } else if (document.visibilityState === 'visible' && Date.now() - c.lastActionAt < 60_000) {
        c.active += 1
      }
    }, 1000)
    return () => clearInterval(t)
  }, [phase, submit])

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && r.current.phase === 'running') save()
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (r.current.phase === 'running' && (r.current.dirty || r.current.attempt?.deadlineAt)) {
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
  const elapsed = (now - (r.current.mountedAt - 0)) / 1000
  return { attempt, initialState, phase, error, setError, result, remaining, elapsed, saveState, change, event, submit, check, checking, runCheck, mountedAt: r.current.mountedAt }
}
