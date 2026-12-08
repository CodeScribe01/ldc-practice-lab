/**
 * The in-browser "server": same paths and rules as the API, answered from bundled content and IndexedDB
 * (jsdom has no IndexedDB, so the in-memory fallback of local/db.ts is used here; the e2e tests cover real persistence).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, get, newKey, post, put } from '../lib/api.ts'
import type {
  Dashboard,
  EfficiencyAttempt,
  EfficiencyResult,
  ExamAttempt,
  ExamResult,
  HistoryPage,
  Me,
  PaperDetail,
  PaperListItem,
  PassageListItem,
  PassageWithStats,
  SaveResult,
  TypingAttempt,
  TypingResult,
} from '../lib/types.ts'
import { backupFileName, BackupError, clearAllAttempts, exportBackup, importBackup, parseBackup, recordCounts } from './backup.ts'
import { isoWeek, missingChars, problemCode } from './analytics.ts'
import { editAllowed, preservesCommittedWords } from './typing.ts'

const T0 = new Date('2026-03-02T04:30:00Z').getTime()
let now = T0
const advance = (seconds: number) => {
  now += seconds * 1000
  vi.setSystemTime(now)
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  now = T0
  vi.setSystemTime(now)
  localStorage.clear()
  await clearAllAttempts()
})
afterEach(() => vi.useRealTimers())

const words = (text: string, n: number) => text.split(/\s+/).filter(Boolean).slice(0, n).join(' ')
const error = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as ApiError)

describe('profile (no accounts)', () => {
  it('starts with a default candidate and saves changes in localStorage', async () => {
    const me = await get<Me>('/auth/me')
    expect(me.authenticated).toBe(true)
    expect(me.displayName).toBe('Candidate')
    expect(me.profile.applyRelaxation).toBe(false)
    const updated = await put<Me>('/profile', { displayName: '  Asha  ', category: 'SC', applyRelaxation: true, theme: 'dark' })
    expect(updated.displayName).toBe('Asha')
    expect(updated.profile).toMatchObject({ category: 'SC', applyRelaxation: true, theme: 'dark' })
    expect(JSON.parse(localStorage.getItem('ldc.static.profile')!).displayName).toBe('Asha')
    expect((await put<Me>('/profile', { category: 'XYZ' })).profile.category).toBeNull()
  })
})

describe('content', () => {
  it('lists papers in the API order with filters, and never labels generated papers as previous-year papers', async () => {
    const all = await get<PaperListItem[]>('/papers')
    expect(all.length).toBeGreaterThanOrEqual(40)
    const numbers = all.map((p) => p.paperNumber)
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b))
    for (const p of all.filter((x) => x.isGenerated)) {
      expect(p.authenticity).toBe('ModelPaper')
      expect(p.paperType).toBe('Model')
      expect(p.title).toMatch(/^MODEL PAPER/)
    }
    expect(all.some((p) => p.paperType === 'PreviousYear')).toBe(false)
    const word = await get<PaperListItem[]>('/papers?kind=efficiency&application=word')
    expect(word.length).toBeGreaterThan(0)
    expect(word.every((p) => p.application === 'word')).toBe(true)
    expect((await get<PaperListItem[]>('/papers?mine=true')).every((p) => p.isGenerated)).toBe(true)
  })

  it('serves paper details, passages and 404s', async () => {
    const d = await get<PaperDetail>('/papers/model-word-01')
    expect(d.tasks.length).toBeGreaterThan(5)
    expect(d.paper.maxMarks).toBe(25)
    const t = await get<PaperDetail>('/papers/practice-en-exam-01')
    expect(t.passage?.wordCount).toBe(500)
    const hi = await get<PassageListItem[]>('/passages?language=hi')
    expect(hi.every((p) => p.language === 'hi')).toBe(true)
    expect((await error(get('/papers/no-such-paper')))?.status).toBe(404)
    expect((await error(get('/no-such-endpoint')))?.status).toBe(404)
  })

  it('hands out bundled model papers, least attempted first', async () => {
    const a = await post<{ slug: string }>('/model-papers', { kind: 'excel' })
    expect(a.slug).toBe('model-excel-01')
    await post('/efficiency-attempts', { clientKey: newKey(), paperSlug: a.slug, mode: 'guided' })
    expect((await post<{ slug: string }>('/model-papers', { kind: 'excel' })).slug).toBe('model-excel-02')
    expect((await post<{ slug: string }>('/model-papers', { kind: 'typing-hi', seed: 3 })).slug).toBe('model-typing-hi-03')
    expect((await error(post('/model-papers', { kind: 'nope' })))?.status).toBe(400)
  })
})

describe('typing attempts', () => {
  it('practice: drafts, submit, result with official marks', async () => {
    const a = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), passageSlug: 'en-beg-01', mode: 'practice' })
    expect(a.deadlineAt).toBeNull()
    const text = words(a.passage.text, 20) + ' '
    advance(30)
    const s = await put<SaveResult>(`/typing-attempts/${a.id}/draft`, { text, keystrokes: text.length, backspaces: 0, activeSeconds: 30, seq: 1 })
    expect(s.accepted).toBe(true)
    // A stale save (lower seq) never overwrites newer text.
    await put(`/typing-attempts/${a.id}/draft`, { text: 'x', keystrokes: 1, activeSeconds: 1, seq: 1 })
    expect((await get<TypingAttempt>(`/typing-attempts/${a.id}`)).draftText).toBe(text)
    const r = await post<TypingResult>(`/typing-attempts/${a.id}/submit`, { submissionKey: newKey(), text, keystrokes: text.length, activeSeconds: 30 })
    expect(r.metrics.correctWords).toBe(20)
    expect(r.official.marks).toBeCloseTo(20 * 0.05, 10)
    expect(r.metrics.netWpm).toBe(40)
    // Submitting again returns the same result (idempotent).
    expect((await post<TypingResult>(`/typing-attempts/${a.id}/submit`, { text: 'changed' })).typedText).toBe(text)
  })

  it('exam mode: no early submit, committed words are final, automatic submission after the deadline', async () => {
    const a = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), paperSlug: 'practice-en-exam-01', mode: 'exam' })
    expect(a.durationSeconds).toBe(600)
    expect(a.rules.earlySubmitAllowed).toBe(false)
    const text = words(a.passage.text, 50) + ' '
    advance(60)
    await put(`/typing-attempts/${a.id}/draft`, { text, keystrokes: text.length, activeSeconds: 60, seq: 1 })
    const rewritten = await put<SaveResult>(`/typing-attempts/${a.id}/draft`, { text: 'Changed ' + text, keystrokes: text.length + 8, activeSeconds: 61, seq: 2 })
    expect(rewritten.accepted).toBe(false)
    expect((await error(post(`/typing-attempts/${a.id}/submit`, { text })))?.status).toBe(409)
    advance(600)
    const after = await get<TypingAttempt>(`/typing-attempts/${a.id}`)
    expect(after.status).toBe('auto-submitted')
    const r = await get<TypingResult>(`/typing-attempts/${a.id}/result`)
    expect(r.metrics.correctWords).toBe(50)
    expect(r.official.marks).toBeCloseTo(2.5, 10)
  })

  it('pasted text without keystrokes earns no marks in timed modes', async () => {
    const a = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), paperSlug: 'practice-en-exam-02', mode: 'timed', durationSeconds: 60 })
    const text = words(a.passage.text, 40) + ' '
    advance(61)
    const r = await post<TypingResult>(`/typing-attempts/${a.id}/submit`, { text, keystrokes: 5, activeSeconds: 60 })
    expect(r.official.marks).toBe(0)
    expect(r.errorCounts.integrityInsufficientKeystrokes).toBe(1)
  })

  it('keeps words committed with Space', () => {
    expect(preservesCommittedWords('one two th', 'one two three')).toBe(true)
    expect(preservesCommittedWords('one two th', 'one tw')).toBe(false)
    expect(preservesCommittedWords('one', '')).toBe(true)
  })

  it('backspace setting: word, free or off; exam mode always follows the configured rule', () => {
    expect(editAllowed('free', 'one two', 'one')).toBe(true)
    expect(editAllowed('off', 'one tw', 'one two')).toBe(true)
    expect(editAllowed('off', 'one tw', 'one t')).toBe(false)
    expect(editAllowed('word', 'one tw', 'one t')).toBe(true)
    expect(editAllowed('word', 'one tw', 'on')).toBe(false)
  })

  it('stores the backspace and keyboard choices and applies them to timed tests', async () => {
    const bad = await error(post('/typing-attempts', { clientKey: newKey(), passageSlug: 'en-beg-01', mode: 'timed', backspace: 'sometimes' }))
    expect(bad?.status).toBe(400)
    expect((await error(post('/typing-attempts', { clientKey: newKey(), passageSlug: 'hi-beg-01', mode: 'timed', layout: 'qwerty' })))?.status).toBe(400)

    const en = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), passageSlug: 'en-beg-01', mode: 'timed', durationSeconds: 60, backspace: 'off', layout: 'inscript' })
    expect(en.backspace).toBe('off')
    expect(en.layout).toBeNull()
    await put(`/typing-attempts/${en.id}/draft`, { text: 'The ca', keystrokes: 6, activeSeconds: 5, seq: 1 })
    const changed = await put<SaveResult>(`/typing-attempts/${en.id}/draft`, { text: 'The c', keystrokes: 7, activeSeconds: 6, seq: 2 })
    expect(changed.accepted).toBe(false)
    expect(changed.reason).toMatch(/Backspace is off/)

    const hi = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), passageSlug: 'hi-beg-01', mode: 'practice', backspace: 'free', layout: 'krutidev' })
    expect([hi.backspace, hi.layout]).toEqual(['free', 'krutidev'])
    const hiDefault = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), passageSlug: 'hi-beg-01', mode: 'practice' })
    expect([hiDefault.backspace, hiDefault.layout]).toEqual(['word', 'devlys'])
    const learning = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), passageSlug: 'hi-beg-01', mode: 'learning', backspace: 'off' })
    expect(learning.backspace).toBe('free')

    const exam = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), paperSlug: 'practice-en-exam-01', mode: 'exam', backspace: 'free' })
    expect(exam.backspace).toBe('word')

    const text = 'The '
    const r = await post<TypingResult>(`/typing-attempts/${hi.id}/submit`, { text, keystrokes: text.length, activeSeconds: 5 })
    expect([r.backspace, r.layout, r.durationSeconds]).toEqual(['free', 'krutidev', null])
  })

  it('lists each passage with the candidate’s own attempts and best speed', async () => {
    const before = (await get<PassageWithStats[]>('/passages?language=en')).find((p) => p.slug === 'en-beg-01')!
    expect(before).toMatchObject({ attempts: 0, bestGrossWpm: null, bestAccuracy: null, lastAt: null })
    const a = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), passageSlug: 'en-beg-01', mode: 'practice' })
    const text = words(a.passage.text, 10) + ' '
    advance(30)
    await post(`/typing-attempts/${a.id}/submit`, { text, keystrokes: text.length, activeSeconds: 30 })
    const after = (await get<PassageWithStats[]>('/passages?language=en')).find((p) => p.slug === 'en-beg-01')!
    expect(after.attempts).toBe(1)
    expect(after.bestGrossWpm).toBeGreaterThan(0)
    expect(after.bestAccuracy).toBe(100)
    expect(after.lastAt).not.toBeNull()
  })

  it('shows the best marks of each paper in the library', async () => {
    const list = async () => (await get<PaperListItem[]>('/papers')).find((p) => p.slug === 'practice-en-exam-02')!
    expect((await list()).bestMarks).toBeNull()
    const a = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), paperSlug: 'practice-en-exam-02', mode: 'practice' })
    const text = words(a.passage.text, 20) + ' '
    advance(60)
    const r = await post<TypingResult>(`/typing-attempts/${a.id}/submit`, { text, keystrokes: text.length, activeSeconds: 60 })
    expect((await list())).toMatchObject({ attempts: 1, bestMarks: r.official.marks })
  })
})

describe('full examination', () => {
  it('runs all four papers in order, 10 minutes each, 100 marks in total, with confirmation and auto-confirmation', async () => {
    let exam = await post<ExamAttempt>('/exam-attempts', { clientKey: newKey() })
    expect(exam.steps.map((s) => s.paperNumber)).toEqual([1, 2, 3, 4])
    expect(exam.workflow.requirePassword).toBe(false)
    expect((await error(post(`/exam-attempts/${exam.id}/steps/1/start`)))?.status).toBe(409)

    for (const step of exam.steps) {
      const started = await post<{ attemptId: string; kind: string }>(`/exam-attempts/${exam.id}/steps/${step.index}/start`)
      if (started.kind === 'typing') {
        const a = await get<TypingAttempt>(`/typing-attempts/${started.attemptId}`)
        expect(a.mode).toBe('exam')
        expect(a.durationSeconds).toBe(600)
        const text = words(a.passage.text, 30) + ' '
        await put(`/typing-attempts/${a.id}/draft`, { text, keystrokes: text.length, activeSeconds: 100, seq: 1 })
      } else {
        const a = await get<EfficiencyAttempt>(`/efficiency-attempts/${started.attemptId}`)
        expect(a.mode).toBe('exam')
        expect(a.durationSeconds).toBe(600)
        expect((await error(post(`/efficiency-attempts/${a.id}/check`, { state: a.template })))?.status).toBe(403)
      }
      advance(600 + 21) // the clock runs out (plus the grace period)
      exam = await get<ExamAttempt>(`/exam-attempts/${exam.id}`)
      expect(exam.steps[step.index].status).toBe('awaiting-confirmation')
      if (step.index === 3) {
        advance(61) // not confirmed in time: confirmed automatically
        exam = await get<ExamAttempt>(`/exam-attempts/${exam.id}`)
        expect(exam.steps[3].autoConfirmed).toBe(true)
      } else {
        exam = await post<ExamAttempt>(`/exam-attempts/${exam.id}/steps/${step.index}/confirm`, { password: null })
        expect(exam.steps[step.index].status).toBe('confirmed')
      }
    }
    expect(exam.status).toBe('completed')
    const r = await get<ExamResult>(`/exam-attempts/${exam.id}/result`)
    expect(r.maxTotal).toBe(100)
    expect(r.rows.map((x) => x.maxMarks)).toEqual([25, 25, 25, 25])
    expect(r.rows[0].marks).toBeCloseTo(30 * 0.0625, 10)
    expect(r.rows[1].marks).toBeCloseTo(30 * 0.05, 10)
    expect(r.totalMarks).toBeCloseTo(r.rows.reduce((t, x) => t + (x.marks ?? 0), 0), 6)
    expect(r.qualifiedAll).toBe(false)

    const eff = await get<EfficiencyResult>(`/efficiency-attempts/${r.rows[2].attemptId}/result`)
    expect(eff.status).toBe('auto-submitted')
    expect(eff.maxMarks).toBe(25)

    const dash = await get<Dashboard>('/dashboard')
    expect(dash.completedMocks).toBe(1)
    expect(dash.latestMock?.maxTotal).toBe(100)
    expect(dash.papers.map((p) => p.attempts)).toEqual([1, 1, 1, 1])
    const hist = await get<HistoryPage>('/history?type=exam')
    expect(hist.total).toBe(1)
    expect(hist.items[0].type).toBe('exam')
  })
})

describe('analytics helpers', () => {
  it('groups by ISO week and finds missing characters', () => {
    expect(isoWeek('2026-01-01')).toBe('2026-W01')
    expect(isoWeek('2027-01-01')).toBe('2026-W53')
    expect(isoWeek('2024-12-30')).toBe('2025-W01')
    expect(missingChars('dsoy', 'doy')).toEqual(['s'])
    expect(problemCode('No formula: the value was typed as a value')).toBe('formula-missing')
    expect(problemCode(null)).toBe('other')
  })

  it('shows nothing invented when there are no attempts', async () => {
    const d = await get<Dashboard>('/dashboard')
    expect(d.totalPracticeSessions).toBe(0)
    expect(d.latestMock).toBeNull()
    expect(d.papers.every((p) => p.latestMarks === null && p.averagePercent === null)).toBe(true)
    expect(d.activity).toHaveLength(35)
    expect(d.activity.every((x) => x.sessions === 0)).toBe(true)
  })
})

describe('backup', () => {
  async function someData() {
    await put('/profile', { displayName: 'Ravi' })
    const a = await post<TypingAttempt>('/typing-attempts', { clientKey: newKey(), passageSlug: 'en-beg-02', mode: 'practice' })
    const text = words(a.passage.text, 10) + ' '
    await post(`/typing-attempts/${a.id}/submit`, { text, keystrokes: text.length, activeSeconds: 20 })
    await post('/efficiency-attempts', { clientKey: newKey(), paperSlug: 'model-word-02', mode: 'guided' })
  }

  it('round-trips every attempt and the profile', async () => {
    await someData()
    const file = await exportBackup()
    expect(file.typing).toHaveLength(1)
    expect(file.efficiency).toHaveLength(1)
    const text = JSON.stringify(file)
    await clearAllAttempts()
    localStorage.clear()
    expect(await recordCounts()).toEqual({ typing: 0, efficiency: 0, exams: 0 })
    await importBackup(parseBackup(text), 'replace')
    expect(await recordCounts()).toEqual({ typing: 1, efficiency: 1, exams: 0 })
    expect((await get<Me>('/auth/me')).displayName).toBe('Ravi')
    expect((await get<HistoryPage>('/history')).total).toBe(1)
    expect(backupFileName(new Date('2026-05-01T10:00:00Z'))).toBe('ldc-practice-backup-2026-05-01.json')
  })

  it('merges without losing current attempts', async () => {
    await someData()
    const text = JSON.stringify(await exportBackup())
    await post('/typing-attempts', { clientKey: newKey(), passageSlug: 'en-beg-03', mode: 'practice' })
    await importBackup(parseBackup(text), 'merge')
    expect((await recordCounts()).typing).toBe(2)
  })

  it('refuses files that are not valid backups, before changing anything', async () => {
    await someData()
    const good = await exportBackup()
    const bad = (mutate: (f: Record<string, unknown>) => void) => {
      const f = structuredClone(good) as unknown as Record<string, unknown>
      mutate(f)
      return JSON.stringify(f)
    }
    expect(() => parseBackup('{not json')).toThrow(BackupError)
    expect(() => parseBackup(bad((f) => (f.app = 'something-else')))).toThrow(/not a backup/)
    expect(() => parseBackup(bad((f) => (f.format = 99)))).toThrow(/newer version/)
    expect(() => parseBackup(bad((f) => delete f.exams))).toThrow(/exams/)
    expect(() => parseBackup(bad((f) => (f.typing = [...(f.typing as unknown[]), ...(f.typing as unknown[])])))).toThrow(/twice/)
    expect(() => parseBackup(bad((f) => ((f.efficiency as Array<Record<string, unknown>>)[0].paperSlug = 'missing-paper')))).toThrow(/not in this edition/)
    expect(await recordCounts()).toEqual({ typing: 1, efficiency: 1, exams: 0 })
  })
})

describe('api()', () => {
  it('copies request bodies and responses, like a network round trip', async () => {
    const body = { displayName: 'First' }
    const p = put<Me>('/profile', body)
    body.displayName = 'Changed'
    const me = await p
    expect(me.displayName).toBe('First')
    me.profile.category = 'ST'
    expect((await get<Me>('/auth/me')).profile.category).toBeNull()
  })

  it('honours an aborted signal', async () => {
    const c = new AbortController()
    c.abort()
    await expect(api('/dashboard', { signal: c.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
})
