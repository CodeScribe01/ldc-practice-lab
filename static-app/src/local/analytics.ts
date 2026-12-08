/**
 * Dashboard, analytics and history (port of the API's AnalyticsService). Everything is computed from the candidate's
 * saved attempts; nothing is estimated or invented. Days and weeks are counted in Indian Standard Time.
 */
import type { Dashboard, EfficiencyAnalytics, HistoryItem, HistoryPage, OverallAnalytics, PaperState, Recommendation, TypingAnalytics, TypingSummary } from '../lib/types.ts'
import { ms, round } from './common.ts'
import { content } from './content.ts'
import { allRecords } from './db.ts'
import type { EfficiencyRecord, TaskResultRecord } from './efficiency.ts'
import type { ExamRecord } from './exam.ts'
import { loadProfile } from './profile.ts'
import type { TypingRecord } from './typing.ts'

interface TypingRow {
  id: string
  language: 'hi' | 'en'
  mode: string
  at: string
  marks: number
  max: number
  qualifying: number
  qualified: boolean
  netWpm: number
  grossWpm: number
  accuracy: number
  correct: number
  activeSeconds: number
  operations: NonNullable<TypingRecord['result']>['operations']
  errorCounts: Record<string, number>
  passageTitle: string
  fullLength: boolean
}

interface EffRow {
  id: string
  application: 'word' | 'excel'
  mode: string
  at: string
  marks: number
  max: number
  qualifying: number
  qualified: boolean
  activeSeconds: number
  paperTitle: string
  tasks: TaskResultRecord[]
}

const byTime = <T extends { at: string }>(a: T, b: T) => ms(a.at) - ms(b.at)
const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
const takeLast = <T>(xs: T[], n: number) => xs.slice(Math.max(0, xs.length - n))

async function typingRows(language?: 'hi' | 'en'): Promise<TypingRow[]> {
  return (await allRecords<TypingRecord>('typing'))
    .filter((a) => a.result && (!language || a.language === language))
    .map((a) => {
      const r = a.result!
      return {
        id: a.id,
        language: a.language,
        mode: a.mode,
        at: a.submittedAt ?? a.startedAt,
        marks: r.marks,
        max: r.maxMarks,
        qualifying: r.qualifyingMarks,
        qualified: r.qualified,
        netWpm: r.netWpm,
        grossWpm: r.grossWpm,
        accuracy: r.accuracyPercent,
        correct: r.correctWords,
        activeSeconds: a.activeSeconds,
        operations: r.operations,
        errorCounts: r.errorCounts,
        passageTitle: a.passage.title,
        fullLength: r.passageWords >= (a.language === 'hi' ? 360 : 450),
      }
    })
    .sort(byTime)
}

async function effRows(application?: 'word' | 'excel'): Promise<EffRow[]> {
  return (await allRecords<EfficiencyRecord>('efficiency'))
    .filter((a) => a.marks !== null && a.mode !== 'lesson' && (!application || a.application === application))
    .map((a) => ({
      id: a.id,
      application: a.application,
      mode: a.mode,
      at: a.submittedAt ?? a.startedAt,
      marks: a.marks ?? 0,
      max: a.maxMarks ?? 25,
      qualifying: a.qualifyingMarks ?? 9,
      qualified: a.qualified ?? false,
      activeSeconds: a.activeSeconds,
      paperTitle: a.paperTitle,
      tasks: a.tasks,
    }))
    .sort(byTime)
}

function paperStatus(typing: TypingRow[], eff: EffRow[]): PaperState[] {
  return [...content.cycle.config.papers]
    .sort((a, b) => a.number - b.number)
    .map((spec) => {
      const rows: Array<{ marks: number; max: number; qualifying: number; qualified: boolean }> =
        spec.kind === 'typing'
          ? typing.filter((r) => r.language === spec.language && r.fullLength && (r.mode === 'exam' || r.mode === 'timed'))
          : eff.filter((r) => r.application === spec.application && r.mode === 'exam' && Math.abs(r.max - spec.maxMarks) < 0.001)
      const last = rows[rows.length - 1]
      let improvement: number | null = null
      if (rows.length >= 2) {
        const recent = takeLast(rows, Math.min(5, Math.floor(rows.length / 2) + 1))
        const earlier = takeLast(rows.slice(0, rows.length - recent.length), 5)
        if (earlier.length > 0) improvement = round(avg(recent.map((r) => r.marks)) - avg(earlier.map((r) => r.marks)), 2)
      }
      return {
        number: spec.number,
        title: spec.title,
        titleHi: spec.titleHi,
        attempts: rows.length,
        latestMarks: last ? last.marks : null,
        maxMarks: spec.maxMarks,
        qualifyingMarks: last ? last.qualifying : spec.qualifyingMarks,
        latestQualified: last ? last.qualified : null,
        averagePercent: rows.length ? round(avg(takeLast(rows, 5).map((r) => (r.marks / r.max) * 100)), 1) : null,
        improvement,
      }
    })
}

function weakest(papers: PaperState[]) {
  const notAttempted = papers.find((p) => p.attempts === 0)
  if (notAttempted) return { number: notAttempted.number, title: notAttempted.title, reason: 'Not attempted yet under exam conditions.' }
  const w = [...papers].sort((a, b) => (a.averagePercent ?? 0) - (b.averagePercent ?? 0))[0]
  return w ? { number: w.number, title: w.title, reason: `Lowest recent average (${w.averagePercent}% of maximum marks).` } : null
}

function typingSummary(rows: TypingRow[]): TypingSummary {
  if (rows.length === 0) return { attempts: 0 }
  const last5 = takeLast(rows, 5)
  const last = rows[rows.length - 1]
  return {
    attempts: rows.length,
    latestNetWpm: last.netWpm,
    latestAccuracy: last.accuracy,
    latestMarks: last.fullLength ? last.marks : null,
    averageNetWpm: round(avg(last5.map((r) => r.netWpm)), 1),
    averageAccuracy: round(avg(last5.map((r) => r.accuracy)), 1),
    bestNetWpm: Math.max(...rows.map((r) => r.netWpm)),
  }
}

const ERROR_NAMES: Record<string, string> = {
  matra: 'matra (vowel sign) errors',
  spelling: 'spelling errors',
  case: 'capital/small letter errors',
  punctuation: 'punctuation errors',
  spacing: 'spacing errors (words joined or split)',
  omission: 'skipped words',
  repeatedKeystroke: 'repeated keystrokes',
  repeatedWord: 'repeated words',
}

/** Marks shown like C#'s "0.##" format. */
const fmt = (v: number | null) => (v === null ? '' : String(round(v, 2)))

function recommendations(papers: PaperState[], typing: TypingRow[], eff: EffRow[]): Recommendation[] {
  const recs: Recommendation[] = []
  const skillNames = new Map(content.skills.map((s) => [s.code, s.name]))
  for (const p of papers) {
    const spec = content.cycle.config.papers.find((s) => s.number === p.number)!
    const target = spec.kind === 'typing' ? `/practice/${spec.language}` : `/practice/${spec.application}`
    if (p.attempts === 0) {
      recs.push({ priority: 1, title: `Attempt ${spec.title} under exam conditions`, detail: 'No full-length attempt under exam conditions yet, so your qualifying status for this paper is unknown.', link: target })
    } else if (p.latestQualified === false) {
      recs.push({
        priority: 0,
        title: `${spec.title}: below the qualifying mark`,
        detail: `Latest score ${fmt(p.latestMarks)}/${p.maxMarks} (needs ${p.qualifyingMarks}). Every paper must be passed separately.`,
        link: target,
      })
    }
  }
  for (const lang of ['hi', 'en'] as const) {
    const errors = new Map<string, number>()
    for (const row of takeLast(typing.filter((r) => r.language === lang), 5)) {
      for (const [k, v] of Object.entries(row.errorCounts)) errors.set(k, (errors.get(k) ?? 0) + v)
    }
    const top = [...errors].filter(([k]) => k !== 'extraWord').sort((a, b) => b[1] - a[1])[0]
    if (top && top[1] >= 5) {
      const [key, count] = top
      const drill =
        lang === 'hi' && key === 'matra'
          ? 'Matra drills (Hindi typing → Drills)'
          : lang === 'hi' && key === 'spelling'
            ? 'Half-letter and conjunct drills'
            : key === 'punctuation'
              ? 'Punctuation drills'
              : lang === 'en' && key === 'case'
                ? 'Capital letters (Shift) drills'
                : key === 'spacing'
                  ? 'Word-spacing accuracy drills'
                  : key === 'omission'
                    ? 'Slow, line-by-line accuracy practice (you skipped words)'
                    : 'Accuracy-first paragraph practice'
      recs.push({
        priority: 2,
        title: `${lang === 'hi' ? 'Hindi' : 'English'} typing: most frequent error is ${ERROR_NAMES[key] ?? key} (${count} in your last 5 attempts)`,
        detail: drill,
        link: `/typing/${lang}/drills`,
      })
    }
  }
  const stats = new Map<string, { attempts: number; awarded: number; possible: number }>()
  for (const t of takeLast(eff, 10).flatMap((r) => r.tasks)) {
    const s = stats.get(t.skill) ?? { attempts: 0, awarded: 0, possible: 0 }
    s.attempts++
    s.awarded += t.marksAwarded
    s.possible += t.marksPossible
    stats.set(t.skill, s)
  }
  ;[...stats]
    .map(([skill, s]) => ({ skill, attempts: s.attempts, accuracy: s.awarded / Math.max(0.01, s.possible) }))
    .filter((s) => s.attempts >= 2 && s.accuracy < 0.6)
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, 3)
    .forEach((s) =>
      recs.push({
        priority: 2,
        title: `Practise ${skillNames.get(s.skill) ?? s.skill} (${round(s.accuracy * 100, 0)}% of marks earned recently)`,
        detail: 'Open a guided practice paper and use “Check my work” on the tasks for this operation.',
        link: s.skill.startsWith('excel') ? '/excel' : '/word',
      }),
    )
  if (recs.length === 0) recs.push({ priority: 3, title: 'Take a full exam simulation', detail: 'All four papers in the official order with independent 10-minute timers.', link: '/exam' })
  return recs
}

function recentHistory(typing: TypingRow[], eff: EffRow[], exams: ExamRecord[], take: number): HistoryItem[] {
  const items: HistoryItem[] = [
    ...typing.map((r) => ({ type: 'typing' as const, id: r.id, language: r.language, mode: r.mode, title: r.passageTitle, at: r.at, marks: r.marks, max: r.max, qualified: r.qualified, netWpm: r.netWpm, accuracy: r.accuracy, fullLength: r.fullLength })),
    ...eff.map((r) => ({ type: r.application, id: r.id, language: (r.application === 'word' ? 'hi' : 'en') as 'hi' | 'en', mode: r.mode, title: r.paperTitle, at: r.at, marks: r.marks, max: r.max, qualified: r.qualified })),
    ...exams.map((e) => ({ type: 'exam' as const, id: e.id, mode: 'exam', title: 'Full exam simulation', at: e.completedAt ?? e.startedAt, status: e.status, marks: e.totalMarks, max: 100, qualified: e.qualifiedAll })),
  ]
  return items.sort((a, b) => ms(b.at!) - ms(a.at!)).slice(0, take)
}

const IST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
/** The calendar day (yyyy-MM-dd) of an instant in Indian Standard Time. */
export const istDate = (iso: string | number) => IST.format(new Date(iso))

export function isoWeek(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  const dayNum = date.getUTCDay() || 7 // Monday = 1 ... Sunday = 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum) // the Thursday of this week decides the ISO year
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((date.getTime() - yearStart) / 86400000 + 1) / 7)
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

function dailyActivity(typing: TypingRow[], eff: EffRow[], days: number) {
  const byDay = new Map<string, { sessions: number; seconds: number }>()
  for (const r of [...typing, ...eff]) {
    const d = istDate(r.at)
    const cur = byDay.get(d) ?? { sessions: 0, seconds: 0 }
    byDay.set(d, { sessions: cur.sessions + 1, seconds: cur.seconds + r.activeSeconds })
  }
  const today = istDate(Date.now())
  const [y, m, d] = today.split('-').map(Number)
  const out = []
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(Date.UTC(y, m - 1, d - i)).toISOString().slice(0, 10)
    const v = byDay.get(day)
    out.push({ date: day, sessions: v?.sessions ?? 0, minutes: round((v?.seconds ?? 0) / 60, 1) })
  }
  return out
}

function qualifyingStreak(completed: ExamRecord[]) {
  let streak = 0
  for (let i = completed.length - 1; i >= 0 && completed[i].qualifiedAll === true; i--) streak++
  return streak
}

const completedExams = (exams: ExamRecord[]) =>
  exams.filter((e) => e.status === 'completed').sort((a, b) => ms(a.completedAt ?? a.startedAt) - ms(b.completedAt ?? b.startedAt))

export async function dashboard(): Promise<Dashboard> {
  const typing = await typingRows()
  const eff = await effRows()
  const exams = await allRecords<ExamRecord>('exams')
  const completed = completedExams(exams)
  const latest = completed[completed.length - 1]
  const papers = paperStatus(typing, eff)
  const typingAll = await allRecords<TypingRecord>('typing')
  const effAll = await allRecords<EfficiencyRecord>('efficiency')
  const resume = [
    ...exams.filter((e) => e.status === 'in-progress').sort((a, b) => ms(b.startedAt) - ms(a.startedAt)).slice(0, 1)
      .map((e) => ({ id: e.id, kind: 'exam' as const, mode: 'exam', language: '', title: 'Full exam simulation', lastSavedAt: e.startedAt, deadlineAt: null })),
    ...typingAll.filter((a) => a.status === 'in-progress' && !a.examAttemptId).sort((a, b) => ms(b.lastSavedAt) - ms(a.lastSavedAt)).slice(0, 5)
      .map((a) => ({ id: a.id, kind: 'typing' as const, mode: a.mode, language: a.language, title: a.passage.title, lastSavedAt: a.lastSavedAt, deadlineAt: a.deadlineAt })),
    ...effAll.filter((a) => a.status === 'in-progress' && !a.examAttemptId && a.mode !== 'lesson').sort((a, b) => ms(b.lastSavedAt) - ms(a.lastSavedAt)).slice(0, 5)
      .map((a) => ({ id: a.id, kind: a.application, mode: a.mode, language: a.application === 'word' ? 'hi' : 'en', title: a.paperTitle, lastSavedAt: a.lastSavedAt, deadlineAt: a.deadlineAt })),
  ]
  return {
    displayName: loadProfile().displayName,
    totalPracticeSessions: typing.length + eff.length,
    completedMocks: completed.length,
    latestMock: latest
      ? {
          id: latest.id,
          completedAt: latest.completedAt!,
          totalMarks: latest.totalMarks ?? 0,
          maxTotal: content.cycle.config.papers.reduce((s, p) => s + p.maxMarks, 0),
          qualifiedAll: latest.qualifiedAll ?? false,
          papers: latest.steps.map((s) => ({ paperNumber: s.paperNumber, marks: s.marks, maxMarks: s.maxMarks, qualified: s.qualified })),
        }
      : null,
    papers,
    typing: { hindi: typingSummary(typing.filter((r) => r.language === 'hi')), english: typingSummary(typing.filter((r) => r.language === 'en')) },
    weakest: weakest(papers),
    recommendations: recommendations(papers, typing, eff),
    recent: recentHistory(typing, eff, completed, 8),
    activity: dailyActivity(typing, eff, 35),
    resume,
    qualifyingStreak: qualifyingStreak(completed),
  }
}

/** Characters of the expected word that are absent from (or out of place in) the typed word, via LCS. */
export function missingChars(expected: string, typed: string): string[] {
  const n = expected.length
  const m = typed.length
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = expected[i] === typed[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const out: string[] = []
  let a = 0
  let b = 0
  while (a < n) {
    if (b < m && expected[a] === typed[b]) {
      a++
      b++
    } else if (b < m && lcs[a][b + 1] >= lcs[a + 1][b]) b++
    else out.push(expected[a++])
  }
  return out
}

export async function typingAnalytics(language: 'hi' | 'en'): Promise<TypingAnalytics> {
  const rows = await typingRows(language)
  const mistakes = new Map<string, { expected: string; typed: string; count: number }>()
  const missed = new Map<string, number>()
  const errorTotals: Record<string, number> = {}
  const keys = new Map<string, number>()
  for (const row of rows) {
    for (const [k, v] of Object.entries(row.errorCounts)) errorTotals[k] = (errorTotals[k] ?? 0) + v
    for (const op of row.operations) {
      if (op.k === 'incorrect') {
        const key = op.x + '\u0001' + op.t
        const cur = mistakes.get(key) ?? { expected: op.x, typed: op.t, count: 0 }
        cur.count++
        mistakes.set(key, cur)
        for (const c of missingChars(op.x, op.t)) keys.set(c, (keys.get(c) ?? 0) + 1)
      } else if (op.k === 'missed') missed.set(op.x, (missed.get(op.x) ?? 0) + 1)
    }
  }
  const half = Math.min(5, Math.floor(rows.length / 2))
  const firstAvg = rows.length >= 4 ? avg(rows.slice(0, half).map((r) => r.netWpm)) : 0
  const lastAvg = rows.length >= 4 ? avg(takeLast(rows, half).map((r) => r.netWpm)) : 0
  const desc = <T>(xs: T[], v: (x: T) => number) => [...xs].sort((a, b) => v(b) - v(a))
  return {
    language,
    attempts: rows.length,
    series: rows.map((r) => ({ id: r.id, date: r.at, mode: r.mode, netWpm: r.netWpm, grossWpm: r.grossWpm, accuracy: r.accuracy, correct: r.correct, marks: r.fullLength ? r.marks : null, fullLength: r.fullLength, passageTitle: r.passageTitle })),
    errorTotals,
    frequentMistakes: desc([...mistakes.values()], (m) => m.count).slice(0, 20),
    frequentlyMissed: desc([...missed], ([, c]) => c).slice(0, 20).map(([word, count]) => ({ word, count })),
    difficultKeys: desc([...keys], ([, c]) => c).slice(0, 15).map(([key, count]) => ({ key, count })),
    improvement: rows.length >= 4 ? { earlierNetWpm: round(firstAvg, 1), recentNetWpm: round(lastAvg, 1), change: round(lastAvg - firstAvg, 1) } : null,
  }
}

/** Normalises evaluator problem text into the categories used by analytics. */
export function problemCode(problem: string | null | undefined): string {
  if (!problem) return 'other'
  const p = problem.toLowerCase()
  if (p.includes('no formula') || p.includes('typed as a value')) return 'formula-missing'
  if (p.includes('function')) return 'wrong-function'
  if (p.includes('reference')) return 'wrong-reference'
  if (p.includes('fill')) return 'fill-handle'
  if (p.includes('result') || p.includes('value')) return 'wrong-result'
  if (p.includes('part of the target') || p.includes('only') || p.includes('selection')) return 'range-selection'
  if (p.includes('not applied')) return 'not-applied'
  return 'other'
}

export async function efficiencyAnalytics(application: 'word' | 'excel'): Promise<EfficiencyAnalytics> {
  const rows = await effRows(application)
  const skills = new Map(content.skills.filter((s) => s.application === application).map((s) => [s.code, s]))
  const tasks = rows.flatMap((r) => r.tasks)
  const groups = new Map<string, TaskResultRecord[]>()
  for (const t of tasks) groups.set(t.skill, [...(groups.get(t.skill) ?? []), t])
  const bySkill = [...groups]
    .map(([skill, g]) => {
      const possible = g.reduce((s, t) => s + t.marksPossible, 0)
      const awarded = g.reduce((s, t) => s + t.marksAwarded, 0)
      const timed = g.filter((t) => t.firstActionSeconds !== null).map((t) => t.firstActionSeconds!)
      return {
        skill,
        name: skills.get(skill)?.name ?? skill,
        nameHi: skills.get(skill)?.nameHi ?? null,
        attempts: g.length,
        correct: g.filter((t) => t.outcome === 'correct').length,
        voided: g.filter((t) => t.outcome === 'voided').length,
        marksPossible: round(possible, 2),
        marksAwarded: round(awarded, 2),
        accuracy: round((100 * awarded) / Math.max(0.01, possible), 1),
        avgFirstActionSeconds: timed.length ? round(avg(timed), 1) : null,
      }
    })
    .sort((a, b) => a.accuracy - b.accuracy)
  const problems = new Map<string, number>()
  for (const t of tasks.filter((t) => t.outcome !== 'correct')) {
    if (t.outcome === 'voided') {
      const key = t.voidReason?.startsWith('Content changed') ? 'content-modified' : 'unrequested-formatting'
      problems.set(key, (problems.get(key) ?? 0) + 1)
      continue
    }
    for (const c of t.checks.filter((c) => !c.passed)) {
      const code = problemCode(c.problem)
      problems.set(code, (problems.get(code) ?? 0) + 1)
    }
  }
  return {
    application,
    attempts: rows.length,
    series: rows.map((r) => ({ id: r.id, date: r.at, mode: r.mode, marks: r.marks, max: r.max, qualified: r.qualified, paperTitle: r.paperTitle, minutes: round(r.activeSeconds / 60, 1) })),
    bySkill,
    marksLost: [...bySkill]
      .sort((a, b) => b.marksPossible - b.marksAwarded - (a.marksPossible - a.marksAwarded))
      .slice(0, 10)
      .map((s) => ({ skill: s.skill, name: s.name, lost: round(s.marksPossible - s.marksAwarded, 2) })),
    problems: [...problems].sort((a, b) => b[1] - a[1]).map(([problem, count]) => ({ problem, count })),
    averageMinutesPerPaper: rows.length ? round(avg(rows.map((r) => r.activeSeconds)) / 60, 1) : null,
  }
}

export async function overallAnalytics(): Promise<OverallAnalytics> {
  const typing = await typingRows()
  const eff = await effRows()
  const exams = completedExams(await allRecords<ExamRecord>('exams'))
  const papers = paperStatus(typing, eff)
  const specMax = (n: number) => content.cycle.config.papers.find((p) => p.number === n)?.maxMarks ?? 25
  const history = [
    ...typing.filter((r) => r.fullLength && (r.mode === 'exam' || r.mode === 'timed')).map((r) => ({ paper: r.language === 'hi' ? 1 : 2, date: r.at, marks: r.marks, max: r.max, qualified: r.qualified })),
    ...eff.map((r) => ({ paper: r.application === 'word' ? 3 : 4, date: r.at, marks: r.marks, max: r.max, qualified: r.qualified })),
  ]
  const points = [
    ...typing.map((r) => ({ at: r.at, paper: r.language === 'hi' ? 1 : 2, marks: r.marks, full: r.fullLength && (r.mode === 'exam' || r.mode === 'timed'), seconds: r.activeSeconds })),
    ...eff.map((r) => {
      const paper = r.application === 'word' ? 3 : 4
      return { at: r.at, paper, marks: r.marks, full: r.mode === 'exam' && Math.abs(r.max - specMax(paper)) < 0.001, seconds: r.activeSeconds }
    }),
  ]
  const weeks = new Map<string, typeof points>()
  for (const p of points) {
    const w = isoWeek(istDate(p.at))
    weeks.set(w, [...(weeks.get(w) ?? []), p])
  }
  const weekly = takeLast(
    [...weeks].sort(([a], [b]) => (a < b ? -1 : 1)).map(([week, g]) => ({
      week,
      sessions: g.length,
      minutes: round(g.reduce((s, x) => s + x.seconds, 0) / 60, 0),
      averageMarks: Object.fromEntries(
        [1, 2, 3, 4].map((n) => {
          const xs = g.filter((x) => x.paper === n && x.full).map((x) => x.marks)
          return [String(n), xs.length ? round(avg(xs), 2) : null]
        }),
      ),
    })),
    12,
  )
  const stats = new Map<string, { attempts: number; awarded: number; possible: number }>()
  for (const t of takeLast(eff, 10).flatMap((r) => r.tasks)) {
    const s = stats.get(t.skill) ?? { attempts: 0, awarded: 0, possible: 0 }
    s.attempts++
    s.awarded += t.marksAwarded
    s.possible += t.marksPossible
    stats.set(t.skill, s)
  }
  return {
    papers,
    history,
    mocks: exams.map((e) => ({ id: e.id, completedAt: e.completedAt!, totalMarks: e.totalMarks ?? 0, qualifiedAll: e.qualifiedAll ?? false, papers: e.steps.map((s) => ({ paperNumber: s.paperNumber, marks: s.marks, qualified: s.qualified })) })),
    qualifyingStreak: qualifyingStreak(exams),
    weakestSkills: [...stats]
      .map(([skill, s]) => ({ skill, accuracy: round((100 * s.awarded) / Math.max(0.01, s.possible), 1), attempts: s.attempts }))
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 6),
    weekly,
    recommendations: recommendations(papers, typing, eff),
  }
}

export async function history(type: string | null, page: number): Promise<HistoryPage> {
  const t = !type || type === 'all' ? null : type
  const typing = t === null || t === 'typing' ? await typingRows() : []
  const eff = t === null || t === 'word' || t === 'excel' ? await effRows(t === 'word' || t === 'excel' ? t : undefined) : []
  const exams = t === null || t === 'exam' ? await allRecords<ExamRecord>('exams') : []
  const all = recentHistory(typing, eff, exams, Number.MAX_SAFE_INTEGER)
  const pageSize = 25
  return { total: all.length, page, pageSize, items: all.slice((page - 1) * pageSize, page * pageSize) }
}
