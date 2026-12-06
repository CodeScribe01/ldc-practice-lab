/**
 * Full examination simulation (port of the API's ExamSimulationService): the four papers in the official order, each
 * with its own clock, then a confirmation step per paper, then the result sheet. Only full-length papers are used, so
 * the total is always the configured 4 × 25 = 100 marks.
 */
import type { ExamAttempt, ExamListItem, ExamResult, ExamStep, PaperSpec } from '../lib/types.ts'
import { addSeconds, fail, ms, newId, nowIso, requireClientKey, round } from './common.ts'
import { content, type Paper } from './content.ts'
import { allRecords, getRecord, putRecord } from './db.ts'
import { finalizeEfficiencyIfExpired, startEfficiency, type EfficiencyRecord } from './efficiency.ts'
import { loadProfile } from './profile.ts'
import { finalizeTypingIfExpired, startTyping, type TypingRecord } from './typing.ts'

export interface ExamRecord {
  id: string
  clientKey: string
  status: ExamAttempt['status']
  startedAt: string
  completedAt: string | null
  currentStep: number
  totalMarks: number | null
  qualifiedAll: boolean | null
  relaxationApplied: boolean
  steps: ExamStep[]
}

const config = () => content.cycle.config

async function load(id: string): Promise<ExamRecord> {
  const e = await getRecord<ExamRecord>('exams', id)
  if (!e) throw fail(404, 'Examination attempt not found.', 'not-found')
  return e
}

/** Papers that can be used for this paper of the full exam: right paper number and kind, full length. */
export function examCandidates(spec: PaperSpec): Paper[] {
  return content.papers.filter(
    (p) =>
      p.json.paperNumber === spec.number &&
      p.json.kind === spec.kind &&
      Math.abs(p.json.maxMarks - spec.maxMarks) < 0.001 &&
      (p.json.kind !== 'typing' || (p.wordCount ?? 0) >= (spec.passageWords ?? 0) * 0.9),
  )
}

export async function startExam(body: { clientKey?: string; hindiTypingPaper?: string | null; englishTypingPaper?: string | null; wordPaper?: string | null; excelPaper?: string | null }): Promise<ExamAttempt> {
  const clientKey = requireClientKey(body.clientKey)
  const existing = (await allRecords<ExamRecord>('exams')).find((e) => e.clientKey === clientKey)
  if (existing) return getExam(existing.id)

  const requested: Record<number, string | null | undefined> = { 1: body.hindiTypingPaper, 2: body.englishTypingPaper, 3: body.wordPaper, 4: body.excelPaper }
  const counts = await attemptCounts()
  const steps: ExamStep[] = []
  for (const spec of [...config().papers].sort((a, b) => a.number - b.number)) {
    const candidates = examCandidates(spec)
    let paper: Paper | undefined
    const slug = requested[spec.number]
    if (slug) {
      paper = candidates.find((p) => p.json.slug === slug)
      if (!paper) throw fail(404, `Paper '${slug}' is not available for paper ${spec.number}.`, 'not-found')
    } else {
      if (candidates.length === 0) throw fail(409, `No full-length paper is available for paper ${spec.number} (${spec.title}).`, 'conflict')
      // Prefer the papers attempted least, choosing randomly among them.
      const min = Math.min(...candidates.map((c) => counts.get(c.json.slug) ?? 0))
      const least = candidates.filter((c) => (counts.get(c.json.slug) ?? 0) === min)
      paper = least[Math.floor(Math.random() * least.length)]
    }
    steps.push({
      index: steps.length,
      paperNumber: spec.number,
      paperSlug: paper.json.slug,
      kind: paper.json.kind,
      application: paper.json.application,
      language: paper.json.language,
      attemptId: null,
      status: 'pending',
      startedAt: null,
      submittedAt: null,
      confirmationDeadline: null,
      confirmedAt: null,
      autoConfirmed: false,
      marks: null,
      maxMarks: null,
      qualifyingMarks: null,
      qualified: null,
    })
  }
  const exam: ExamRecord = {
    id: newId(),
    clientKey,
    status: 'in-progress',
    startedAt: nowIso(),
    completedAt: null,
    currentStep: 0,
    totalMarks: null,
    qualifiedAll: null,
    relaxationApplied: loadProfile().profile.applyRelaxation,
    steps,
  }
  await putRecord('exams', exam)
  return getExam(exam.id)
}

async function attemptCounts(): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  for (const a of await allRecords<TypingRecord>('typing')) if (a.paperSlug) counts.set(a.paperSlug, (counts.get(a.paperSlug) ?? 0) + 1)
  for (const a of await allRecords<EfficiencyRecord>('efficiency')) counts.set(a.paperSlug, (counts.get(a.paperSlug) ?? 0) + 1)
  return counts
}

export async function getExam(id: string): Promise<ExamAttempt> {
  const exam = await load(id)
  await refresh(exam)
  return {
    id: exam.id,
    status: exam.status,
    startedAt: exam.startedAt,
    completedAt: exam.completedAt,
    currentStep: exam.currentStep,
    totalMarks: exam.totalMarks,
    qualifiedAll: exam.qualifiedAll,
    serverNow: nowIso(),
    steps: exam.steps,
    workflow: config().rules.workflow,
    papers: config().papers,
  }
}

export async function listExams(): Promise<ExamListItem[]> {
  return (await allRecords<ExamRecord>('exams'))
    .sort((a, b) => ms(b.startedAt) - ms(a.startedAt))
    .slice(0, 50)
    .map((e) => ({
      id: e.id,
      status: e.status,
      startedAt: e.startedAt,
      completedAt: e.completedAt,
      currentStep: e.currentStep,
      totalMarks: e.totalMarks,
      qualifiedAll: e.qualifiedAll,
      steps: e.steps.map((s) => ({ paperNumber: s.paperNumber, status: s.status, marks: s.marks, qualified: s.qualified })),
    }))
}

export async function startStep(id: string, index: number) {
  const exam = await load(id)
  await refresh(exam)
  if (exam.status !== 'in-progress') throw fail(409, 'This examination is already finished.', 'conflict')
  if (index !== exam.currentStep || index < 0 || index >= exam.steps.length) {
    throw fail(409, `Paper ${index + 1} cannot be started now; continue with paper ${exam.currentStep + 1}.`, 'conflict')
  }
  const step = exam.steps[index]
  if (step.attemptId === null) {
    const clientKey = `exam-${exam.id.replace(/-/g, '')}-${index}`.slice(0, 64)
    const attempt =
      step.kind === 'typing'
        ? await startTyping({ clientKey, paperSlug: step.paperSlug, mode: 'exam' }, exam.id)
        : await startEfficiency({ clientKey, paperSlug: step.paperSlug, mode: 'exam' }, exam.id)
    step.attemptId = attempt.id
    step.status = 'in-progress'
    step.startedAt = nowIso()
    await putRecord('exams', exam)
  }
  return { index: step.index, kind: step.kind, attemptId: step.attemptId, status: step.status }
}

export async function confirmStep(id: string, index: number): Promise<ExamAttempt> {
  const exam = await load(id)
  await refresh(exam)
  if (index < 0 || index >= exam.steps.length) throw fail(404, 'Step not found.', 'not-found')
  const step = exam.steps[index]
  if (step.status === 'confirmed') return getExam(id)
  if (step.status !== 'awaiting-confirmation') throw fail(409, 'This paper is not waiting for confirmation.', 'conflict')
  step.status = 'confirmed'
  step.confirmedAt = nowIso()
  await advance(exam)
  return getExam(id)
}

export async function examResult(id: string): Promise<ExamResult> {
  const exam = await load(id)
  await refresh(exam)
  const c = content.cycle
  return {
    id: exam.id,
    status: exam.status,
    startedAt: exam.startedAt,
    completedAt: exam.completedAt,
    totalMarks: exam.totalMarks,
    maxTotal: c.config.papers.reduce((s, p) => s + p.maxMarks, 0),
    qualifiedAll: exam.qualifiedAll,
    relaxationApplied: exam.relaxationApplied,
    rule: 'All four papers must be qualified individually; marks in one paper do not compensate for another.',
    cycle: { code: c.code, name: c.name, noticeUrl: c.noticeUrl },
    rows: exam.steps.map((s) => {
      const spec = c.config.papers.find((p) => p.number === s.paperNumber)!
      return {
        paperNumber: s.paperNumber,
        subject: spec.title,
        subjectHi: spec.titleHi,
        marks: s.marks,
        maxMarks: s.maxMarks ?? spec.maxMarks,
        qualifyingMarks: s.qualifyingMarks ?? spec.qualifyingMarks,
        officialQualifyingMarks: spec.qualifyingMarks,
        qualified: s.qualified,
        status: s.status,
        attemptId: s.attemptId,
        kind: s.kind,
        paperSlug: s.paperSlug,
      }
    }),
  }
}

/** Synchronises step statuses with the papers' attempts, auto-submits expired papers and auto-confirms. */
async function refresh(exam: ExamRecord) {
  if (exam.status !== 'in-progress') return
  const workflow = config().rules.workflow
  let changed = false
  for (const step of exam.steps) {
    if (!step.attemptId || (step.status !== 'in-progress' && step.status !== 'awaiting-confirmation')) continue
    if (step.status === 'in-progress') {
      const child = await childState(step)
      if (child.done) {
        step.status = 'awaiting-confirmation'
        step.marks = child.marks
        step.maxMarks = child.max
        step.qualifyingMarks = child.qualifying
        step.qualified = child.qualified
        step.submittedAt = child.submittedAt ?? nowIso()
        step.confirmationDeadline = addSeconds(nowIso(), workflow.confirmationSeconds)
        changed = true
      }
    }
    if (step.status === 'awaiting-confirmation' && workflow.autoConfirmOnTimeout && step.confirmationDeadline && Date.now() > ms(step.confirmationDeadline)) {
      step.status = 'confirmed'
      step.confirmedAt = step.confirmationDeadline
      step.autoConfirmed = true
      changed = true
    }
  }
  if (changed) await advance(exam)
}

async function childState(step: ExamStep) {
  const none = { done: false, marks: null, max: null, qualifying: null, qualified: null, submittedAt: null }
  if (step.kind === 'typing') {
    const a = await getRecord<TypingRecord>('typing', step.attemptId!)
    if (!a) return none
    await finalizeTypingIfExpired(a)
    if (a.status === 'in-progress') return none
    return { done: true, marks: a.result?.marks ?? null, max: a.result?.maxMarks ?? null, qualifying: a.result?.qualifyingMarks ?? null, qualified: a.result?.qualified ?? null, submittedAt: a.submittedAt }
  }
  const e = await getRecord<EfficiencyRecord>('efficiency', step.attemptId!)
  if (!e) return none
  await finalizeEfficiencyIfExpired(e)
  if (e.status === 'in-progress') return none
  return { done: true, marks: e.marks, max: e.maxMarks, qualifying: e.qualifyingMarks, qualified: e.qualified, submittedAt: e.submittedAt }
}

async function advance(exam: ExamRecord) {
  while (exam.currentStep < exam.steps.length && exam.steps[exam.currentStep].status === 'confirmed') exam.currentStep++
  if (exam.currentStep >= exam.steps.length) {
    exam.status = 'completed'
    exam.completedAt = nowIso()
    exam.totalMarks = round(exam.steps.reduce((s, x) => s + (x.marks ?? 0), 0), 4)
    exam.qualifiedAll = exam.steps.every((s) => s.qualified === true)
  }
  await putRecord('exams', exam)
}
