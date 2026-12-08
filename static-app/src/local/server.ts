/**
 * The in-browser replacement for the ASP.NET Core API: the same paths, request bodies and response shapes, answered
 * from the bundled content and the candidate's records in IndexedDB. lib/api.ts sends every request here.
 */
import type { PaperDetail, PaperListItem, PassageWithStats } from '../lib/types.ts'
import * as analytics from './analytics.ts'
import { fail } from './common.ts'
import { content, type Paper } from './content.ts'
import { allRecords, requestPersistence } from './db.ts'
import * as eff from './efficiency.ts'
import type { EfficiencyRecord } from './efficiency.ts'
import * as exam from './exam.ts'
import { loadProfile, toMe, updateProfile } from './profile.ts'
import * as typing from './typing.ts'
import type { TypingRecord } from './typing.ts'

type Body = Record<string, unknown>
type Handler = (m: { params: string[]; query: URLSearchParams; body: Body }) => unknown | Promise<unknown>

const ID = '([0-9a-zA-Z-]+)'
const routes: Array<[method: string, pattern: RegExp, handler: Handler]> = []
const route = (method: string, path: string, handler: Handler) => routes.push([method, new RegExp(`^${path}/?$`), handler])

// ------------------------------------------------------------------------------------------ Candidate profile
route('GET', '/auth/me', () => toMe(loadProfile()))
route('GET', '/profile', () => toMe(loadProfile()))
route('PUT', '/profile', ({ body }) => updateProfile(body))

// ------------------------------------------------------------------------------------------ Content
route('GET', '/exam-cycle', () => content.cycle)
route('GET', '/skills', () => [...content.skills].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)))
route('GET', '/papers', async ({ query }) => listPapers(query))
route('GET', '/papers/([^/]+)', async ({ params }) => paperDetail(decodeURIComponent(params[0])))
route('GET', '/passages', async ({ query }) => {
  const language = query.get('language')
  const difficulty = query.get('difficulty')
  // The candidate's own finished attempts on each passage, for the test series list.
  const mine = new Map<string, { attempts: number; bestGrossWpm: number; bestAccuracy: number; lastAt: string | null }>()
  for (const a of await allRecords<TypingRecord>('typing')) {
    if (!a.result) continue
    const s = mine.get(a.passage.slug)
    const at = a.submittedAt
    if (!s) mine.set(a.passage.slug, { attempts: 1, bestGrossWpm: a.result.grossWpm, bestAccuracy: a.result.accuracyPercent, lastAt: at })
    else {
      s.attempts++
      s.bestGrossWpm = Math.max(s.bestGrossWpm, a.result.grossWpm)
      s.bestAccuracy = Math.max(s.bestAccuracy, a.result.accuracyPercent)
      if (at && (!s.lastAt || at > s.lastAt)) s.lastAt = at
    }
  }
  return content.passages
    .filter((p) => !p.slug.startsWith('gen-') && (!language || p.language === language) && (!difficulty || p.difficulty === difficulty))
    .sort((a, b) => (a.language === b.language ? a.wordCount - b.wordCount : a.language < b.language ? -1 : 1))
    .map(({ slug, language, title, difficulty, topic, wordCount, authenticity }): PassageWithStats => {
      const s = mine.get(slug)
      return {
        slug, language, title, difficulty, topic, wordCount, authenticity,
        attempts: s?.attempts ?? 0, bestGrossWpm: s?.bestGrossWpm ?? null, bestAccuracy: s?.bestAccuracy ?? null, lastAt: s?.lastAt ?? null,
      }
    })
})
route('GET', '/passages/([^/]+)', ({ params }) => {
  const p = content.passage(decodeURIComponent(params[0]))
  if (!p) throw fail(404, 'Passage not found.', 'not-found')
  return p
})
route('POST', '/model-papers', async ({ body }) => nextModelPaper(body))
// The learning centre is not part of this edition; drills still report progress, which is simply not stored.
route('POST', '/lessons/([^/]+)/progress', () => ({ status: 'not-stored', bestScore: null, attempts: 0 }))

// ------------------------------------------------------------------------------------------ Typing attempts
route('POST', '/typing-attempts', ({ body }) => typing.startTyping(body))
route('GET', '/typing-attempts/resumable', () => typing.resumableTyping())
route('GET', `/typing-attempts/${ID}`, ({ params }) => typing.getTyping(params[0]))
route('PUT', `/typing-attempts/${ID}/draft`, ({ params, body }) => typing.saveTypingDraft(params[0], body))
route('POST', `/typing-attempts/${ID}/submit`, ({ params, body }) => typing.submitTyping(params[0], body))
route('GET', `/typing-attempts/${ID}/result`, ({ params }) => typing.typingResult(params[0]))

// ------------------------------------------------------------------------------------------ Word / Excel attempts
route('POST', '/efficiency-attempts', ({ body }) => eff.startEfficiency(body))
route('GET', '/efficiency-attempts/resumable', () => eff.resumableEfficiency())
route('GET', `/efficiency-attempts/${ID}`, ({ params }) => eff.getEfficiency(params[0]))
route('PUT', `/efficiency-attempts/${ID}/draft`, ({ params, body }) => eff.saveEfficiencyDraft(params[0], body))
route('POST', `/efficiency-attempts/${ID}/check`, ({ params, body }) => eff.checkEfficiency(params[0], body))
route('POST', `/efficiency-attempts/${ID}/submit`, ({ params, body }) => eff.submitEfficiency(params[0], body))
route('GET', `/efficiency-attempts/${ID}/result`, ({ params }) => eff.efficiencyResult(params[0]))

// ------------------------------------------------------------------------------------------ Full examination
route('POST', '/exam-attempts', ({ body }) => exam.startExam(body))
route('GET', '/exam-attempts', () => exam.listExams())
route('GET', `/exam-attempts/${ID}`, ({ params }) => exam.getExam(params[0]))
route('POST', `/exam-attempts/${ID}/steps/(\\d+)/start`, ({ params }) => exam.startStep(params[0], Number(params[1])))
route('POST', `/exam-attempts/${ID}/steps/(\\d+)/confirm`, ({ params }) => exam.confirmStep(params[0], Number(params[1])))
route('GET', `/exam-attempts/${ID}/result`, ({ params }) => exam.examResult(params[0]))

// ------------------------------------------------------------------------------------------ Progress
route('GET', '/dashboard', () => analytics.dashboard())
route('GET', '/analytics/typing', ({ query }) => analytics.typingAnalytics(query.get('language') === 'hi' ? 'hi' : 'en'))
route('GET', '/analytics/efficiency', ({ query }) => analytics.efficiencyAnalytics(query.get('application') === 'excel' ? 'excel' : 'word'))
route('GET', '/analytics/overall', () => analytics.overallAnalytics())
route('GET', '/history', ({ query }) => analytics.history(query.get('type'), Math.max(1, Number(query.get('page')) || 1)))

/** Answers one request. Throws ApiError exactly where the API would answer with an error status. */
export async function handle(method: string, path: string, body: unknown): Promise<unknown> {
  const [pathname, search = ''] = path.split('?')
  const query = new URLSearchParams(search)
  let pathMatched = false
  for (const [m, pattern, handler] of routes) {
    const match = pattern.exec(pathname)
    if (!match) continue
    pathMatched = true
    if (m !== method) continue
    const result = await handler({ params: match.slice(1), query, body: (body ?? {}) as Body })
    if (method === 'POST' && /^\/(typing|efficiency|exam)-attempts$/.test(pathname)) protectStorage()
    // Responses are copies, as they would be after a network round trip: callers may not mutate stored records.
    return result === undefined ? undefined : structuredClone(result)
  }
  throw pathMatched ? fail(405, 'Method not allowed.') : fail(404, `Not available in this edition: ${method} ${pathname}`, 'not-found')
}

let storageProtected = false
/** Once there is work to keep, ask the browser not to clear this site's storage when space runs low (best effort). */
function protectStorage() {
  if (storageProtected) return
  storageProtected = true
  void requestPersistence()
}

// ------------------------------------------------------------------------------------------ Papers

interface PaperStats {
  attempts: number
  bestMarks: number | null
}

/** Finished attempts and best marks per paper (the API's AttemptCountsAsync); abandoned attempts are left out of the best mark. */
async function attemptCounts(): Promise<Map<string, PaperStats>> {
  const counts = new Map<string, PaperStats>()
  const add = (slug: string | null, status: string, marks: number | null) => {
    if (!slug) return
    const s = counts.get(slug) ?? { attempts: 0, bestMarks: null }
    s.attempts++
    if (status !== 'abandoned' && marks !== null && (s.bestMarks === null || marks > s.bestMarks)) s.bestMarks = marks
    counts.set(slug, s)
  }
  for (const a of await allRecords<TypingRecord>('typing')) if (a.status !== 'in-progress') add(a.paperSlug, a.status, a.result?.marks ?? null)
  for (const a of await allRecords<EfficiencyRecord>('efficiency')) if (a.status !== 'in-progress') add(a.paperSlug, a.status, a.marks)
  return counts
}

function listItem(p: Paper, counts: Map<string, PaperStats>): PaperListItem {
  const j = p.json
  return {
    slug: j.slug,
    title: j.title,
    year: j.year,
    setCode: j.setCode,
    shift: j.shift,
    examDate: j.examDate,
    paperNumber: j.paperNumber,
    language: j.language,
    kind: j.kind,
    application: j.application,
    difficulty: j.difficulty,
    paperType: j.paperType,
    authenticity: j.authenticity,
    authenticityNotes: j.authenticityNotes,
    durationSeconds: j.durationSeconds,
    maxMarks: j.maxMarks,
    qualifyingMarks: j.qualifyingMarks,
    isGenerated: p.isGenerated,
    wordCount: p.wordCount,
    source: p.source ? { title: p.source.title, url: p.source.url, kind: p.source.kind } : null,
    attempts: counts.get(j.slug)?.attempts ?? 0,
    bestMarks: counts.get(j.slug)?.bestMarks ?? null,
  }
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

async function listPapers(q: URLSearchParams): Promise<PaperListItem[]> {
  const eq = (key: string, value: string | number | null) => {
    const want = q.get(key)
    return !want || String(value) === want
  }
  const mine = q.get('mine') === 'true'
  const counts = await attemptCounts()
  return content.papers
    .filter(
      (p) =>
        eq('year', p.json.year) &&
        eq('paperNumber', p.json.paperNumber) &&
        eq('language', p.json.language) &&
        eq('kind', p.json.kind) &&
        eq('application', p.json.application) &&
        eq('difficulty', p.json.difficulty) &&
        eq('authenticity', p.json.authenticity) &&
        eq('paperType', p.json.paperType) &&
        (!mine || p.isGenerated),
    )
    .sort((a, b) => a.json.paperNumber - b.json.paperNumber || (b.json.year ?? -1) - (a.json.year ?? -1) || cmp(a.json.title, b.json.title))
    .map((p) => listItem(p, counts))
}

async function paperDetail(slug: string): Promise<PaperDetail> {
  const p = content.paper(slug)
  if (!p) throw fail(404, 'Paper not found.', 'not-found')
  const cycle = p.json.examCycle && p.json.examCycle === content.cycle.code ? { code: content.cycle.code, name: content.cycle.name } : null
  return {
    paper: listItem(p, await attemptCounts()),
    source: p.source ? { title: p.source.title, url: p.source.url, publisher: p.source.publisher, kind: p.source.kind, notes: p.source.notes } : null,
    cycle,
    tasks: p.json.kind === 'efficiency' ? eff.taskDtos(p) : [],
    passage: p.json.passage ? { slug: p.json.passage.slug, title: p.json.passage.title, wordCount: p.wordCount ?? 0, difficulty: p.json.passage.difficulty ?? 'standard' } : null,
  }
}

const MODEL_KINDS: Record<string, { kind: 'typing' | 'efficiency'; paperNumber: number }> = {
  'typing-hi': { kind: 'typing', paperNumber: 1 },
  'typing-en': { kind: 'typing', paperNumber: 2 },
  word: { kind: 'efficiency', paperNumber: 3 },
  excel: { kind: 'efficiency', paperNumber: 4 },
}

/**
 * POST /model-papers. The full application generates a new model paper on its server; this edition ships a fixed pool
 * made by that same generator, and hands out the one attempted least (in order), or the seed-th one when a seed is given.
 */
async function nextModelPaper(body: Body) {
  const kind = String(body.kind ?? '')
  const k = MODEL_KINDS[kind]
  if (!k) throw fail(400, `kind must be one of ${Object.keys(MODEL_KINDS).join(', ')}.`, 'validation')
  const pool = content.papers.filter((p) => p.isGenerated && p.json.kind === k.kind && p.json.paperNumber === k.paperNumber).sort((a, b) => cmp(a.json.slug, b.json.slug))
  if (pool.length === 0) throw fail(409, 'No model papers of this kind are bundled with this edition.', 'conflict')
  let paper: Paper
  const seed = Number(body.seed)
  if (Number.isInteger(seed) && seed > 0) paper = pool[(seed - 1) % pool.length]
  else {
    const counts = new Map<string, number>()
    for (const a of await allRecords<TypingRecord>('typing')) if (a.paperSlug) counts.set(a.paperSlug, (counts.get(a.paperSlug) ?? 0) + 1)
    for (const a of await allRecords<EfficiencyRecord>('efficiency')) counts.set(a.paperSlug, (counts.get(a.paperSlug) ?? 0) + 1)
    const min = Math.min(...pool.map((p) => counts.get(p.json.slug) ?? 0))
    paper = pool.find((p) => (counts.get(p.json.slug) ?? 0) === min)!
  }
  return { slug: paper.json.slug, title: paper.json.title, kind: paper.json.kind, application: paper.json.application, language: paper.json.language }
}
