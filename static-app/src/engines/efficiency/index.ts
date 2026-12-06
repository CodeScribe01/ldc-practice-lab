/**
 * Word / Excel efficiency-test evaluator — a TypeScript port of backend/src/LdcApp.Core/Efficiency
 * (Rubric.cs, ValueMatcher.cs, Word/WordDocument.cs, Word/WordEvaluator.cs, Excel/WorkbookModel.cs,
 * Excel/ExcelEvaluator.cs). The C# code is authoritative; efficiency-cases.json holds results produced by it and
 * efficiency.vectors.test.ts checks that this port returns identical results.
 *
 * The result has the shape of the C# EfficiencyEvaluation serialised with RubricJson.Options (camelCase, outcome as a
 * camelCase string, null members such as voidReason / problem omitted).
 */
import { evaluateExcel } from './excel/excelEvaluator.ts'
import { parseWorkbook } from './excel/workbookModel.ts'
import type { EfficiencyEvaluation, EfficiencyTaskSpec, EvaluationPolicy } from './types.ts'
import { evaluateWord } from './word/wordEvaluator.ts'
import { parseWordDocument } from './word/wordDocument.ts'

export type {
  CheckResult,
  CheckTarget,
  EfficiencyEvaluation,
  EfficiencyTaskSpec,
  EvaluationPolicy,
  IntegrityIssue,
  RubricCheck,
  TaskEvaluation,
  TaskOutcome,
} from './types.ts'
export { DEFAULT_POLICY } from './types.ts'
export { WORD_ENGINE_VERSION } from './word/wordEvaluator.ts'
export { EXCEL_ENGINE_VERSION } from './excel/excelEvaluator.ts'

/**
 * Evaluates a Word or Excel attempt.
 *
 * Mirrors `WordEvaluator.Evaluate(WordDocument.Parse(template), WordDocument.Parse(submitted), tasks, policy)` and
 * `ExcelEvaluator.Evaluate(WorkbookModel.Parse(template), WorkbookModel.Parse(submitted), tasks, policy)`.
 * `template` is the paper's `document` (Word) or `spreadsheet` (Excel); `submitted` the candidate's state of the same
 * shape (features/efficiency/contract.ts). Pass `tasks` sorted by `order`, as the API does (EfficiencyAttemptService.ToSpecs).
 * Throws when a document cannot be read or a rubric is malformed (the C# code throws in the same situations).
 */
export function evaluateEfficiency(
  application: 'word' | 'excel',
  template: unknown,
  submitted: unknown,
  tasks: EfficiencyTaskSpec[],
  policy?: EvaluationPolicy,
): EfficiencyEvaluation {
  if (application === 'word') return evaluateWord(parseWordDocument(template), parseWordDocument(submitted), tasks, policy)
  if (application === 'excel') return evaluateExcel(parseWorkbook(template), parseWorkbook(submitted), tasks, policy)
  throw new Error('Not an efficiency paper.')
}
