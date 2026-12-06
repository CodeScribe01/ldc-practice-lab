/**
 * Rubric and result types — port of backend/src/LdcApp.Core/Efficiency/Rubric.cs. Results have the shape of the C#
 * records serialised with RubricJson.Options (camelCase, enums as camelCase strings, null members omitted).
 */

/** A single marked task of an efficiency paper (e.g. "1(अ) पहले पैराग्राफ को बोल्ड करें", 1 mark). */
export interface EfficiencyTaskSpec {
  code: string
  order: number
  instruction: string
  instructionEn?: string | null
  marks: number
  skill: string
  /** "all" (default: all checks must pass), "proportional" or "perCheck". Partial credit only if the rubric says so. */
  scoring?: string | null
  checks: RubricCheck[]
}

/**
 * A declarative check. Word kinds: run, para, cell, table, page, header, footer, pageNumber, replace.
 * Excel kinds: cellStyle, formula, value, sheet, colWidth, rowHeight, cellText.
 */
export interface RubricCheck {
  kind: string
  label?: string | null
  target?: CheckTarget | null
  prop?: string | null
  /** Any JSON value (C# JsonNode). */
  value?: unknown
  tolerance?: number | null
  marks?: number | null

  // Word replace
  find?: string | null
  replace?: string | null

  // Excel
  range?: string | null
  sheet?: string | null
  pattern?: string | null
  patterns?: string[] | null
  functions?: string[] | null
  /** JSON values (C# List&lt;JsonNode?&gt;). */
  values?: unknown[] | null
}

export interface CheckTarget {
  /** Block id ("p1", "t1"); null with scope = "document" means every paragraph. */
  block?: string | null
  scope?: string | null
  /** Restrict to occurrences of this word/phrase inside the block(s). */
  text?: string | null
  /** "all" (default) or a 1-based occurrence number. */
  occurrence?: string | null
  /** Table cell rows/cols (0-based, row 0 = header). Null = all. */
  rows?: number[] | null
  cols?: number[] | null
}

export type TaskOutcome = 'correct' | 'partial' | 'incorrect' | 'voided'

export interface CheckResult {
  label: string
  passed: boolean
  expected: string
  actual: string
  problem?: string
}

export interface TaskEvaluation {
  code: string
  order: number
  skill: string
  marksPossible: number
  marksAwarded: number
  outcome: TaskOutcome
  voidReason?: string
  checks: CheckResult[]
}

export interface IntegrityIssue {
  blockOrArea: string
  kind: string
  detail: string
}

export interface EfficiencyEvaluation {
  marks: number
  maxMarks: number
  tasks: TaskEvaluation[]
  issues: IntegrityIssue[]
  engineVersion: string
}

export interface EvaluationPolicy {
  /**
   * What to do when formatting that no task asked for is found on a paragraph/table:
   * "void-block-tasks" (default; official instruction: extra formatting/editing earns no marks) or "flag-only".
   */
  unrequestedFormatting?: string | null
}

export const DEFAULT_POLICY: Required<EvaluationPolicy> = { unrequestedFormatting: 'void-block-tasks' }

/** new CheckResult(...) with a null problem omitted, as RubricJson serialises it. */
export function checkResult(label: string, passed: boolean, expected: string, actual: string, problem: string | null): CheckResult {
  return problem === null ? { label, passed, expected, actual } : { label, passed, expected, actual, problem }
}
