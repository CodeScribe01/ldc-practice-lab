/** Pieces shared by the Word and Excel evaluators (WordEvaluator.Score, SameValue, LINQ Sum/OrderBy semantics). */
import { equalsIgnoreCase, mathRound } from './dotnet.ts'
import type { CheckResult, EfficiencyTaskSpec, EvaluationPolicy, RubricCheck, TaskEvaluation } from './types.ts'
import { convertToString, toDouble, type Actual } from './valueMatcher.ts'

export const checksOf = (task: EfficiencyTaskSpec): RubricCheck[] => task.checks ?? []

/** `undefined` (missing JSON member) and `null` are both C# null. */
export const nn = <T>(v: T | null | undefined): T | null => (v === undefined ? null : v)

/** policy ??= EvaluationPolicy.Default; policy.UnrequestedFormatting */
export function unrequestedMode(policy: EvaluationPolicy | null | undefined): string | null {
  if (policy === null || policy === undefined || policy.unrequestedFormatting === undefined) return 'void-block-tasks'
  return policy.unrequestedFormatting
}

/** Enumerable.Sum over doubles: sequential addition. */
export function sum(values: readonly number[]): number {
  let s = 0
  for (const v of values) s += v
  return s
}

/** tasks.OrderBy(t => t.Order) — a stable sort. */
export function orderTasks(tasks: readonly EfficiencyTaskSpec[]): EfficiencyTaskSpec[] {
  return tasks
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.order ?? 0) - (b.t.order ?? 0) || a.i - b.i)
    .map((x) => x.t)
}

/** WordEvaluator.Score (also used by the Excel evaluator). */
export function score(task: EfficiencyTaskSpec, checks: CheckResult[], voidReason: string | null): TaskEvaluation {
  const marks = task.marks ?? 0
  const result: Record<string, unknown> = {
    code: task.code === undefined ? '' : task.code,
    order: task.order ?? 0,
    skill: task.skill === undefined ? '' : task.skill,
    marksPossible: marks,
  }
  if (voidReason !== null) {
    Object.assign(result, { marksAwarded: 0, outcome: 'voided', voidReason, checks })
  } else {
    const passed = checks.filter((c) => c.passed).length
    let awarded: number
    switch (task.scoring === undefined ? 'all' : task.scoring) {
      case 'proportional':
        awarded = checks.length === 0 ? 0 : mathRound((marks * passed) / checks.length, 2)
        break
      case 'perCheck': {
        const specs = checksOf(task)
        awarded = 0
        for (let i = 0; i < Math.min(specs.length, checks.length); i++) {
          if (checks[i].passed) awarded += specs[i].marks ?? 0
        }
        break
      }
      default:
        awarded = checks.length > 0 && passed === checks.length ? marks : 0
        break
    }
    const outcome = awarded >= marks - 1e-9 && awarded > 0 ? 'correct' : awarded > 0 ? 'partial' : 'incorrect'
    Object.assign(result, { marksAwarded: awarded, outcome, checks })
  }
  // RubricJson omits null members.
  if (result.code === null) delete result.code
  if (result.skill === null) delete result.skill
  return result as unknown as TaskEvaluation
}

/** WordEvaluator.SameValue / ExcelEvaluator.SameValue (identical). */
export function sameValue(a: Actual, b: Actual): boolean {
  if (a === null || b === null) return isEmptyValue(a) && isEmptyValue(b)
  const x = toDouble(a)
  const y = toDouble(b)
  if (x !== null && y !== null) return Math.abs(x - y) < 0.01
  return equalsIgnoreCase(convertToString(a), convertToString(b))
}

function isEmptyValue(v: Actual): boolean {
  return v === null || v === false || (typeof v === 'string' && (v.length === 0 || v === 'none'))
}
