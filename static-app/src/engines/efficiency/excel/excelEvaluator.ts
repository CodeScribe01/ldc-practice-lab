/**
 * Port of backend/src/LdcApp.Core/Efficiency/Excel/ExcelEvaluator.cs — evaluates a submitted workbook against the
 * preloaded sheet and the task rubric.
 *
 * * Formula tasks are checked structurally (the formula's Excel R1C1 form must match an accepted pattern, so a
 *   correctly filled-down formula matches in every row) AND by the value our own formula engine computes.
 *   A number typed directly into a formula cell earns neither the formula nor the result marks.
 * * Changing preloaded table content (other than cells a task asks you to fill) voids every table task
 *   (official rule). Formatting nobody asked for voids table tasks under the default policy.
 */
import {
  columnIndex,
  columnName,
  expandRange as expandA1Range,
  functionsUsed,
  parseAddress,
  toAddress,
  toR1C1Pattern,
  tryParseFormula,
  type CellValue,
} from '../../formula/index.ts'
import { checksOf, nn, orderTasks, sameValue, score, sum, unrequestedMode } from '../common.ts'
import { equalsIgnoreCase, formatFixedHashes, format2, mathRound, parseInt32, toJsonString, toUpperInvariant, trim, trimQuotes } from '../dotnet.ts'
import { checkResult, type CheckResult, type EfficiencyEvaluation, type EfficiencyTaskSpec, type EvaluationPolicy, type IntegrityIssue, type RubricCheck, type TaskEvaluation } from '../types.ts'
import { describe, describeActual, matches, type Actual } from '../valueMatcher.ts'
import { CELL_STYLE_PROP_NAMES, contentKey, hasContent, SheetModel, styleGet, type CellModel, type WorkbookModel } from './workbookModel.ts'

export const EXCEL_ENGINE_VERSION = 'excel-eval-1.0'

const TABLE_CHECK_KINDS = new Set(['cellStyle', 'formula', 'value', 'cellText'])

function addAll(set: Set<string>, items: Iterable<string>): void {
  for (const x of items) set.add(x)
}

function allowedSet(map: Map<string, Set<string>>, key: string): Set<string> {
  let s = map.get(key)
  if (!s) map.set(key, (s = new Set<string>()))
  return s
}

export function evaluateExcel(
  template: WorkbookModel,
  submitted: WorkbookModel,
  tasks: readonly EfficiencyTaskSpec[],
  policy?: EvaluationPolicy | null,
): EfficiencyEvaluation {
  const mode = unrequestedMode(policy)
  const issues: IntegrityIssue[] = []
  const tSheet = template.sheets[0]
  const fSheet = submitted.sheets.length > 0 ? submitted.sheets[0] : new SheetModel()
  const values = fSheet.evaluate()

  // Cells that tasks ask the candidate to fill or edit.
  const editable = new Set<string>()
  const styleAllowed = new Map<string, Set<string>>()
  for (const check of tasks.flatMap(checksOf)) {
    if (check.kind === 'formula' || check.kind === 'value' || check.kind === 'cellText') {
      addAll(editable, expandRange(check.range, tSheet))
    }
    if (check.kind === 'cellStyle') {
      for (const a of expandRange(check.range, tSheet)) addAll(allowedSet(styleAllowed, a), relatedStyleProps(check.prop ?? ''))
      // Outside/all borders also touch the neighbouring cells' facing sides.
      if (check.prop === 'borders' || check.prop === 'outsideBorder') {
        for (const a of neighbours(expandRange(check.range, tSheet))) {
          addAll(allowedSet(styleAllowed, a), ['borderTop', 'borderBottom', 'borderLeft', 'borderRight'])
        }
      }
    }
  }
  // Cells the candidate fills may receive any formatting needed to match the paper (e.g. inherited from the fill handle).
  for (const a of editable) allowedSet(styleAllowed, a).add('*')

  // 1. Content integrity of the preloaded table.
  let modified: string | null = null
  for (const tc of tSheet.cells.values()) {
    if (!hasContent(tc) || editable.has(tc.address)) continue
    const fc = fSheet.cell(tc.address)
    if (contentKey(fc) !== contentKey(tc)) {
      modified = `cell ${tc.address} was changed from "${show(tc)}" to "${show(fc)}".`
      issues.push({ blockOrArea: tc.address, kind: 'content-changed', detail: 'The preloaded table was modified: ' + modified })
      break
    }
  }
  let strayEdit: string | null = null
  for (const fc of fSheet.cells.values()) {
    if (!hasContent(fc)) continue
    if (!editable.has(fc.address) && !hasContent(tSheet.cell(fc.address))) {
      strayEdit = `cell ${fc.address} was filled ("${show(fc)}") although no task asked for it.`
      issues.push({ blockOrArea: fc.address, kind: 'unrequested-edit', detail: strayEdit })
      break
    }
  }

  // 2. Unrequested formatting.
  let strayFormat: string | null = null
  const addresses = [...new Set([...tSheet.cells.keys(), ...fSheet.cells.keys()])]
  for (const a of addresses) {
    const ts = tSheet.cell(a).style
    const fs = fSheet.cell(a).style
    for (const p of CELL_STYLE_PROP_NAMES) {
      if (sameValue(styleGet(ts, p), styleGet(fs, p))) continue
      const allowed = styleAllowed.get(a)
      if (allowed && (allowed.has('*') || allowed.has(p))) continue
      strayFormat = `${p} of cell ${a} was changed to ${describeActual(styleGet(fs, p))}.`
      issues.push({ blockOrArea: a, kind: 'unrequested-formatting', detail: 'Formatting not asked for: ' + strayFormat })
      break
    }
    if (strayFormat !== null) break
  }
  for (const issue of sheetLevelChanges(tSheet, fSheet, tasks)) {
    issues.push({ blockOrArea: 'sheet', kind: 'unrequested-formatting', detail: issue })
  }

  // 3. Tasks.
  const results: TaskEvaluation[] = []
  for (const task of orderTasks(tasks)) {
    const tableTask = checksOf(task).some((c) => TABLE_CHECK_KINDS.has(c.kind))
    let voidReason: string | null = null
    const stray = strayFormat ?? strayEdit
    if (tableTask && modified !== null) {
      voidReason = 'Content changed — the preloaded table was modified: ' + modified
    } else if (tableTask && mode === 'void-block-tasks' && stray !== null) {
      voidReason = 'Formatting/editing not asked for — ' + stray
    }
    const checks = checksOf(task).map((c) => evaluateCheck(c, tSheet, fSheet, values))
    results.push(score(task, checks, voidReason))
  }

  return {
    marks: mathRound(sum(results.map((r) => r.marksAwarded)), 4),
    maxMarks: sum(tasks.map((t) => t.marks ?? 0)),
    tasks: results,
    issues,
    engineVersion: EXCEL_ENGINE_VERSION,
  }
}

function evaluateCheck(check: RubricCheck, tSheet: SheetModel, fSheet: SheetModel, values: Map<string, CellValue>): CheckResult {
  const label = check.label ?? `${check.range ?? check.prop ?? ''}: ${check.kind ?? ''}`
  const tolerance = nn(check.tolerance)
  switch (check.kind) {
    case 'cellStyle': {
      const cells = expandRange(check.range, tSheet)
      const expected = describe(check.value)
      if (check.prop === 'outsideBorder') return outsideBorder(check, label, cells, fSheet)
      let ok = 0
      let actual = ''
      for (const a of cells) {
        let v: Actual = check.prop === 'borders' ? allBorders(fSheet, a) : styleGet(fSheet.cell(a).style, check.prop ?? '')
        if (check.prop === 'fontColor' && v === null) v = '#000000'
        if (matches(check.value, v, tolerance)) ok++
        else actual = describeActual(v)
      }
      const pass = cells.length > 0 && ok === cells.length
      return checkResult(
        label,
        pass,
        expected,
        pass ? expected : actual,
        pass ? null : ok === 0 ? 'Not applied to the required cells.' : `Applied to only ${ok} of ${cells.length} cells — range selection mistake.`,
      )
    }
    case 'formula': {
      const cells = expandRange(check.range, tSheet)
      const rawPatterns = check.patterns ?? (check.pattern === null || check.pattern === undefined ? [] : [check.pattern])
      const patterns = rawPatterns.map((p) => ({ raw: p, r1c1: toR1C1Pattern(p, at(cells, 0)) }))
      const fns = check.functions ?? null
      let ok = 0
      let missing = 0
      let wrongFunction = 0
      let absolute = 0
      let parseErrors = 0
      let firstOk = false
      for (let i = 0; i < cells.length; i++) {
        const cell = fSheet.cell(cells[i])
        if (cell.formula === null) {
          missing++
          continue
        }
        if (!tryParseFormula(cell.formula).ok) {
          parseErrors++
          continue
        }
        const formula = cell.formula
        const actual = toR1C1Pattern(formula, cells[i])
        const match =
          patterns.length === 0
            ? (fns ?? []).every((f) => containsIgnoreCaseList(functionsUsed(formula), f))
            : patterns.some((p) => p.r1c1 === actual)
        if (match) {
          ok++
          if (i === 0) firstOk = true
          continue
        }
        const used = functionsUsed(formula)
        if (fns !== null && fns.length > 0 && !fns.every((f) => containsIgnoreCaseList(used, f))) {
          wrongFunction++
        } else if (formula.includes('$') && patterns.some((p) => stripAbsolute(p.r1c1, actual))) {
          absolute++
        }
      }
      const pass = cells.length > 0 && ok === cells.length
      let problem: string | null = null
      if (!pass) {
        if (missing === cells.length) problem = 'No formula — the value was typed directly (formula marks are not given for typed values).'
        else if (firstOk && missing > 0) problem = `Fill handle: the formula was not filled down to all ${cells.length} cells (${missing} without a formula).`
        else if (absolute > 0) problem = 'Wrong cell references: absolute ($) references stopped the formula adjusting when filled.'
        else if (wrongFunction > 0) problem = `Wrong function used (expected ${(fns ?? []).join('/')}).`
        else if (parseErrors > 0) problem = 'The formula could not be read.'
        else if (missing > 0) problem = `${missing} of ${cells.length} cells have no formula (typed as a value or left empty).`
        else problem = 'Wrong cell references in the formula.'
      }
      const sample = fSheet.cell(at(cells, 0)).formula ?? '(no formula)'
      return checkResult(
        label,
        pass,
        patterns.length > 0 ? patterns[0].raw + ' (filled down)' : 'formula using ' + (fns ?? []).join(', '),
        `${ok}/${cells.length} cells correct; ${cells[0]}: ${sample}`,
        problem,
      )
    }
    case 'value': {
      const cells = expandRange(check.range, tSheet)
      const requireFormula = check.prop !== 'anyInput'
      let ok = 0
      let firstWrong = ''
      for (let i = 0; i < cells.length; i++) {
        const cell = fSheet.cell(cells[i])
        const vals = check.values
        const expected = vals !== null && vals !== undefined && i < vals.length ? vals[i] : check.value
        const actual = values.has(cells[i]) ? (values.get(cells[i]) ?? null) : null
        const good = (!requireFormula || cell.formula !== null) && valueEquals(expected, actual, tolerance ?? 0.01)
        if (good) ok++
        else if (firstWrong.length === 0) {
          const exp = expected === null || expected === undefined ? '' : trimQuotes(toJsonString(expected))
          firstWrong = `${cells[i]} = ${display(actual)} (expected ${exp})`
        }
      }
      const pass = cells.length > 0 && ok === cells.length
      return checkResult(
        label,
        pass,
        'correct calculated results',
        pass ? 'all correct' : firstWrong,
        pass
          ? null
          : requireFormula && cells.every((a) => fSheet.cell(a).formula === null)
            ? 'No formula — result marks need the value to be calculated by a formula.'
            : `Calculated result is wrong in ${cells.length - ok} of ${cells.length} cells.`,
      )
    }
    case 'cellText': {
      const cells = expandRange(check.range, tSheet)
      const cell = fSheet.cell(at(cells, 0))
      const actual = values.has(cells[0]) ? display(values.get(cells[0]) ?? null) : ''
      const pass = matches(check.value, actual, tolerance) || (typeof check.value === 'string' && trim(check.value) === trim(actual))
      return checkResult(label, pass, describe(check.value), actual, pass ? null : hasContent(cell) ? 'Different text.' : 'Not entered.')
    }
    case 'sheet': {
      const actual = sheetProp(fSheet, check.prop ?? '')
      const pass = matches(check.value, actual, tolerance ?? defaultTolerance(check.prop))
      return checkResult(label, pass, describe(check.value), describeActual(actual), pass ? null : 'Not applied.')
    }
    case 'colWidth':
    case 'rowHeight': {
      const keys = dimensionKeys(check.range ?? '', check.kind === 'colWidth')
      let ok = 0
      let actual = ''
      for (const k of keys) {
        const v = check.kind === 'colWidth' ? fSheet.colWidth(k) : fSheet.rowHeight(parseInt32(k))
        actual = format2(v)
        if (matches(check.value, v, tolerance ?? 0.3)) ok++
      }
      const pass = keys.length > 0 && ok === keys.length
      return checkResult(label, pass, describe(check.value), actual, pass ? null : 'Not applied.')
    }
    default:
      return checkResult(label, false, '', '', `Unknown check kind '${check.kind ?? ''}'.`)
  }
}

/** list[index] with the C# ArgumentOutOfRangeException. */
function at<T>(list: readonly T[], index: number): T {
  if (index >= list.length) throw new RangeError('Index was out of range. Must be non-negative and less than the size of the collection.')
  return list[index]
}

function containsIgnoreCaseList(list: readonly string[], item: string): boolean {
  return list.some((x) => equalsIgnoreCase(x, item))
}

function outsideBorder(check: RubricCheck, label: string, cells: string[], sheet: SheetModel): CheckResult {
  if (cells.length === 0) throw new Error('Sequence contains no elements')
  const parsed = cells.map((c) => parseAddress(c))
  let minC = Infinity
  let maxC = -Infinity
  let minR = Infinity
  let maxR = -Infinity
  for (const a of parsed) {
    minC = Math.min(minC, a.col)
    maxC = Math.max(maxC, a.col)
    minR = Math.min(minR, a.row)
    maxR = Math.max(maxR, a.row)
  }
  let ok = 0
  let total = 0
  for (let c = minC; c <= maxC; c++) {
    total += 2
    if (matches(check.value, effectiveBorder(sheet, c, minR, 'top'), null)) ok++
    if (matches(check.value, effectiveBorder(sheet, c, maxR, 'bottom'), null)) ok++
  }
  for (let r = minR; r <= maxR; r++) {
    total += 2
    if (matches(check.value, effectiveBorder(sheet, minC, r, 'left'), null)) ok++
    if (matches(check.value, effectiveBorder(sheet, maxC, r, 'right'), null)) ok++
  }
  const pass = ok === total
  return checkResult(
    label,
    pass,
    'outside border ' + describe(check.value),
    `${ok}/${total} edges`,
    pass ? null : ok === 0 ? 'Not applied.' : 'Border applied to a different range — range selection mistake.',
  )
}

function effectiveBorder(sheet: SheetModel, col: number, row: number, side: 'top' | 'bottom' | 'left' | 'right'): string | null {
  const own = sheet.cell(toAddress(col, row)).style
  const value = side === 'top' ? own.borderTop : side === 'bottom' ? own.borderBottom : side === 'left' ? own.borderLeft : own.borderRight
  if (value !== null) return value
  if (side === 'top') return row > 0 ? sheet.cell(toAddress(col, row - 1)).style.borderBottom : null
  if (side === 'bottom') return sheet.cell(toAddress(col, row + 1)).style.borderTop
  if (side === 'left') return col > 0 ? sheet.cell(toAddress(col - 1, row)).style.borderRight : null
  return sheet.cell(toAddress(col + 1, row)).style.borderLeft
}

function allBorders(sheet: SheetModel, address: string): string | null {
  const a = parseAddress(address)
  const styles = (['top', 'bottom', 'left', 'right'] as const).map((s) => effectiveBorder(sheet, a.col, a.row, s))
  const allSet = styles.every((s) => s !== null)
  return allSet && new Set(styles).size === 1 ? styles[0] : allSet ? 'mixed' : null
}

function valueEquals(expected: unknown, actual: CellValue, tolerance: number): boolean {
  if (typeof expected === 'number') return typeof actual === 'number' && Math.abs(actual - expected) <= tolerance
  if (typeof expected === 'string') return typeof actual === 'string' && actual === expected
  if (typeof expected === 'boolean') return typeof actual === 'boolean' && actual === expected
  return false
}

function sheetLevelChanges(t: SheetModel, f: SheetModel, tasks: readonly EfficiencyTaskSpec[]): string[] {
  const out: string[] = []
  const asked = new Set(
    tasks
      .flatMap(checksOf)
      .filter((c) => c.kind === 'sheet' || c.kind === 'colWidth' || c.kind === 'rowHeight')
      .map((c) => (c.kind === 'sheet' ? (c.prop ?? '') : c.kind)),
  )
  const askedAny = (pred: (a: string) => boolean) => [...asked].some(pred)
  for (const prop of ['name', 'showGridlines', 'zoom', 'orientation', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'headerCenter', 'footerCenter']) {
    const differs = !sameValue(sheetProp(t, prop), sheetProp(f, prop))
    if (
      (differs &&
        !asked.has(prop) &&
        !(prop.startsWith('margin') && askedAny((a) => a.startsWith('margin'))) &&
        !(prop.startsWith('header') || prop.startsWith('footer'))) ||
      ((prop === 'headerCenter' || prop === 'footerCenter') &&
        differs &&
        !askedAny((a) => a.startsWith('header') || a.startsWith('footer') || a === 'pageNumber'))
    ) {
      if (differs) out.push(`Sheet setting '${prop}' was changed without a task asking for it.`)
    }
  }
  let widthsChanged = t.colWidths.size !== f.colWidths.size
  if (!widthsChanged) {
    for (const [k, v] of t.colWidths) {
      if (Math.abs(f.colWidth(k) - v) > 0.01) {
        widthsChanged = true
        break
      }
    }
  }
  if (widthsChanged && !asked.has('colWidth')) out.push('Column widths were changed (flagged only).')
  return out
}

function sheetProp(s: SheetModel, prop: string): Actual {
  switch (prop) {
    case 'name':
      return s.name
    case 'showGridlines':
      return s.showGridlines
    case 'zoom':
      return s.zoom
    case 'orientation':
      return s.orientation
    case 'paperSize':
      return s.paperSize
    case 'marginTop':
      return s.marginTop
    case 'marginBottom':
      return s.marginBottom
    case 'marginLeft':
      return s.marginLeft
    case 'marginRight':
      return s.marginRight
    case 'marginHeader':
      return s.marginHeader
    case 'marginFooter':
      return s.marginFooter
    case 'headerLeft':
      return s.header[0]
    case 'headerCenter':
      return s.header[1]
    case 'headerRight':
      return s.header[2]
    case 'footerLeft':
      return s.footer[0]
    case 'footerCenter':
      return s.footer[1]
    case 'footerRight':
      return s.footer[2]
    case 'pageNumber':
      return s.pageNumberLocation()
    default:
      return null
  }
}

function defaultTolerance(prop: string | null | undefined): number | null {
  return prop !== null && prop !== undefined && prop.startsWith('margin') ? 0.05 : null
}

function relatedStyleProps(prop: string): string[] {
  switch (prop) {
    case 'sub':
    case 'sup':
    case 'subscript':
    case 'superscript':
      return ['sub', 'sup']
    case 'borders':
    case 'outsideBorder':
      return ['borderTop', 'borderBottom', 'borderLeft', 'borderRight']
    case 'color':
      return ['fontColor']
    case 'hAlign':
      return ['hAlign', 'indent']
    case 'indent':
      return ['indent', 'hAlign']
    default:
      return [prop]
  }
}

// char.IsDigit / char.IsLetter per UTF-16 code unit (a lone surrogate is neither).
const DIGIT_RE = /^\p{Nd}$/u
const LETTER_RE = /^\p{L}$/u
const allChars = (s: string, re: RegExp) => {
  for (let i = 0; i < s.length; i++) if (!re.test(s[i])) return false
  return true
}

/** Expands "A1:E1", "F2:F7", a whole column "B" or a whole row "1" (limited to the template's used range). */
export function expandRange(range: string | null | undefined, template: SheetModel): string[] {
  if (range === null || range === undefined || trim(range).length === 0) return []
  const r = toUpperInvariant(range.replaceAll('$', ''))
  const used = template.usedRange() ?? { minCol: 0, minRow: 0, maxCol: 0, maxRow: 0 }
  if (allChars(r, DIGIT_RE) || (r.includes(':') && r.split(':').every((p) => allChars(p, DIGIT_RE)))) {
    const parts = r.split(':')
    const r1 = parseInt32(parts[0]) - 1
    const r2 = parseInt32(parts[parts.length - 1]) - 1
    return expandA1Range(`${toAddress(used.minCol, r1)}:${toAddress(used.maxCol, r2)}`)
  }
  if (allChars(r, LETTER_RE) || (r.includes(':') && r.split(':').every((p) => allChars(p, LETTER_RE)))) {
    const parts = r.split(':')
    const c1 = columnIndex(parts[0])
    const c2 = columnIndex(parts[parts.length - 1])
    return expandA1Range(`${toAddress(c1, used.minRow)}:${toAddress(c2, used.maxRow)}`)
  }
  return expandA1Range(r)
}

function dimensionKeys(range: string, columns: boolean): string[] {
  const parts = toUpperInvariant(range.replaceAll('$', '')).split(':')
  const span = (a: number, b: number) => {
    const count = b - a + 1
    if (count < 0) throw new RangeError("Count must be non-negative. (Parameter 'count')")
    return Array.from({ length: count }, (_, k) => a + k)
  }
  if (columns) {
    return span(columnIndex(parts[0]), columnIndex(parts[parts.length - 1])).map((c) => columnName(c))
  }
  return span(parseInt32(parts[0]), parseInt32(parts[parts.length - 1])).map((r) => String(r))
}

function* neighbours(cells: string[]): Generator<string> {
  for (const a of cells) {
    const p = parseAddress(a)
    if (p.row > 0) yield toAddress(p.col, p.row - 1)
    yield toAddress(p.col, p.row + 1)
    if (p.col > 0) yield toAddress(p.col - 1, p.row)
    yield toAddress(p.col + 1, p.row)
  }
}

const REF_RE = /R(\[-?\p{Nd}+\]|\p{Nd}+)?C(\[-?\p{Nd}+\]|\p{Nd}+)?/gu

/** An absolute reference like R2C4 instead of RC[-2]: same shape apart from the reference style. */
function stripAbsolute(expectedR1C1: string, actualR1C1: string): boolean {
  return expectedR1C1.replace(REF_RE, 'REF') === actualR1C1.replace(REF_RE, 'REF')
}

function show(c: CellModel): string {
  return c.formula ?? (c.value === null ? '' : display(c.value))
}

function display(v: CellValue): string {
  if (v === null) return ''
  if (typeof v === 'number') return formatFixedHashes(v, 10)
  if (typeof v === 'string') return v
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return v.error
}
