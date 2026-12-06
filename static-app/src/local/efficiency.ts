/**
 * Word / Excel attempts (port of the API's EfficiencyAttemptService). The candidate's document state is stored with
 * the attempt in IndexedDB and evaluated in the browser by engines/efficiency (a port of LdcApp.Core.Efficiency).
 */
import { evaluateEfficiency, type EfficiencyEvaluation } from '../engines/efficiency/index.ts'
import type { EfficiencyAttempt, EfficiencyCheck, EfficiencyMode, EfficiencyResult, EfficiencyState, PaperSummary, SaveResult, TaskDto } from '../lib/types.ts'
import { addSeconds, fail, isFinal, ms, newId, nowIso, requireClientKey, round, threshold } from './common.ts'
import { content, type Paper } from './content.ts'
import { allRecords, getRecord, putRecord } from './db.ts'

export interface TaskResultRecord {
  code: string
  order: number
  skill: string
  marksPossible: number
  marksAwarded: number
  outcome: 'correct' | 'partial' | 'incorrect' | 'voided'
  voidReason: string | null
  firstActionSeconds: number | null
  checks: EfficiencyCheck['tasks'][number]['checks']
}

export interface EfficiencyRecord {
  id: string
  clientKey: string
  mode: EfficiencyMode
  status: EfficiencyAttempt['status']
  application: 'word' | 'excel'
  paperSlug: string
  paperTitle: string
  startedAt: string
  deadlineAt: string | null
  durationLimitSeconds: number | null
  activeSeconds: number
  seq: number
  lastSavedAt: string
  submittedAt: string | null
  submissionKey: string | null
  examAttemptId: string | null
  state: EfficiencyState | null
  events: unknown[]
  marks: number | null
  maxMarks: number | null
  qualifyingMarks: number | null
  qualified: boolean | null
  issues: EfficiencyCheck['issues']
  engineVersion: string | null
  tasks: TaskResultRecord[]
}

const MODES: EfficiencyMode[] = ['guided', 'exam', 'lesson']
const rules = () => content.cycle.config.rules.efficiency

function paperOf(slug: string): Paper {
  const p = content.paper(slug)
  if (!p || p.json.kind !== 'efficiency') throw fail(404, 'Efficiency paper not found.', 'not-found')
  return p
}

const template = (p: Paper) => (p.json.application === 'word' ? p.json.document : p.json.spreadsheet) as EfficiencyState

const taskDtos = (p: Paper): TaskDto[] =>
  [...(p.json.tasks ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((t, i) => ({ id: i + 1, code: t.code, order: t.order, instruction: t.instruction, instructionEn: t.instructionEn ?? null, marks: t.marks, skill: t.skill }))

export const paperSummary = (p: Paper): PaperSummary => ({
  slug: p.json.slug,
  title: p.json.title,
  year: p.json.year,
  setCode: p.json.setCode,
  paperNumber: p.json.paperNumber,
  language: p.json.language,
  kind: 'efficiency',
  application: p.json.application as 'word' | 'excel',
  paperType: p.json.paperType,
  authenticity: p.json.authenticity,
  authenticityNotes: p.json.authenticityNotes,
  durationSeconds: p.json.durationSeconds,
  maxMarks: p.json.maxMarks,
  qualifyingMarks: p.json.qualifyingMarks,
})

async function load(id: string): Promise<EfficiencyRecord> {
  const a = await getRecord<EfficiencyRecord>('efficiency', id)
  if (!a) throw fail(404, 'Attempt not found.', 'not-found')
  return a
}

export async function startEfficiency(body: { clientKey?: string; paperSlug?: string; mode?: string }, examAttemptId: string | null = null): Promise<EfficiencyAttempt> {
  const clientKey = requireClientKey(body.clientKey)
  const mode = body.mode as EfficiencyMode
  if (!MODES.includes(mode)) throw fail(400, `mode must be one of ${MODES.join(', ')}.`, 'validation')
  const existing = (await allRecords<EfficiencyRecord>('efficiency')).find((a) => a.clientKey === clientKey)
  if (existing) return toDto(existing)
  const paper = paperOf(body.paperSlug ?? '')
  const now = nowIso()
  const a: EfficiencyRecord = {
    id: newId(),
    clientKey,
    mode,
    status: 'in-progress',
    application: paper.json.application as 'word' | 'excel',
    paperSlug: paper.json.slug,
    paperTitle: paper.json.title,
    startedAt: now,
    deadlineAt: mode === 'exam' ? addSeconds(now, paper.json.durationSeconds) : null,
    durationLimitSeconds: mode === 'exam' ? paper.json.durationSeconds : null,
    activeSeconds: 0,
    seq: 0,
    lastSavedAt: now,
    submittedAt: null,
    submissionKey: null,
    examAttemptId,
    state: null,
    events: [],
    marks: null,
    maxMarks: null,
    qualifyingMarks: null,
    qualified: null,
    issues: [],
    engineVersion: null,
    tasks: [],
  }
  await putRecord('efficiency', a)
  return toDto(a)
}

export async function getEfficiency(id: string): Promise<EfficiencyAttempt> {
  const a = await load(id)
  await finalizeEfficiencyIfExpired(a)
  return toDto(a)
}

export async function resumableEfficiency() {
  const list = (await allRecords<EfficiencyRecord>('efficiency'))
    .filter((a) => a.status === 'in-progress' && !a.examAttemptId && a.mode !== 'lesson')
    .sort((x, y) => ms(y.lastSavedAt) - ms(x.lastSavedAt))
    .slice(0, 20)
  const out = []
  for (const a of list) {
    if (await finalizeEfficiencyIfExpired(a)) continue
    out.push({ id: a.id, mode: a.mode, application: a.application, startedAt: a.startedAt, lastSavedAt: a.lastSavedAt, deadlineAt: a.deadlineAt, paperTitle: a.paperTitle, paperSlug: a.paperSlug })
  }
  return out
}

export async function saveEfficiencyDraft(id: string, body: { state?: EfficiencyState; events?: unknown; activeSeconds?: number; seq?: number }): Promise<SaveResult> {
  const a = await load(id)
  const now = nowIso()
  if (isFinal(a.status)) return { accepted: false, status: a.status, seq: a.seq, serverNow: now, reason: 'Attempt already submitted.' }
  if (a.deadlineAt && ms(now) > ms(a.deadlineAt) + 5000) {
    await finalizeEfficiencyIfExpired(a)
    return { accepted: false, status: a.status, seq: a.seq, serverNow: now, reason: 'Time is over; the last saved work was submitted.' }
  }
  const seq = body.seq ?? 0
  if (seq <= a.seq) return { accepted: true, status: a.status, seq: a.seq, serverNow: now, reason: 'Stale save ignored.' }
  if (body.state === undefined) throw fail(400, 'state is required.', 'validation')
  a.state = body.state
  if (Array.isArray(body.events)) a.events = body.events
  a.activeSeconds = Math.max(a.activeSeconds, Math.min(body.activeSeconds ?? 0, (ms(now) - ms(a.startedAt)) / 1000 + 5))
  a.seq = seq
  a.lastSavedAt = now
  await putRecord('efficiency', a)
  return { accepted: true, status: a.status, seq: a.seq, serverNow: now, reason: null }
}

/** Guided-practice feedback without saving a result. Not available in exam mode (answers stay hidden). */
export async function checkEfficiency(id: string, body: { state?: EfficiencyState }): Promise<EfficiencyCheck> {
  const a = await load(id)
  if (a.mode === 'exam') throw fail(403, 'Feedback is hidden until the examination is submitted.', 'forbidden')
  const paper = paperOf(a.paperSlug)
  const e = evaluate(paper, body.state ?? template(paper))
  const instruction = (code: string, order: number) => paper.json.tasks?.find((t) => t.code === code && t.order === order)?.instruction ?? null
  return {
    marks: e.marks,
    maxMarks: e.maxMarks,
    issues: e.issues,
    tasks: e.tasks.map((t) => ({
      code: t.code,
      order: t.order,
      skill: t.skill,
      instruction: instruction(t.code, t.order),
      marksPossible: t.marksPossible,
      marksAwarded: t.marksAwarded,
      outcome: t.outcome,
      voidReason: t.voidReason ?? null,
      checks: t.checks.map((c) => ({ ...c, problem: c.problem ?? null })),
    })),
  }
}

export async function submitEfficiency(id: string, body: { submissionKey?: string; state?: EfficiencyState; events?: unknown; activeSeconds?: number }): Promise<EfficiencyResult> {
  const a = await load(id)
  if (isFinal(a.status)) return efficiencyResult(id)
  const now = nowIso()
  if (a.mode === 'exam' && a.deadlineAt && ms(now) < ms(a.deadlineAt) - 3000) {
    throw fail(409, 'In the examination the test stops only when the full time is over (RSSB directions, para 5).', 'conflict')
  }
  const expired = !!a.deadlineAt && ms(now) > ms(a.deadlineAt) + rules().submitGraceSeconds * 1000
  if (!expired) {
    if (body.state !== undefined) a.state = body.state
    if (Array.isArray(body.events)) a.events = body.events
    a.activeSeconds = Math.max(a.activeSeconds, Math.min(body.activeSeconds ?? 0, (ms(now) - ms(a.startedAt)) / 1000 + 5))
  }
  a.submissionKey = body.submissionKey ?? null
  await finalise(a, expired ? 'auto-submitted' : 'submitted', now)
  return efficiencyResult(id)
}

export async function finalizeEfficiencyIfExpired(a: EfficiencyRecord): Promise<boolean> {
  if (a.status !== 'in-progress' || !a.deadlineAt) return false
  if (Date.now() <= ms(a.deadlineAt) + rules().submitGraceSeconds * 1000) return false
  await finalise(a, 'auto-submitted', a.deadlineAt)
  return true
}

async function finalise(a: EfficiencyRecord, status: 'submitted' | 'auto-submitted', submittedAt: string) {
  const paper = paperOf(a.paperSlug)
  const e = evaluate(paper, a.state ?? template(paper))
  const t = threshold(paper.json.maxMarks, paper.json.qualifyingMarks)
  const firstAction = firstActionBySkill(a.events)
  a.status = status
  a.submittedAt = submittedAt
  a.marks = e.marks
  a.maxMarks = e.maxMarks
  a.qualifyingMarks = t.applied
  a.qualified = e.marks >= t.applied - 1e-9
  a.issues = e.issues
  a.engineVersion = e.engineVersion
  a.tasks = e.tasks.map((x) => ({
    code: x.code,
    order: x.order,
    skill: x.skill,
    marksPossible: x.marksPossible,
    marksAwarded: x.marksAwarded,
    outcome: x.outcome,
    voidReason: x.voidReason ?? null,
    firstActionSeconds: firstAction.get(x.skill) ?? null,
    checks: x.checks.map((c) => ({ ...c, problem: c.problem ?? null })),
  }))
  await putRecord('efficiency', a)
}

export async function efficiencyResult(id: string): Promise<EfficiencyResult> {
  const a = await load(id)
  if (!isFinal(a.status)) throw fail(409, 'This attempt has not been submitted yet.', 'conflict')
  const paper = paperOf(a.paperSlug)
  const specs = paper.json.tasks ?? []
  return {
    attemptId: a.id,
    mode: a.mode,
    status: a.status,
    application: a.application,
    startedAt: a.startedAt,
    submittedAt: a.submittedAt,
    examAttemptId: a.examAttemptId,
    paper: paperSummary(paper),
    marks: a.marks ?? 0,
    maxMarks: a.maxMarks ?? paper.json.maxMarks,
    qualifyingMarks: a.qualifyingMarks ?? paper.json.qualifyingMarks,
    officialQualifyingMarks: paper.json.qualifyingMarks,
    qualified: a.qualified ?? false,
    issues: a.issues,
    tasks: [...a.tasks]
      .sort((x, y) => x.order - y.order)
      .map((t) => {
        const spec = specs.find((s) => s.code === t.code && s.order === t.order)
        return {
          code: t.code,
          order: t.order,
          skill: t.skill,
          instruction: spec?.instruction ?? null,
          instructionEn: spec?.instructionEn ?? null,
          marksPossible: t.marksPossible,
          marksAwarded: t.marksAwarded,
          outcome: t.outcome,
          voidReason: t.voidReason,
          firstActionSeconds: t.firstActionSeconds,
          checks: t.checks,
        }
      }),
    engineVersion: a.engineVersion ?? '',
    state: a.state,
    template: template(paper),
  }
}

function evaluate(paper: Paper, state: EfficiencyState): EfficiencyEvaluation {
  const tasks = [...(paper.json.tasks ?? [])].sort((a, b) => a.order - b.order)
  try {
    return evaluateEfficiency(paper.json.application as 'word' | 'excel', template(paper), state, tasks, { unrequestedFormatting: rules().unrequestedFormatting })
  } catch (e) {
    throw fail(400, 'The document could not be read: ' + (e as Error).message, 'validation')
  }
}

function firstActionBySkill(events: unknown[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const e of events) {
    const ev = e as { skill?: unknown; t?: unknown }
    if (typeof ev?.skill === 'string' && typeof ev.t === 'number' && !map.has(ev.skill)) map.set(ev.skill, round(ev.t, 1))
  }
  return map
}

function toDto(a: EfficiencyRecord): EfficiencyAttempt {
  const paper = paperOf(a.paperSlug)
  const t = threshold(paper.json.maxMarks, paper.json.qualifyingMarks)
  return {
    id: a.id,
    mode: a.mode,
    status: a.status,
    application: a.application,
    startedAt: a.startedAt,
    deadlineAt: a.deadlineAt,
    durationSeconds: a.durationLimitSeconds,
    activeSeconds: a.activeSeconds,
    serverNow: nowIso(),
    seq: a.seq,
    examAttemptId: a.examAttemptId,
    paper: paperSummary(paper),
    qualifyingMarks: t.applied,
    relaxationApplied: t.relaxationApplied,
    tasks: taskDtos(paper),
    template: template(paper),
    state: a.state,
    events: a.events,
    rules: rules(),
  }
}

export { taskDtos }
