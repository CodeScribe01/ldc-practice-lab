/**
 * Response shapes of the ASP.NET Core API (System.Text.Json web defaults: camelCase).
 * Keep in sync with backend/src/LdcApp.Api/{Endpoints,Services}.
 */
import type { WorkbookState, WordState } from '../features/efficiency/contract.ts'

// ------------------------------------------------------------------------------------------ Auth / profile

export interface Profile {
  category: string | null
  applyRelaxation: boolean
  preferredLanguage: 'en' | 'hi'
  theme: 'system' | 'light' | 'dark'
  dailyGoalMinutes: number
  hindiFontConfirmed: boolean
}

export interface Me {
  authenticated: true
  id: string
  email: string
  displayName: string
  roles: string[]
  createdAt: string
  profile: Profile
}

export type MeResponse = Me | { authenticated: false }

// ------------------------------------------------------------------------------------------ Exam cycle

export interface PaperSpec {
  number: number
  key: string
  title: string
  titleHi: string | null
  kind: 'typing' | 'efficiency'
  language: 'hi' | 'en'
  application: 'none' | 'word' | 'excel'
  durationSeconds: number
  maxMarks: number
  qualifyingMarks: number
  marksPerWord: number | null
  passageWords: number | null
  questions: number | null
  font: string | null
  keyboard: string | null
}

export interface WorkflowRules {
  confirmationSeconds: number
  confirmationSecondsVerified: boolean
  requirePassword: boolean
  autoConfirmOnTimeout: boolean
  autoConfirmVerified: boolean
  practiceTestSeconds: number
}

export interface EfficiencyRules {
  blocked: string[]
  allowUndo: boolean
  unrequestedFormatting: string
  unrequestedFormattingVerified: boolean
  submitGraceSeconds: number
}

export interface ExamCycleConfig {
  code: string
  name: string
  noticeReference: string | null
  noticeUrl: string | null
  noticeDate: string | null
  examDates: string | null
  papers: PaperSpec[]
  relaxation: { categories: string[]; upToPercent: number; interpretation: string; verified: boolean; note: string | null }
  rules: {
    typing: {
      backspaceUntilSpaceOrEnter: boolean
      blockAltAndCtrl: boolean
      noEarlySubmitInExam: boolean
      doubleSpacePolicy: string
      doubleSpacePolicyVerified: boolean
      minKeystrokeRatio: number
      submitGraceSeconds: number
    }
    efficiency: EfficiencyRules
    workflow: WorkflowRules
  }
  sources: Array<{ key: string; title: string; url: string | null; note?: string | null }>
}

export interface ExamCycleResponse {
  code: string
  name: string
  noticeReference: string | null
  noticeUrl: string | null
  noticeDate: string | null
  config: ExamCycleConfig
}

// ------------------------------------------------------------------------------------------ Papers / passages

/** Backend constants (Data/Entities.cs). PracticeExercise is shown to users as "Independent practice". */
export type Authenticity = 'OfficialOriginal' | 'VerifiedTranscription' | 'ModelPaper' | 'PracticeExercise'
export type PaperType = 'PreviousYear' | 'OfficialSample' | 'Model' | 'Practice'

export interface PaperListItem {
  slug: string
  title: string
  year: number | null
  setCode: string | null
  shift: string | null
  examDate: string | null
  paperNumber: number
  language: 'hi' | 'en'
  kind: 'typing' | 'efficiency'
  application: 'none' | 'word' | 'excel'
  difficulty: string | null
  paperType: PaperType
  authenticity: Authenticity
  authenticityNotes: string | null
  durationSeconds: number
  maxMarks: number
  qualifyingMarks: number
  isGenerated: boolean
  wordCount: number | null
  source: { title: string; url: string | null; kind: string } | null
  attempts: number
  /** The signed-in user's best marks on this paper (finished attempts only), or null if none. */
  bestMarks: number | null
}

export interface TaskDto {
  id: number
  code: string
  order: number
  instruction: string
  instructionEn: string | null
  marks: number
  skill: string
}

export interface PaperDetail {
  paper: PaperListItem
  source: { title: string; url: string | null; publisher: string | null; kind: string; notes: string | null } | null
  cycle: { code: string; name: string } | null
  tasks: TaskDto[]
  passage: { slug: string; title: string; wordCount: number; difficulty: string } | null
}

export interface PassageListItem {
  slug: string
  language: 'hi' | 'en'
  title: string
  difficulty: string
  topic: string | null
  wordCount: number
  authenticity: Authenticity
}

/** The list item, with the caller's own finished attempts on the passage. */
export interface PassageWithStats extends PassageListItem {
  attempts: number
  bestGrossWpm: number | null
  bestAccuracy: number | null
  lastAt: string | null
}

export interface PassageDto extends PassageListItem {
  /** English: plain text. Hindi: DevLys 010 keystroke text (ASCII). */
  text: string
  /** Hindi only: the Unicode Devanagari reading of the passage. */
  unicodeText: string | null
}

// ------------------------------------------------------------------------------------------ Typing attempts

export type TypingMode = 'learning' | 'practice' | 'timed' | 'exam'
export type AttemptStatus = 'in-progress' | 'submitted' | 'auto-submitted' | 'completed' | 'abandoned'
export const isFinalStatus = (s: AttemptStatus) => s !== 'in-progress'

export interface TypingRules {
  marksPerWord: number
  maxMarks: number
  qualifyingMarks: number
  officialQualifyingMarks: number
  relaxationApplied: boolean
  backspaceUntilSpaceOrEnter: boolean
  blockAltAndCtrl: boolean
  earlySubmitAllowed: boolean
}

export interface TypingAttempt {
  id: string
  mode: TypingMode
  status: AttemptStatus
  language: 'hi' | 'en'
  startedAt: string
  deadlineAt: string | null
  durationSeconds: number | null
  /** word (RSSB rule) | free | off */
  backspace: 'word' | 'free' | 'off'
  /** Hindi keyboard (null for English). The text is DevLys 010 keystrokes whatever the layout. */
  layout: 'devlys' | 'krutidev' | 'gail' | 'inscript' | null
  activeSeconds: number
  serverNow: string
  draftText: string
  keystrokes: number
  backspaces: number
  seq: number
  examAttemptId: string | null
  paperSlug: string | null
  passage: PassageDto
  rules: TypingRules
}

export interface SaveResult {
  accepted: boolean
  status: AttemptStatus
  seq: number
  serverNow: string
  reason: string | null
}

export type TypingOpKind = 'correct' | 'incorrect' | 'missed' | 'extra' | 'spacingMerged' | 'spacingSplit' | 'notAttempted'
export type TypingErrorType = 'none' | 'spelling' | 'case' | 'punctuation' | 'matra' | 'repeatedKeystroke' | 'spacing' | 'omission' | 'extraWord' | 'repeatedWord'

/** One alignment operation: k = kind, e = error class, ri/rc = passage word index/count, ti/tc = typed word index/count, x = expected, t = typed. */
export interface TypingOp {
  k: TypingOpKind
  e: TypingErrorType
  ri: number
  rc: number
  ti: number
  tc: number
  x: string
  t: string
}

export interface TypingResult {
  attemptId: string
  mode: TypingMode
  status: AttemptStatus
  language: 'hi' | 'en'
  startedAt: string
  submittedAt: string | null
  examAttemptId: string | null
  durationSeconds: number | null
  backspace: 'word' | 'free' | 'off'
  layout: 'devlys' | 'krutidev' | 'gail' | 'inscript' | null
  passage: { slug: string; title: string; text: string; unicodeText: string | null }
  paperSlug: string | null
  typedText: string
  keystrokeCount: number
  backspaceCount: number
  official: {
    marks: number
    maxMarks: number
    qualifyingMarks: number
    officialQualifyingMarks: number
    qualified: boolean
    correctWords: number
    marksPerWord: number | null
  }
  metrics: {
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
    accuracyPercent: number
    grossWpm: number
    netWpm: number
    elapsedSeconds: number
  }
  definitions: Record<string, string>
  errorCounts: Record<string, number>
  operations: TypingOp[]
  engineVersion: string
}

// ------------------------------------------------------------------------------------------ Efficiency attempts

export interface PaperSummary {
  slug: string
  title: string
  year: number | null
  setCode: string | null
  paperNumber: number
  language: 'hi' | 'en'
  kind: 'efficiency'
  application: 'word' | 'excel'
  paperType: PaperType
  authenticity: Authenticity
  authenticityNotes: string | null
  durationSeconds: number
  maxMarks: number
  qualifyingMarks: number
}

export type EfficiencyMode = 'guided' | 'exam' | 'lesson'
export type EfficiencyState = WordState | WorkbookState

export interface EfficiencyAttempt {
  id: string
  mode: EfficiencyMode
  status: AttemptStatus
  application: 'word' | 'excel'
  startedAt: string
  deadlineAt: string | null
  durationSeconds: number | null
  activeSeconds: number
  serverNow: string
  seq: number
  examAttemptId: string | null
  paper: PaperSummary
  qualifyingMarks: number
  relaxationApplied: boolean
  tasks: TaskDto[]
  template: EfficiencyState
  state: EfficiencyState | null
  events: unknown[]
  rules: EfficiencyRules
}

export interface CheckResult {
  label: string
  passed: boolean
  expected: string
  actual: string
  problem: string | null
}

export interface TaskEvaluation {
  code: string
  order: number
  skill: string
  instruction: string | null
  instructionEn?: string | null
  marksPossible: number
  marksAwarded: number
  outcome: 'correct' | 'partial' | 'incorrect' | 'voided'
  voidReason: string | null
  firstActionSeconds?: number | null
  checks: CheckResult[]
}

export interface IntegrityIssue {
  blockOrArea: string
  kind: string
  detail: string
}

export interface EfficiencyCheck {
  marks: number
  maxMarks: number
  issues: IntegrityIssue[]
  tasks: TaskEvaluation[]
}

export interface EfficiencyResult {
  attemptId: string
  mode: EfficiencyMode
  status: AttemptStatus
  application: 'word' | 'excel'
  startedAt: string
  submittedAt: string | null
  examAttemptId: string | null
  paper: PaperSummary
  marks: number
  maxMarks: number
  qualifyingMarks: number
  officialQualifyingMarks: number
  qualified: boolean
  issues: IntegrityIssue[]
  tasks: TaskEvaluation[]
  engineVersion: string
  state: EfficiencyState | null
  template: EfficiencyState
}

// ------------------------------------------------------------------------------------------ Exam simulation

export type StepStatus = 'pending' | 'in-progress' | 'awaiting-confirmation' | 'confirmed'

export interface ExamStep {
  index: number
  paperNumber: number
  paperSlug: string
  kind: 'typing' | 'efficiency'
  application: 'none' | 'word' | 'excel'
  language: 'hi' | 'en'
  attemptId: string | null
  status: StepStatus
  startedAt: string | null
  submittedAt: string | null
  confirmationDeadline: string | null
  confirmedAt: string | null
  autoConfirmed: boolean
  marks: number | null
  maxMarks: number | null
  qualifyingMarks: number | null
  qualified: boolean | null
}

export interface ExamAttempt {
  id: string
  status: AttemptStatus
  startedAt: string
  completedAt: string | null
  currentStep: number
  totalMarks: number | null
  qualifiedAll: boolean | null
  serverNow: string
  steps: ExamStep[]
  workflow: WorkflowRules
  papers: PaperSpec[]
}

export interface ExamListItem {
  id: string
  status: AttemptStatus
  startedAt: string
  completedAt: string | null
  currentStep: number
  totalMarks: number | null
  qualifiedAll: boolean | null
  steps: Array<{ paperNumber: number; status: StepStatus; marks: number | null; qualified: boolean | null }>
}

export interface ExamResult {
  id: string
  status: AttemptStatus
  startedAt: string
  completedAt: string | null
  totalMarks: number | null
  maxTotal: number
  qualifiedAll: boolean | null
  relaxationApplied: boolean
  rule: string
  cycle: { code: string; name: string; noticeUrl: string | null }
  rows: Array<{
    paperNumber: number
    subject: string
    subjectHi: string | null
    marks: number | null
    maxMarks: number
    qualifyingMarks: number
    officialQualifyingMarks: number
    qualified: boolean | null
    status: StepStatus
    attemptId: string | null
    kind: 'typing' | 'efficiency'
    paperSlug: string
  }>
}

// ------------------------------------------------------------------------------------------ Dashboard / analytics

export interface PaperState {
  number: number
  title: string
  titleHi: string | null
  attempts: number
  latestMarks: number | null
  maxMarks: number
  qualifyingMarks: number
  latestQualified: boolean | null
  averagePercent: number | null
  improvement: number | null
}

export interface Recommendation {
  priority: number
  title: string
  detail: string
  link: string
}

export interface TypingSummary {
  attempts: number
  latestNetWpm?: number
  latestAccuracy?: number
  latestMarks?: number | null
  averageNetWpm?: number
  averageAccuracy?: number
  bestNetWpm?: number
}

export interface HistoryItem {
  type: 'typing' | 'word' | 'excel' | 'exam'
  id: string
  language?: 'hi' | 'en'
  mode: string
  title: string
  at: string | null
  marks: number | null
  max: number
  qualified: boolean | null
  netWpm?: number
  accuracy?: number
  fullLength?: boolean
}

export interface ResumeItem {
  id: string
  kind: 'typing' | 'word' | 'excel' | 'exam'
  mode: string
  language: string
  title: string
  lastSavedAt: string
  deadlineAt: string | null
}

export interface Dashboard {
  displayName: string
  totalPracticeSessions: number
  completedMocks: number
  latestMock: {
    id: string
    completedAt: string
    totalMarks: number
    maxTotal: number
    qualifiedAll: boolean
    papers: Array<{ paperNumber: number; marks: number | null; maxMarks: number | null; qualified: boolean | null }>
  } | null
  papers: PaperState[]
  typing: { hindi: TypingSummary; english: TypingSummary }
  weakest: { number: number; title: string; reason: string } | null
  recommendations: Recommendation[]
  recent: HistoryItem[]
  activity: Array<{ date: string; sessions: number; minutes: number }>
  resume: ResumeItem[]
  qualifyingStreak: number
}

export interface TypingAnalytics {
  language: 'hi' | 'en'
  attempts: number
  series: Array<{
    id: string
    date: string
    mode: string
    netWpm: number
    grossWpm: number
    accuracy: number
    correct: number
    marks: number | null
    fullLength: boolean
    passageTitle: string
  }>
  errorTotals: Record<string, number>
  frequentMistakes: Array<{ expected: string; typed: string; count: number }>
  frequentlyMissed: Array<{ word: string; count: number }>
  difficultKeys: Array<{ key: string; count: number }>
  improvement: { earlierNetWpm: number; recentNetWpm: number; change: number } | null
}

export interface EfficiencyAnalytics {
  application: 'word' | 'excel'
  attempts: number
  series: Array<{ id: string; date: string; mode: string; marks: number; max: number; qualified: boolean; paperTitle: string; minutes: number }>
  bySkill: Array<{
    skill: string
    name: string
    nameHi: string | null
    attempts: number
    correct: number
    voided: number
    marksPossible: number
    marksAwarded: number
    accuracy: number
    avgFirstActionSeconds: number | null
  }>
  marksLost: Array<{ skill: string; name: string; lost: number }>
  problems: Array<{ problem: string; count: number }>
  averageMinutesPerPaper: number | null
}

export interface OverallAnalytics {
  papers: PaperState[]
  history: Array<{ paper: number; date: string; marks: number; max: number; qualified: boolean }>
  mocks: Array<{ id: string; completedAt: string; totalMarks: number; qualifiedAll: boolean; papers: Array<{ paperNumber: number; marks: number | null; qualified: boolean | null }> }>
  qualifyingStreak: number
  weakestSkills: Array<{ skill: string; accuracy: number; attempts: number }>
  weekly: Array<{ week: string; sessions: number; minutes: number; averageMarks: Record<string, number | null> }>
  recommendations: Recommendation[]
}

export interface HistoryPage {
  total: number
  page: number
  pageSize: number
  items: HistoryItem[]
}

// ------------------------------------------------------------------------------------------ Learning

export interface LessonListItem {
  slug: string
  track: 'word' | 'excel' | 'typing-hi' | 'typing-en'
  order: number
  title: string
  titleHi: string | null
  skillCode: string | null
  status: 'not-started' | 'started' | 'completed'
  bestScore: number | null
}

export interface LessonContent {
  code: string
  track: string
  titleEn: string
  titleHi: string
  whatEn: string
  whatHi: string
  ribbonEn?: string
  ribbonHi?: string
  stepsEn: string[]
  stepsHi: string[]
  tipEn?: string
  tipHi?: string
  [k: string]: unknown
}

export interface LessonDetail {
  slug: string
  track: LessonListItem['track']
  order: number
  title: string
  titleHi: string | null
  skillCode: string | null
  content: LessonContent
  progress: { status: string; bestScore: number | null; attempts: number; completedAt: string | null } | null
  previous: { slug: string; title: string; order: number } | null
  next: { slug: string; title: string; order: number } | null
}

export interface Skill {
  code: string
  application: string
  name: string
  nameHi: string | null
}
