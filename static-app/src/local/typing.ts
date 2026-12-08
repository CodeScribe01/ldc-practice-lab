/**
 * Typing attempts (port of the API's TypingAttemptService). Attempts live in IndexedDB; scoring uses the shared
 * TypeScript typing engine, which is kept identical to the C# one by shared test vectors.
 */
import { evaluateTyping, tokenize } from '../engines/typing/index.ts'
import type { PassageDto, SaveResult, TypingAttempt, TypingMode, TypingResult } from '../lib/types.ts'

type Backspace = TypingAttempt['backspace']
type Layout = NonNullable<TypingAttempt['layout']>
import { addSeconds, fail, isFinal, isSpace, ms, newId, nowIso, requireClientKey, threshold } from './common.ts'
import { content, paperPassage, paperSpec } from './content.ts'
import { allRecords, getRecord, putRecord } from './db.ts'

export interface TypingResultRecord {
  passageWords: number
  typedWords: number
  correctWords: number
  incorrectWords: number
  missedWords: number
  extraWords: number
  repeatedWords: number
  spacingErrors: number
  notAttemptedWords: number
  extraSpaces: number
  marks: number
  maxMarks: number
  qualifyingMarks: number
  qualified: boolean
  accuracyPercent: number
  grossWpm: number
  netWpm: number
  elapsedSeconds: number
  errorCounts: Record<string, number>
  operations: TypingResult['operations']
  engineVersion: string
}

export interface TypingRecord {
  id: string
  clientKey: string
  mode: TypingMode
  status: TypingAttempt['status']
  language: 'hi' | 'en'
  startedAt: string
  deadlineAt: string | null
  durationLimitSeconds: number | null
  /**
   * What Backspace may do: word (only inside the word being typed, the RSSB rule), free (anything), off (nothing).
   * Exam mode always follows the configured rule; practice and timed tests use the candidate's choice.
   * Missing in attempts saved before this setting existed (read as 'word').
   */
  backspace?: Backspace
  /**
   * Hindi keyboard used for practice (devlys, krutidev, gail, inscript); null for English. The typed text is always
   * stored as DevLys 010 keystrokes and marked the same way. Missing in older attempts (read as devlys for Hindi).
   */
  layout?: Layout | null
  activeSeconds: number
  draftText: string
  keystrokes: number
  backspaces: number
  seq: number
  lastSavedAt: string
  submittedAt: string | null
  submissionKey: string | null
  examAttemptId: string | null
  paperSlug: string | null
  /** The passage as it was when the attempt started (kept with the attempt so results never change). */
  passage: PassageDto
  result: TypingResultRecord | null
}

const MODES: TypingMode[] = ['learning', 'practice', 'timed', 'exam']
export const BACKSPACE_MODES: Backspace[] = ['word', 'free', 'off']
export const HINDI_LAYOUTS: Layout[] = ['devlys', 'krutidev', 'gail', 'inscript']
const backspaceOf = (a: TypingRecord): Backspace => a.backspace ?? 'word'
const layoutOf = (a: TypingRecord): Layout | null => (a.layout !== undefined ? a.layout : a.language === 'hi' ? 'devlys' : null)
const cfg = () => content.cycle.config
const spec = (language: 'hi' | 'en') => paperSpec(language === 'hi' ? 1 : 2)

async function load(id: string): Promise<TypingRecord> {
  const a = await getRecord<TypingRecord>('typing', id)
  if (!a) throw fail(404, 'Attempt not found.', 'not-found')
  return a
}

export async function startTyping(
  body: {
    clientKey?: string
    passageSlug?: string | null
    paperSlug?: string | null
    mode?: string
    durationSeconds?: number | null
    backspace?: string | null
    layout?: string | null
  },
  examAttemptId: string | null = null,
): Promise<TypingAttempt> {
  const clientKey = requireClientKey(body.clientKey)
  const mode = body.mode as TypingMode
  if (!MODES.includes(mode)) throw fail(400, `mode must be one of ${MODES.join(', ')}.`, 'validation')
  if (body.backspace != null && !BACKSPACE_MODES.includes(body.backspace as Backspace)) {
    throw fail(400, `backspace must be one of ${BACKSPACE_MODES.join(', ')}.`, 'validation')
  }
  if (body.layout != null && !HINDI_LAYOUTS.includes(body.layout as Layout)) {
    throw fail(400, `layout must be one of ${HINDI_LAYOUTS.join(', ')}.`, 'validation')
  }
  const existing = (await allRecords<TypingRecord>('typing')).find((a) => a.clientKey === clientKey)
  if (existing) return toDto(existing)

  let paperSlug: string | null = null
  let passage: PassageDto
  let paperDuration: number | null = null
  if (body.paperSlug) {
    const paper = content.paper(body.paperSlug)
    if (!paper || paper.json.kind !== 'typing') throw fail(404, 'Typing paper not found.', 'not-found')
    passage = paperPassage(paper)
    paperSlug = paper.json.slug
    paperDuration = paper.json.durationSeconds
  } else {
    const p = body.passageSlug ? content.passage(body.passageSlug) : undefined
    if (!p) throw fail(404, 'Passage not found.', 'not-found')
    passage = p
  }

  const duration = mode === 'exam' ? (paperDuration ?? 600) : mode === 'timed' ? Math.min(3600, Math.max(60, body.durationSeconds ?? paperDuration ?? 600)) : null
  const official: Backspace = cfg().rules.typing.backspaceUntilSpaceOrEnter ? 'word' : 'free'
  const backspace: Backspace = mode === 'exam' ? official : mode === 'learning' ? 'free' : ((body.backspace as Backspace | null | undefined) ?? official)
  const layout: Layout | null = passage.language !== 'hi' ? null : mode === 'exam' ? 'devlys' : ((body.layout as Layout | null | undefined) ?? 'devlys')
  const now = nowIso()
  const a: TypingRecord = {
    id: newId(),
    clientKey,
    mode,
    status: 'in-progress',
    language: passage.language,
    startedAt: now,
    deadlineAt: (mode === 'exam' || mode === 'timed') && duration !== null ? addSeconds(now, duration) : null,
    durationLimitSeconds: duration,
    backspace,
    layout,
    activeSeconds: 0,
    draftText: '',
    keystrokes: 0,
    backspaces: 0,
    seq: 0,
    lastSavedAt: now,
    submittedAt: null,
    submissionKey: null,
    examAttemptId,
    paperSlug,
    passage,
    result: null,
  }
  await putRecord('typing', a)
  return toDto(a)
}

export async function getTyping(id: string): Promise<TypingAttempt> {
  const a = await load(id)
  await finalizeTypingIfExpired(a)
  return toDto(a)
}

export async function resumableTyping() {
  const list = (await allRecords<TypingRecord>('typing'))
    .filter((a) => a.status === 'in-progress' && !a.examAttemptId)
    .sort((x, y) => ms(y.lastSavedAt) - ms(x.lastSavedAt))
    .slice(0, 20)
  const out = []
  for (const a of list) {
    if (await finalizeTypingIfExpired(a)) continue
    out.push({
      id: a.id,
      mode: a.mode,
      language: a.language,
      startedAt: a.startedAt,
      lastSavedAt: a.lastSavedAt,
      deadlineAt: a.deadlineAt,
      passageTitle: a.passage.title,
      typedWords: tokenize(a.draftText).length,
    })
  }
  return out
}

export async function saveTypingDraft(id: string, body: { text?: string; keystrokes?: number; backspaces?: number; activeSeconds?: number; seq?: number }): Promise<SaveResult> {
  const a = await load(id)
  const now = nowIso()
  if (isFinal(a.status)) return { accepted: false, status: a.status, seq: a.seq, serverNow: now, reason: 'Attempt already submitted.' }
  if (a.deadlineAt && ms(now) > ms(a.deadlineAt) + 5000) {
    await finalizeTypingIfExpired(a)
    return { accepted: false, status: a.status, seq: a.seq, serverNow: now, reason: 'Time is over; the last saved text was submitted.' }
  }
  const seq = body.seq ?? 0
  if (seq <= a.seq) return { accepted: true, status: a.status, seq: a.seq, serverNow: now, reason: 'Stale save ignored.' }
  const text = limit(body.text ?? '')
  if (!editAllowedFor(a, text)) {
    const reason = backspaceOf(a) === 'off' ? 'Backspace is off in this test: typed text cannot be changed.' : 'Committed words cannot be changed.'
    return { accepted: false, status: a.status, seq: a.seq, serverNow: now, reason }
  }
  a.draftText = text
  a.keystrokes = Math.max(a.keystrokes, body.keystrokes ?? 0)
  a.backspaces = Math.max(a.backspaces, body.backspaces ?? 0)
  a.activeSeconds = clampActive(a, body.activeSeconds ?? 0, now)
  a.seq = seq
  a.lastSavedAt = now
  await putRecord('typing', a)
  return { accepted: true, status: a.status, seq: a.seq, serverNow: now, reason: null }
}

export async function submitTyping(id: string, body: { submissionKey?: string; text?: string; keystrokes?: number; backspaces?: number; activeSeconds?: number }): Promise<TypingResult> {
  const a = await load(id)
  if (isFinal(a.status)) return typingResult(id)
  const rules = cfg().rules.typing
  const now = nowIso()
  if (a.mode === 'exam' && rules.noEarlySubmitInExam && a.deadlineAt && ms(now) < ms(a.deadlineAt) - 3000) {
    throw fail(409, 'In the examination the test stops only when the full time is over (RSSB directions, para 5).', 'conflict')
  }
  const expired = !!a.deadlineAt && ms(now) > ms(a.deadlineAt) + rules.submitGraceSeconds * 1000
  if (!expired) {
    const text = limit(body.text ?? '')
    // Text that breaks the attempt's backspace setting is ignored; the last saved draft is marked instead.
    if (editAllowedFor(a, text)) {
      a.draftText = text
      a.keystrokes = Math.max(a.keystrokes, body.keystrokes ?? 0)
      a.backspaces = Math.max(a.backspaces, body.backspaces ?? 0)
      a.activeSeconds = clampActive(a, body.activeSeconds ?? 0, now)
    }
  }
  a.submissionKey = body.submissionKey ?? null
  a.status = expired ? 'auto-submitted' : 'submitted'
  a.submittedAt = now
  a.result = evaluate(a)
  await putRecord('typing', a)
  return typingResult(id)
}

/** Auto-submits an attempt whose deadline passed (tab closed, computer asleep). Returns true if finalised now. */
export async function finalizeTypingIfExpired(a: TypingRecord): Promise<boolean> {
  if (a.status !== 'in-progress' || !a.deadlineAt) return false
  if (Date.now() <= ms(a.deadlineAt) + cfg().rules.typing.submitGraceSeconds * 1000) return false
  a.status = 'auto-submitted'
  a.submittedAt = a.deadlineAt
  a.result ??= evaluate(a)
  await putRecord('typing', a)
  return true
}

export async function typingResult(id: string): Promise<TypingResult> {
  const a = await load(id)
  if (!a.result) throw fail(409, 'This attempt has not been submitted yet.', 'conflict')
  const r = a.result
  const s = spec(a.language)
  return {
    attemptId: a.id,
    mode: a.mode,
    status: a.status,
    language: a.language,
    startedAt: a.startedAt,
    submittedAt: a.submittedAt,
    examAttemptId: a.examAttemptId,
    durationSeconds: a.durationLimitSeconds,
    backspace: backspaceOf(a),
    layout: layoutOf(a),
    passage: { slug: a.passage.slug, title: a.passage.title, text: a.passage.text, unicodeText: a.passage.unicodeText },
    paperSlug: a.paperSlug,
    typedText: a.draftText,
    keystrokeCount: a.keystrokes,
    backspaceCount: a.backspaces,
    official: {
      marks: r.marks,
      maxMarks: r.maxMarks,
      qualifyingMarks: r.qualifyingMarks,
      officialQualifyingMarks: s.qualifyingMarks,
      qualified: r.qualified,
      correctWords: r.correctWords,
      marksPerWord: s.marksPerWord,
    },
    metrics: {
      passageWords: r.passageWords,
      typedWords: r.typedWords,
      correctWords: r.correctWords,
      incorrectWords: r.incorrectWords,
      missedWords: r.missedWords,
      extraWords: r.extraWords,
      repeatedWords: r.repeatedWords,
      spacingErrors: r.spacingErrors,
      notAttemptedWords: r.notAttemptedWords,
      extraSpaces: r.extraSpaces,
      accuracyPercent: r.accuracyPercent,
      grossWpm: r.grossWpm,
      netWpm: r.netWpm,
      elapsedSeconds: r.elapsedSeconds,
    },
    definitions: {
      accuracy: 'Correct words ÷ (correct + incorrect + missed + extra words) × 100, counted only over the part of the passage you reached.',
      grossWpm: 'Typed words ÷ minutes of active typing.',
      netWpm: 'Correct words per minute: correct words ÷ minutes of active typing.',
      marks: `Official marks = correct words × ${s.marksPerWord} (maximum ${s.maxMarks}). Speed and accuracy are practice metrics only.`,
    },
    errorCounts: r.errorCounts,
    operations: r.operations,
    engineVersion: r.engineVersion,
  }
}

function evaluate(a: TypingRecord): TypingResultRecord {
  const s = spec(a.language)
  const t = threshold(s.maxMarks, s.qualifyingMarks)
  let elapsed = a.activeSeconds > 0 ? a.activeSeconds : Math.max(1, (ms(a.submittedAt ?? nowIso()) - ms(a.startedAt)) / 1000)
  if (a.durationLimitSeconds !== null) elapsed = Math.min(elapsed, a.durationLimitSeconds)
  const e = evaluateTyping({
    passage: a.passage.text,
    typed: a.draftText,
    language: a.language,
    rules: { marksPerWord: s.marksPerWord ?? (a.language === 'hi' ? 0.0625 : 0.05), maxMarks: s.maxMarks, qualifyingMarks: t.applied },
    elapsedSeconds: elapsed,
  })
  let marks = e.marks
  let qualified = e.qualified
  const errorCounts: Record<string, number> = { ...(e.errorCounts as Record<string, number>) }
  // Text that appeared without the keystrokes needed to type it (paste, autofill) earns no marks in timed/exam modes.
  const nonSpace = [...a.draftText].filter((c) => !isSpace(c)).length
  if ((a.mode === 'exam' || a.mode === 'timed') && nonSpace > 20 && a.keystrokes < nonSpace * cfg().rules.typing.minKeystrokeRatio) {
    marks = 0
    qualified = false
    errorCounts.integrityInsufficientKeystrokes = 1
  }
  return {
    passageWords: e.passageWords,
    typedWords: e.typedWords,
    correctWords: e.correctWords,
    incorrectWords: e.incorrectWords,
    missedWords: e.missedWords,
    extraWords: e.extraWords,
    repeatedWords: e.repeatedWords,
    spacingErrors: e.spacingErrors,
    notAttemptedWords: e.notAttemptedWords,
    extraSpaces: e.extraSpaces,
    marks,
    maxMarks: e.maxMarks,
    qualifyingMarks: t.applied,
    qualified,
    accuracyPercent: e.accuracyPercent,
    grossWpm: e.grossWpm,
    netWpm: e.netWpm,
    elapsedSeconds: e.elapsedSeconds,
    errorCounts,
    operations: e.operations.map((o) => ({ k: o.kind, e: o.error, ri: o.refIndex, rc: o.refCount, ti: o.typedIndex, tc: o.typedCount, x: o.expected, t: o.typed })),
    engineVersion: e.engineVersion,
  }
}

/**
 * Whether a new draft keeps to the attempt's backspace setting. Checked for timed and exam attempts, whose results are
 * scored under test conditions; in untimed practice the browser alone applies the setting.
 */
function editAllowedFor(a: TypingRecord, next: string): boolean {
  return (a.mode !== 'exam' && a.mode !== 'timed') || editAllowed(backspaceOf(a), a.draftText, next)
}

export function editAllowed(backspace: Backspace, previous: string, next: string): boolean {
  if (backspace === 'free') return true
  if (backspace === 'off') return next.startsWith(previous)
  return preservesCommittedWords(previous, next)
}

/** Words committed with Space/Enter cannot be edited: everything up to the previous draft's last whitespace must remain. */
export function preservesCommittedWords(previous: string, next: string): boolean {
  let last = -1
  for (let i = previous.length - 1; i >= 0; i--) {
    if (isSpace(previous[i])) {
      last = i
      break
    }
  }
  return last < 0 || next.startsWith(previous.slice(0, last + 1))
}

const limit = (text: string) => (text.length > 20000 ? text.slice(0, 20000) : text)

function clampActive(a: TypingRecord, reported: number, now: string) {
  const wall = (ms(now) - ms(a.startedAt)) / 1000 + 5
  let v = Math.min(Math.max(reported, 0), wall)
  if (a.durationLimitSeconds !== null) v = Math.min(v, a.durationLimitSeconds)
  return Math.max(a.activeSeconds, v)
}

function toDto(a: TypingRecord): TypingAttempt {
  const s = spec(a.language)
  const t = threshold(s.maxMarks, s.qualifyingMarks)
  const rules = cfg().rules.typing
  return {
    id: a.id,
    mode: a.mode,
    status: a.status,
    language: a.language,
    startedAt: a.startedAt,
    deadlineAt: a.deadlineAt,
    durationSeconds: a.durationLimitSeconds,
    backspace: backspaceOf(a),
    layout: layoutOf(a),
    activeSeconds: a.activeSeconds,
    serverNow: nowIso(),
    draftText: a.draftText,
    keystrokes: a.keystrokes,
    backspaces: a.backspaces,
    seq: a.seq,
    examAttemptId: a.examAttemptId,
    paperSlug: a.paperSlug,
    passage: a.passage,
    rules: {
      marksPerWord: s.marksPerWord ?? 0.05,
      maxMarks: s.maxMarks,
      qualifyingMarks: t.applied,
      officialQualifyingMarks: s.qualifyingMarks,
      relaxationApplied: t.relaxationApplied,
      backspaceUntilSpaceOrEnter: rules.backspaceUntilSpaceOrEnter,
      blockAltAndCtrl: rules.blockAltAndCtrl,
      earlySubmitAllowed: !(a.mode === 'exam' && rules.noEarlySubmitInExam),
    },
  }
}
