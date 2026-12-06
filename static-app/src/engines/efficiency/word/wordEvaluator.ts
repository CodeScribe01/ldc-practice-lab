/**
 * Port of backend/src/LdcApp.Core/Efficiency/Word/WordEvaluator.cs — evaluates a submitted Word-simulator document
 * against the preloaded template and the paper's task rubric.
 *
 * Official rules implemented (docs/official-exam-spec.md, section ख):
 * * if the pre-typed content of a paragraph/table is changed or deleted beyond what a task asks for, no task on
 *   that paragraph/table earns marks ("content integrity");
 * * formatting/editing that no task asks for earns no marks; by default every task on the affected paragraph/table
 *   is voided (configurable through EvaluationPolicy.unrequestedFormatting).
 */
import { checksOf, nn, orderTasks, sameValue, score, sum, unrequestedMode } from '../common.ts'
import { isWhiteSpace, mathRound, parseInt32, trim, tryParseInt } from '../dotnet.ts'
import {
  checkResult,
  type CheckResult,
  type CheckTarget,
  type EfficiencyEvaluation,
  type EfficiencyTaskSpec,
  type EvaluationPolicy,
  type IntegrityIssue,
  type RubricCheck,
  type TaskEvaluation,
} from '../types.ts'
import { describe, describeActual, matches, type Actual } from '../valueMatcher.ts'
import {
  cellText,
  charProps,
  paragraphText,
  type ParagraphBlock,
  type ParaProps,
  type RunProps,
  type TableBlock,
  type TableCellData,
  type TableProps,
  type WordBlock,
  type WordDocument,
} from './wordDocument.ts'

export const WORD_ENGINE_VERSION = 'word-eval-1.0'

const RUN_PROP_NAMES = ['bold', 'italic', 'underline', 'strike', 'subscript', 'superscript', 'shadow', 'highlight', 'fontSize', 'color', 'fontFamily']
const PARA_PROP_NAMES = ['align', 'indentLeft', 'indentRight', 'firstLine', 'lineSpacing', 'spaceBefore', 'spaceAfter', 'shading']

type Rule = readonly [find: string, replace: string]
interface ReplaceRule {
  block: string | null
  find: string
  replace: string
}

export function evaluateWord(
  template: WordDocument,
  submitted: WordDocument,
  tasks: readonly EfficiencyTaskSpec[],
  policy?: EvaluationPolicy | null,
): EfficiencyEvaluation {
  const unrequestedPolicy = unrequestedMode(policy)
  const issues: IntegrityIssue[] = []
  const replaceRules = collectReplaceRules(tasks)

  // 1. Match blocks by id and check content integrity.
  const finalById = new Map<string, WordBlock[]>()
  const orphanBlocks: { index: number; block: WordBlock }[] = []
  for (let i = 0; i < submitted.blocks.length; i++) {
    const b = submitted.blocks[i]
    if (b.blockId === null || b.blockId === '') {
      orphanBlocks.push({ index: i, block: b })
      continue
    }
    let list = finalById.get(b.blockId)
    if (!list) finalById.set(b.blockId, (list = []))
    list.push(b)
  }

  const modified = new Map<string, string>()
  const pairs = new Map<string, { template: WordBlock; final: WordBlock }>()
  for (const tb of template.blocks) {
    const id = tb.blockId ?? ''
    const label = blockLabel(template, id)
    const candidates = finalById.get(id)
    if (!candidates || candidates.length === 0) {
      modified.set(id, `${label} was deleted.`)
      issues.push({ blockOrArea: id, kind: 'deleted', detail: modified.get(id) ?? '' })
      continue
    }
    if (candidates.length > 1) {
      modified.set(id, `${label} was split into ${candidates.length} parts (Enter was pressed inside it).`)
      issues.push({ blockOrArea: id, kind: 'split', detail: modified.get(id) ?? '' })
      continue
    }
    const fb = candidates[0]
    const problem = compareContent(tb, fb, rulesFor(replaceRules, id))
    if (problem !== null) {
      modified.set(id, `${label}: ${problem}`)
      issues.push({ blockOrArea: id, kind: 'content-changed', detail: modified.get(id) ?? '' })
      continue
    }
    pairs.set(id, { template: tb, final: fb })
  }

  for (const { index, block } of orphanBlocks) {
    const text = block.type === 'paragraph' ? trim(paragraphText(block)) : '(table)'
    const previousId = previousBlockId(submitted, index)
    if (text.length === 0) {
      issues.push({
        blockOrArea: previousId ?? 'document',
        kind: 'empty-paragraph-inserted',
        detail: `An empty paragraph was inserted${previousId === null ? '' : ' after ' + blockLabel(template, previousId)}.`,
      })
    } else if (previousId !== null && !modified.has(previousId)) {
      modified.set(previousId, `${blockLabel(template, previousId)}: new text was inserted after it ("${shorten(text)}").`)
      pairs.delete(previousId)
      issues.push({ blockOrArea: previousId, kind: 'content-inserted', detail: modified.get(previousId) ?? '' })
    }
  }

  // 2. Formatting differences on intact blocks, and which of them tasks allow.
  const allowance = new Allowance()
  for (const task of tasks) {
    for (const check of checksOf(task)) allowance.register(template, check)
  }

  const unrequested = new Map<string, string>()
  for (const [id, pair] of pairs) {
    const stray = findUnrequestedFormatting(id, pair.template, pair.final, rulesFor(replaceRules, id), allowance)
    if (stray !== null) {
      unrequested.set(id, `${blockLabel(template, id)}: ${stray}`)
      issues.push({ blockOrArea: id, kind: 'unrequested-formatting', detail: unrequested.get(id) ?? '' })
    }
  }
  for (const pageChange of findUnrequestedPageChanges(template, submitted, allowance)) {
    issues.push({ blockOrArea: 'page', kind: 'unrequested-formatting', detail: pageChange })
  }

  // 3. Evaluate tasks.
  const results: TaskEvaluation[] = []
  for (const task of orderTasks(tasks)) {
    const blocks = targetBlocks(template, task)
    let voidReason: string | null = null
    for (const b of blocks) {
      const why = modified.get(b)
      if (why !== undefined) {
        voidReason = 'Content changed — ' + why
        break
      }
      const stray = unrequested.get(b)
      if (unrequestedPolicy === 'void-block-tasks' && stray !== undefined) {
        voidReason = 'Formatting not asked for — ' + stray
        break
      }
    }

    const checkResults = checksOf(task).map((c) => evaluateCheck(c, template, submitted, finalById, replaceRules))
    results.push(score(task, checkResults, voidReason))
  }

  const total = mathRound(sum(results.map((r) => r.marksAwarded)), 4)
  const max = sum(tasks.map((t) => t.marks ?? 0))
  return { marks: total, maxMarks: max, tasks: results, issues, engineVersion: WORD_ENGINE_VERSION }
}

// ----------------------------------------------------------------------------------------------------------
// Content integrity

function collectReplaceRules(tasks: readonly EfficiencyTaskSpec[]): ReplaceRule[] {
  const rules: ReplaceRule[] = []
  for (const task of tasks) {
    for (const check of checksOf(task)) {
      if (check.kind === 'replace' && check.find !== null && check.find !== undefined && check.find !== '') {
        rules.push({ block: nn(check.target?.block), find: check.find, replace: check.replace ?? '' })
      }
    }
  }
  return rules
}

function rulesFor(rules: ReplaceRule[], blockId: string): Rule[] {
  return rules.filter((r) => r.block === null || r.block === blockId).map((r) => [r.find, r.replace] as const)
}

function compareContent(template: WordBlock, final: WordBlock, rules: Rule[]): string | null {
  if (template.type === 'paragraph') {
    if (final.type !== 'paragraph') return 'was replaced by a different kind of content.'
    const tText = paragraphText(template)
    const fText = paragraphText(final)
    return mapChars(tText, fText, rules) === null ? describeTextChange(tText, fText) : null
  }
  if (final.type !== 'table') return 'was replaced by a different kind of content.'
  const tt = template
  const ft = final
  if (tt.rows.length !== ft.rows.length) return `row count changed from ${tt.rows.length} to ${ft.rows.length}.`
  for (let r = 0; r < tt.rows.length; r++) {
    if (tt.rows[r].length !== ft.rows[r].length) {
      return `row ${r + 1} now has ${ft.rows[r].length} cells instead of ${tt.rows[r].length}.`
    }
    for (let c = 0; c < tt.rows[r].length; c++) {
      const a = cellText(tt.rows[r][c])
      const b = cellText(ft.rows[r][c])
      if (mapChars(a, b, rules) === null) {
        return `cell (row ${r + 1}, column ${c + 1}) text changed: ${describeTextChange(a, b)}`
      }
    }
  }
  return null
}

function describeTextChange(expected: string, actual: string): string {
  let i = 0
  while (i < expected.length && i < actual.length && expected.charCodeAt(i) === actual.charCodeAt(i)) i++
  const start = Math.max(0, i - 12)
  const exp = shorten(expected.slice(start, start + Math.min(30, expected.length - start)))
  const actStart = Math.min(start, actual.length)
  const act = shorten(actual.slice(actStart, actStart + Math.min(30, Math.max(0, actual.length - start))))
  return `text differs from the original near "${exp}" (now "${act}").`
}

/**
 * Maps every character of `final` to the template character it came from, allowing any subset of occurrences of the
 * replace rules to have been applied. Returns null when the final text cannot be produced from the template that way
 * (i.e. the content was modified).
 */
export function mapChars(template: string, final: string, rules: readonly Rule[]): number[] | null {
  if (template === final) return Array.from({ length: final.length }, (_, k) => k)
  if (rules.length === 0) return null

  const width = final.length + 1
  const key = (i: number, j: number) => i * width + j
  // parent: key -> [pi, pj, kind]
  const parent = new Map<number, readonly [number, number, number]>()
  const stack: [number, number][] = [[0, 0]]
  parent.set(key(0, 0), [-1, -1, -1])
  while (stack.length > 0) {
    const [i, j] = stack.pop() as [number, number]
    if (i === template.length && j === final.length) {
      const map = new Array<number>(final.length).fill(0)
      let ci = i
      let cj = j
      while (!(ci === 0 && cj === 0)) {
        const [pi, pj, kind] = parent.get(key(ci, cj)) as readonly [number, number, number]
        if (kind === -2) {
          map[pj] = pi
        } else {
          for (let q = pj; q < cj; q++) map[q] = pi
        }
        ci = pi
        cj = pj
      }
      return map
    }
    for (let r = rules.length - 1; r >= 0; r--) {
      const [find, replace] = rules[r]
      if (
        find.length > 0 &&
        template.startsWith(find, i) &&
        i + find.length <= template.length &&
        j + replace.length <= final.length &&
        final.startsWith(replace, j)
      ) {
        const ni = i + find.length
        const nj = j + replace.length
        const k = key(ni, nj)
        if (!parent.has(k)) {
          parent.set(k, [i, j, r])
          stack.push([ni, nj])
        }
      }
    }
    if (i < template.length && j < final.length && template.charCodeAt(i) === final.charCodeAt(j)) {
      const k = key(i + 1, j + 1)
      if (!parent.has(k)) {
        parent.set(k, [i, j, -2])
        stack.push([i + 1, j + 1])
      }
    }
  }
  return null
}

// ----------------------------------------------------------------------------------------------------------
// Unrequested formatting

function getOrAdd<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  let v = map.get(key)
  if (v === undefined) {
    v = create()
    map.set(key, v)
  }
  return v
}

class Allowance {
  // key: paragraph key "blockId|row|col|p" -> char index -> allowed run props ("*" = any)
  readonly run = new Map<string, Map<number, Set<string>>>()
  readonly para = new Map<string, Set<string>>()
  readonly cell = new Map<string, Set<string>>()
  readonly table = new Map<string, Set<string>>()
  readonly page = new Set<string>()

  register(template: WordDocument, check: RubricCheck): void {
    const prop = check.prop ?? ''
    switch (check.kind) {
      case 'run':
        for (const { key, paragraph } of resolveParagraphs(template, check.target)) {
          const chars = getOrAdd(this.run, key, () => new Map<number, Set<string>>())
          for (const idx of targetChars(paragraphText(paragraph), check.target)) {
            const set = getOrAdd(chars, idx, () => new Set<string>())
            for (const p of relatedRunProps(prop)) set.add(p)
          }
        }
        break
      case 'para':
        for (const { key } of resolveParagraphs(template, check.target)) {
          getOrAdd(this.para, key, () => new Set<string>()).add(prop)
        }
        break
      case 'cell':
        for (const key of resolveCellKeys(template, check.target)) {
          getOrAdd(this.cell, key, () => new Set<string>()).add(prop)
        }
        break
      case 'table': {
        const tb = check.target?.block
        if (tb !== null && tb !== undefined) {
          const set = getOrAdd(this.table, tb, () => new Set<string>())
          set.add(prop)
          if (prop.startsWith('border')) {
            for (const p of ['borderStyle', 'borderScope', 'borderColor']) set.add(p)
          }
        }
        break
      }
      case 'page':
        this.page.add(prop)
        if (prop.startsWith('border')) {
          for (const p of ['borderStyle', 'borderColor', 'borderWidth']) this.page.add(p)
        }
        if (prop.startsWith('margin')) {
          for (const p of ['marginTop', 'marginBottom', 'marginLeft', 'marginRight']) this.page.add(p)
        }
        break
      case 'header':
      case 'footer':
      case 'pageNumber':
        this.page.add(check.kind)
        break
    }
  }
}

function relatedRunProps(prop: string): string[] {
  if (prop === 'clear') return ['*']
  if (prop === 'subscript' || prop === 'superscript') return ['subscript', 'superscript']
  return [prop]
}

function findUnrequestedFormatting(id: string, template: WordBlock, final: WordBlock, rules: Rule[], allowance: Allowance): string | null {
  const pairs: { key: string; t: ParagraphBlock; f: ParagraphBlock }[] = []
  if (template.type === 'paragraph' && final.type === 'paragraph') {
    pairs.push({ key: paragraphKey(id, -1, -1, -1), t: template, f: final })
  } else if (template.type === 'table' && final.type === 'table') {
    const tt = template
    const ft = final
    for (const prop of diffTableProps(tt.props, ft.props)) {
      if (!allowance.table.get(id)?.has(prop)) {
        return `table ${prop} changed to ${describeActual(tableProp(ft.props, prop))}.`
      }
    }
    for (let r = 0; r < tt.rows.length; r++) {
      for (let c = 0; c < tt.rows[r].length; c++) {
        const tc = tt.rows[r][c]
        const fc = ft.rows[r][c]
        const cellKey = `${id}|${r}|${c}`
        for (const prop of diffCellProps(tc, fc)) {
          if (!allowance.cell.get(cellKey)?.has(prop)) {
            return `cell (row ${r + 1}, column ${c + 1}) ${prop} changed.`
          }
        }
        for (let p = 0; p < Math.min(tc.paragraphs.length, fc.paragraphs.length); p++) {
          pairs.push({ key: paragraphKey(id, r, c, p), t: tc.paragraphs[p], f: fc.paragraphs[p] })
        }
      }
    }
  }

  for (const { key, t, f } of pairs) {
    for (const prop of diffParaProps(t.props, f.props)) {
      if (!allowance.para.get(key)?.has(prop)) {
        return `paragraph ${prop} changed to ${describeActual(paraProp(f.props, prop))}.`
      }
    }
    const map = mapChars(paragraphText(t), paragraphText(f), rules)
    if (map === null) continue
    const tProps = charProps(t)
    const fProps = charProps(f)
    const fText = paragraphText(f)
    const allowedChars = allowance.run.get(key)
    for (let j = 0; j < fProps.length; j++) {
      if (isWhiteSpace(fText.charCodeAt(j))) continue
      const ti = map[j]
      if (ti < 0 || ti >= tProps.length) continue
      for (const prop of diffRunProps(tProps[ti], fProps[j])) {
        const allowed = allowedChars?.get(ti)
        if (allowed === undefined || !(allowed.has('*') || allowed.has(prop))) {
          return `${prop} was applied to "${shorten(wordAround(fText, j))}".`
        }
      }
    }
  }
  return null
}

function findUnrequestedPageChanges(t: WordDocument, f: WordDocument, allowance: Allowance): string[] {
  const out: string[] = []
  for (const prop of ['size', 'orientation', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'color', 'borderStyle', 'borderColor']) {
    const a = pageProp(t, prop)
    const b = pageProp(f, prop)
    if (!sameValue(a, b) && !allowance.page.has(prop)) {
      out.push(`Page ${prop} was changed to ${describeActual(b)} without a task asking for it.`)
    }
  }
  if ((t.header.text !== f.header.text || t.header.align !== f.header.align) && !allowance.page.has('header')) {
    out.push('The header was changed without a task asking for it.')
  }
  if ((t.footer.text !== f.footer.text || t.footer.align !== f.footer.align) && !allowance.page.has('footer')) {
    out.push('The footer was changed without a task asking for it.')
  }
  const samePageNumber =
    t.pageNumber === null || f.pageNumber === null
      ? t.pageNumber === f.pageNumber
      : t.pageNumber.position === f.pageNumber.position && t.pageNumber.align === f.pageNumber.align
  if (!samePageNumber && !allowance.page.has('pageNumber')) {
    out.push('Page numbers were changed without a task asking for it.')
  }
  return out
}

function diffRunProps(a: RunProps, b: RunProps): string[] {
  return RUN_PROP_NAMES.filter((p) => !sameValue(runProp(a, p, null), runProp(b, p, null)))
}

function diffParaProps(a: ParaProps, b: ParaProps): string[] {
  return PARA_PROP_NAMES.filter((p) => !sameValue(paraProp(a, p), paraProp(b, p)))
}

function diffTableProps(a: TableProps, b: TableProps): string[] {
  return ['align', 'borderStyle', 'borderScope', 'borderColor'].filter((p) => !sameValue(tableProp(a, p), tableProp(b, p)))
}

function diffCellProps(a: TableCellData, b: TableCellData): string[] {
  const out: string[] = []
  if (!sameValue(a.background, b.background)) out.push('background')
  if (!sameValue(a.vAlign, b.vAlign)) out.push('vAlign')
  return out
}

// ----------------------------------------------------------------------------------------------------------
// Check evaluation

function evaluateCheck(
  check: RubricCheck,
  template: WordDocument,
  final: WordDocument,
  finalById: Map<string, WordBlock[]>,
  replaceRules: ReplaceRule[],
): CheckResult {
  const label = check.label ?? defaultLabel(check)
  const expected = describe(check.value)
  const tolerance = nn(check.tolerance)
  switch (check.kind) {
    case 'run': {
      let total = 0
      let satisfied = 0
      const wrong = new Map<string, number>()
      for (const { key, paragraph: tParagraph } of resolveParagraphs(template, check.target)) {
        const fParagraph = findFinalParagraph(finalById, key)
        if (fParagraph === null) {
          return checkResult(label, false, expected, 'content missing', 'The target text no longer exists.')
        }
        const props = charProps(fParagraph)
        const text = paragraphText(fParagraph)
        const tText = paragraphText(tParagraph)
        const map = mapChars(tText, text, rulesFor(replaceRules, key.split('|')[0])) ?? Array.from({ length: text.length }, (_, k) => k)
        const targetSet = new Set(targetChars(tText, check.target))
        for (let j = 0; j < text.length; j++) {
          if (isWhiteSpace(text.charCodeAt(j)) || map[j] < 0 || !targetSet.has(map[j])) continue
          total++
          const actual = runProp(props[j], check.prop ?? '', final)
          if (matches(check.value, actual, tolerance)) {
            satisfied++
          } else {
            const a = describeActual(actual)
            wrong.set(a, (wrong.get(a) ?? 0) + 1)
          }
        }
      }
      if (total === 0) {
        return checkResult(label, false, expected, 'target not found', 'The target text was not found in the document.')
      }
      const pass = satisfied === total
      let actualText = expected
      if (!pass) {
        let best = -1
        for (const [k, v] of wrong) {
          if (v > best) {
            best = v
            actualText = k
          }
        }
      }
      const problem = pass
        ? null
        : satisfied === 0
          ? 'Not applied to the target.'
          : `Applied to only part of the target (${satisfied} of ${total} characters) — check your selection.`
      return checkResult(label, pass, expected, actualText, problem)
    }
    case 'para': {
      const targets = [...resolveParagraphs(template, check.target)]
      let ok = 0
      let actual = ''
      for (const { key } of targets) {
        const f = findFinalParagraph(finalById, key)
        const value = f === null ? null : paraProp(f.props, check.prop ?? '')
        actual = describeActual(value)
        if (f !== null && matches(check.value, value, tolerance ?? defaultTolerance(check.prop))) ok++
      }
      const pass = targets.length > 0 && ok === targets.length
      return checkResult(label, pass, expected, pass ? expected : actual, pass ? null : ok > 0 ? `Applied to only ${ok} of ${targets.length} paragraphs.` : 'Not applied.')
    }
    case 'cell': {
      const keys = [...resolveCellKeys(template, check.target)]
      let ok = 0
      let actual = ''
      for (const key of keys) {
        const parts = key.split('|')
        const cell = findFinalCell(finalById, parts[0], parseInt32(parts[1]), parseInt32(parts[2]))
        const value = cell === null ? null : check.prop === 'vAlign' ? cell.vAlign : cell.background
        actual = describeActual(value)
        if (cell !== null && matches(check.value, value, tolerance)) ok++
      }
      const pass = keys.length > 0 && ok === keys.length
      return checkResult(label, pass, expected, pass ? expected : actual, pass ? null : ok > 0 ? `Applied to only ${ok} of ${keys.length} cells — check your selection.` : 'Not applied.')
    }
    case 'table': {
      const id = check.target?.block
      const first = id !== null && id !== undefined ? finalById.get(id)?.[0] : undefined
      const table = first !== undefined && first.type === 'table' ? first : null
      const value = table === null ? null : tableProp(table.props, check.prop ?? '')
      const pass = table !== null && matches(check.value, value, tolerance)
      return checkResult(label, pass, expected, describeActual(value), pass ? null : 'Not applied.')
    }
    case 'page': {
      const value = pageProp(final, check.prop ?? '')
      const pass = matches(check.value, value, tolerance ?? defaultTolerance(check.prop))
      return checkResult(label, pass, expected, describeActual(value), pass ? null : 'Not applied.')
    }
    case 'header':
    case 'footer': {
      const hf = check.kind === 'header' ? final.header : final.footer
      const value = check.prop === 'align' ? hf.align : hf.text
      const pass = matches(check.value, value, tolerance)
      return checkResult(label, pass, expected, describeActual(value), pass ? null : 'Not applied.')
    }
    case 'pageNumber': {
      const value: Actual =
        final.pageNumber === null ? null : check.prop === 'align' ? final.pageNumber.align : check.prop === 'position' ? final.pageNumber.position : true
      const pass = matches(check.value, value, tolerance)
      return checkResult(label, pass, expected, describeActual(value), pass ? null : 'Not applied.')
    }
    case 'replace': {
      const find = check.find ?? ''
      const replace = check.replace ?? ''
      const targetBlock = check.target?.block
      const blockIds = targetBlock !== null && targetBlock !== undefined ? [targetBlock] : template.blocks.map((x) => x.blockId ?? '')
      let pass = true
      let remaining = 0
      for (const id of blockIds) {
        const tb = template.blocks.find((x) => x.blockId === id)
        const fb = finalById.get(id)?.[0]
        if (tb === undefined || fb === undefined) {
          pass = false
          continue
        }
        const others = rulesFor(replaceRules, id).filter((r) => r[0] !== find)
        for (const [tText, fText] of textPairs(tb, fb)) {
          if (find.length === 0) throw new Error("String cannot be of zero length. (Parameter 'oldValue')")
          const expectedText = tText.split(find).join(replace)
          if (mapChars(expectedText, fText, others) === null) {
            pass = false
            remaining += countOccurrences(fText, find)
          }
        }
      }
      return checkResult(
        label,
        pass,
        `every "${find}" replaced with "${replace}"`,
        pass ? 'done' : remaining > 0 ? `${remaining} occurrence(s) of "${find}" not replaced` : 'text does not match',
        pass ? null : 'Replace all occurrences exactly (Ctrl+H → Replace All).',
      )
    }
    default:
      return checkResult(label, false, expected, 'unsupported check', `Unknown check kind '${check.kind ?? ''}'.`)
  }
}

function textPairs(template: WordBlock, final: WordBlock): [string, string][] {
  const out: [string, string][] = []
  if (template.type === 'paragraph' && final.type === 'paragraph') {
    out.push([paragraphText(template), paragraphText(final)])
  } else if (template.type === 'table' && final.type === 'table') {
    for (let r = 0; r < Math.min(template.rows.length, final.rows.length); r++) {
      for (let c = 0; c < Math.min(template.rows[r].length, final.rows[r].length); c++) {
        out.push([cellText(template.rows[r][c]), cellText(final.rows[r][c])])
      }
    }
  }
  return out
}

function countOccurrences(text: string, find: string): number {
  if (find.length === 0) return 0
  let count = 0
  let idx = 0
  while ((idx = text.indexOf(find, idx)) >= 0) {
    count++
    idx += find.length
  }
  return count
}

function defaultTolerance(prop: string | null | undefined): number | null {
  switch (prop) {
    case 'indentLeft':
    case 'indentRight':
    case 'firstLine':
      return 1.5
    case 'marginTop':
    case 'marginBottom':
    case 'marginLeft':
    case 'marginRight':
      return 1.5
    case 'spaceBefore':
    case 'spaceAfter':
      return 0.5
    case 'lineSpacing':
      return 0.02
    default:
      return null
  }
}

function defaultLabel(c: RubricCheck): string {
  let where = c.target?.block ?? c.target?.scope ?? c.kind ?? ''
  const t = c.target?.text
  if (t !== null && t !== undefined) where += ` "${t}"`
  return c.kind === 'replace' ? `Replace "${c.find ?? ''}" with "${c.replace ?? ''}"` : `${where}: ${c.prop ?? ''} = ${describe(c.value)}`
}

// ----------------------------------------------------------------------------------------------------------
// Target resolution

function paragraphKey(blockId: string, row: number, col: number, p: number): string {
  return `${blockId}|${row}|${col}|${p}`
}

/** Resolves a check target to template paragraphs with stable keys. */
function* resolveParagraphs(template: WordDocument, target: CheckTarget | null | undefined): Generator<{ key: string; paragraph: ParagraphBlock }> {
  const id = target?.block
  const blocks: WordBlock[] =
    id !== null && id !== undefined
      ? template.blocks.filter((b) => b.blockId === id)
      : target?.scope === 'paragraphs'
        ? template.blocks.filter((b) => b.type === 'paragraph')
        : template.blocks

  for (const block of blocks) {
    const bid = block.blockId ?? ''
    if (block.type === 'paragraph') {
      yield { key: paragraphKey(bid, -1, -1, -1), paragraph: block }
    } else {
      for (let r = 0; r < block.rows.length; r++) {
        const rows = target?.rows
        if (rows !== null && rows !== undefined && !rows.includes(r)) continue
        for (let c = 0; c < block.rows[r].length; c++) {
          const cols = target?.cols
          if (cols !== null && cols !== undefined && !cols.includes(c)) continue
          for (let k = 0; k < block.rows[r][c].paragraphs.length; k++) {
            yield { key: paragraphKey(bid, r, c, k), paragraph: block.rows[r][c].paragraphs[k] }
          }
        }
      }
    }
  }
}

function* resolveCellKeys(template: WordDocument, target: CheckTarget | null | undefined): Generator<string> {
  const id = target?.block
  for (const t of template.blocks) {
    if (t.type !== 'table') continue
    if (!(id === null || id === undefined || t.blockId === id)) continue
    for (let r = 0; r < t.rows.length; r++) {
      const rows = target?.rows
      if (rows !== null && rows !== undefined && !rows.includes(r)) continue
      for (let c = 0; c < t.rows[r].length; c++) {
        const cols = target?.cols
        if (cols !== null && cols !== undefined && !cols.includes(c)) continue
        yield `${t.blockId ?? ''}|${r}|${c}`
      }
    }
  }
}

/** Character indexes (in template text) covered by a target's text/occurrence filter. */
function* targetChars(text: string, target: CheckTarget | null | undefined): Generator<number> {
  const find = target?.text
  if (find === null || find === undefined || find === '') {
    for (let i = 0; i < text.length; i++) yield i
    return
  }
  let occurrence = 0
  const occ = target?.occurrence
  const wanted = tryParseInt(typeof occ === 'number' ? String(occ) : occ) ?? 0
  let idx = 0
  while ((idx = text.indexOf(find, idx)) >= 0) {
    occurrence++
    if (wanted === 0 || wanted === occurrence) {
      for (let k = 0; k < find.length; k++) yield idx + k
    }
    idx += find.length
  }
}

function targetBlocks(template: WordDocument, task: EfficiencyTaskSpec): Set<string> {
  const set = new Set<string>()
  for (const c of checksOf(task)) {
    if (c.kind === 'page' || c.kind === 'header' || c.kind === 'footer' || c.kind === 'pageNumber') continue
    const b = c.target?.block
    if (b !== null && b !== undefined) {
      set.add(b)
    } else if (c.kind === 'run' || c.kind === 'para' || c.kind === 'replace') {
      for (const block of template.blocks) {
        if (c.target?.scope === 'paragraphs' && block.type !== 'paragraph') continue
        set.add(block.blockId ?? '')
      }
    }
  }
  return set
}

function findFinalParagraph(finalById: Map<string, WordBlock[]>, key: string): ParagraphBlock | null {
  const parts = key.split('|')
  const list = finalById.get(parts[0])
  if (!list || list.length === 0) return null
  const row = parseInt32(parts[1])
  if (row < 0) return list[0].type === 'paragraph' ? list[0] : null
  const col = parseInt32(parts[2])
  const p = parseInt32(parts[3])
  const cell = findFinalCell(finalById, parts[0], row, col)
  return cell !== null && p < cell.paragraphs.length ? cell.paragraphs[p] : null
}

function findFinalCell(finalById: Map<string, WordBlock[]>, blockId: string, row: number, col: number): TableCellData | null {
  const first = finalById.get(blockId)?.[0]
  if (first === undefined || first.type !== 'table') return null
  const t: TableBlock = first
  return row < t.rows.length && col < t.rows[row].length ? t.rows[row][col] : null
}

// ----------------------------------------------------------------------------------------------------------
// Property access

function runProp(p: RunProps, prop: string, doc: WordDocument | null): Actual {
  switch (prop) {
    case 'bold':
      return p.bold
    case 'italic':
      return p.italic
    case 'underline':
      return p.underline
    case 'strike':
      return p.strike
    case 'subscript':
      return p.subscript
    case 'superscript':
      return p.superscript
    case 'shadow':
      return p.shadow
    case 'highlight':
      return p.highlight
    case 'fontSize':
      return p.fontSize ?? doc?.defaultFontSize ?? null
    case 'color':
      return p.color
    case 'fontFamily':
      return p.fontFamily ?? doc?.defaultFontFamily ?? null
    case 'clear':
      return !(p.bold || p.italic || p.underline !== 'none' || p.strike !== 'none' || p.subscript || p.superscript || p.shadow || p.highlight !== null || p.color !== null)
    default:
      return null
  }
}

function paraProp(p: ParaProps, prop: string): Actual {
  switch (prop) {
    case 'align':
      return p.align
    case 'indentLeft':
      return p.indentLeft
    case 'indentRight':
      return p.indentRight
    case 'firstLine':
      return p.firstLine
    case 'lineSpacing':
      return p.lineSpacing
    case 'spaceBefore':
      return p.spaceBefore
    case 'spaceAfter':
      return p.spaceAfter
    case 'shading':
      return p.shading
    default:
      return null
  }
}

function tableProp(p: TableProps, prop: string): Actual {
  switch (prop) {
    case 'align':
      return p.align
    case 'borderStyle':
      return p.borderStyle
    case 'borderScope':
      return p.borderScope
    case 'borderColor':
      return p.borderColor
    default:
      return null
  }
}

function pageProp(d: WordDocument, prop: string): Actual {
  switch (prop) {
    case 'size':
      return d.page.size
    case 'orientation':
      return d.page.orientation
    case 'marginTop':
      return d.page.marginTop
    case 'marginBottom':
      return d.page.marginBottom
    case 'marginLeft':
      return d.page.marginLeft
    case 'marginRight':
      return d.page.marginRight
    case 'color':
      return d.page.color
    case 'borderStyle':
      return d.page.borderStyle
    case 'borderColor':
      return d.page.borderColor
    default:
      return null
  }
}

// ----------------------------------------------------------------------------------------------------------
// Labels

function blockLabel(template: WordDocument, id: string): string {
  let paragraphNo = 0
  let tableNo = 0
  for (const b of template.blocks) {
    if (b.type === 'paragraph') {
      paragraphNo++
      if (b.blockId === id) return `Paragraph ${paragraphNo}`
    } else {
      tableNo++
      if (b.blockId === id) return tableNo === 1 ? 'The table' : `Table ${tableNo}`
    }
  }
  return id
}

function previousBlockId(doc: WordDocument, index: number): string | null {
  for (let i = index - 1; i >= 0; i--) {
    const id = doc.blocks[i].blockId
    if (id !== null && id !== '') return id
  }
  return null
}

function wordAround(text: string, index: number): string {
  let s = index
  while (s > 0 && !isWhiteSpace(text.charCodeAt(s - 1))) s--
  let e = index
  while (e < text.length && !isWhiteSpace(text.charCodeAt(e))) e++
  return text.slice(s, e)
}

export function shorten(s: string): string {
  return s.length <= 40 ? s : s.slice(0, 40) + '…'
}
