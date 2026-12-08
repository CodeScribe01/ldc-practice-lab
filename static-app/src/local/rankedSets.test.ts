/**
 * The ranked Word and Excel MODEL PAPER sets (model-{word|excel}-{medium|hard|extreme}-NN, exported from the full
 * application): all bundled, and every one of them can be done to full marks with this edition's own evaluator.
 * The full application has the same test against its C# evaluator (backend/tests/LdcApp.Api.Tests/RankedSetTests.cs).
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { newKey, get, post } from '../lib/api.ts'
import type { EfficiencyAttempt, EfficiencyResult, PaperListItem } from '../lib/types.ts'
import { expandRange, parseAddress, shiftFormula, toAddress } from '../engines/formula/index.ts'
import { clearAllAttempts } from './backup.ts'
import { content } from './content.ts'

type Json = Record<string, unknown>
type Check = Json & { kind: string; prop?: string; value?: unknown; target?: Json }

const LEVELS = ['medium', 'hard', 'extreme'] as const
const RANKED = /^model-(word|excel)-(medium|hard|extreme)-\d\d$/

beforeEach(async () => {
  localStorage.clear()
  await clearAllAttempts()
})

const COLOURS: Record<string, string> = {
  red: '#FF0000', blue: '#0070C0', green: '#00B050', yellow: '#FFFF00', orange: '#FFC000',
  purple: '#7030A0', black: '#000000', white: '#FFFFFF', grey: '#808080', gray: '#808080',
}

/** A concrete value that satisfies an expected rubric value. */
function satisfy(expected: unknown): unknown {
  if (expected === null || expected === undefined) return null
  if (typeof expected === 'object' && !Array.isArray(expected)) {
    const o = expected as Json
    if (typeof o.family === 'string') return COLOURS[o.family]
    if (typeof o.contains === 'string') return o.contains
    if (o.min !== undefined) return o.min
    if (Array.isArray(o.anyOf)) return satisfy(o.anyOf[0])
  }
  return structuredClone(expected)
}

const obj = (parent: Json, key: string): Json => {
  if (!parent[key] || typeof parent[key] !== 'object') parent[key] = {}
  return parent[key] as Json
}
const str = (o: unknown, key: string) => (o && typeof o === 'object' && typeof (o as Json)[key] === 'string' ? ((o as Json)[key] as string) : '')

// ------------------------------------------------------------------------------------------------ Word

interface Ch {
  c: string
  marks: Json[]
  br: boolean
}

function paragraphs(blocks: Json[], target?: Json): Json[] {
  const block = str(target, 'block')
  const out: Json[] = []
  for (const b of blocks) {
    if (block && str(b.attrs, 'blockId') !== block) continue
    if (b.type === 'paragraph') out.push(b)
    else if (b.type === 'table') for (const cell of cellsOf(b, target)) out.push(...(cell.content as Json[]).filter((p) => p.type === 'paragraph'))
  }
  return out
}

function cellsOf(table: Json, target?: Json): Json[] {
  const rows = target?.rows as number[] | undefined
  const cols = target?.cols as number[] | undefined
  const out: Json[] = []
  ;(table.content as Json[]).forEach((row, r) => {
    if (rows && !rows.includes(r)) return
    ;(row.content as Json[]).forEach((cell, c) => {
      if (!cols || cols.includes(c)) out.push(cell)
    })
  })
  return out
}

/** Same selection rule as the evaluator: every character, or every (or the n-th) occurrence of the target text. */
function targetChars(text: string, target?: Json): number[] {
  const find = str(target, 'text')
  if (!find) return [...text].map((_, i) => i)
  const wanted = Number(str(target, 'occurrence')) || 0
  const out: number[] = []
  let occurrence = 0
  let idx = 0
  while ((idx = text.indexOf(find, idx)) >= 0) {
    occurrence++
    if (wanted === 0 || wanted === occurrence) for (let k = 0; k < find.length; k++) out.push(idx + k)
    idx += find.length
  }
  return out
}

function applyMark(marks: Json[], prop: string, value: unknown) {
  const set = (type: string, attrs?: Json) => {
    for (let i = marks.length - 1; i >= 0; i--) if (marks[i].type === type) marks.splice(i, 1)
    marks.push(attrs ? { type, attrs } : { type })
  }
  switch (prop) {
    case 'bold':
    case 'italic':
    case 'shadow':
    case 'subscript':
    case 'superscript':
      return set(prop)
    case 'underline':
    case 'strike':
      return set(prop, { style: value })
    case 'highlight':
      return set('highlight', { color: value })
    case 'fontSize':
    case 'color':
    case 'fontFamily':
      // Several textStyle marks are merged by the document reader.
      marks.push({ type: 'textStyle', attrs: { [prop]: value } })
      return
    default:
      throw new Error(`The solver does not know the run property '${prop}'.`)
  }
}

function explode(p: Json): Ch[] {
  const out: Ch[] = []
  for (const node of (p.content as Json[] | undefined) ?? []) {
    if (node.type === 'hardBreak') out.push({ c: '\n', marks: [], br: true })
    else for (const c of str(node, 'text')) out.push({ c, marks: structuredClone((node.marks as Json[] | undefined) ?? []), br: false })
  }
  return out
}

function implode(p: Json, chars: Ch[]) {
  const content: Json[] = []
  let i = 0
  while (i < chars.length) {
    if (chars[i].br) {
      content.push({ type: 'hardBreak' })
      i++
      continue
    }
    const key = JSON.stringify(chars[i].marks)
    let j = i
    let text = ''
    while (j < chars.length && !chars[j].br && JSON.stringify(chars[j].marks) === key) text += chars[j++].c
    content.push(chars[i].marks.length > 0 ? { type: 'text', text, marks: structuredClone(chars[i].marks) } : { type: 'text', text })
    i = j
  }
  p.content = content
}

/** Does a Word paper exactly as asked: formatting first, then Find & Replace, whose new text keeps the old formatting. */
function solveWord(template: unknown, checks: Check[]): unknown {
  const state = structuredClone(template) as Json
  const settings = obj(state, 'settings')
  const blocks = (state.doc as Json).content as Json[]
  for (const check of checks) {
    const prop = check.prop ?? ''
    const value = satisfy(check.value)
    switch (check.kind) {
      case 'run':
        for (const p of paragraphs(blocks, check.target)) {
          const chars = explode(p)
          for (const i of targetChars(chars.map((x) => x.c).join(''), check.target)) applyMark(chars[i].marks, prop, structuredClone(value))
          implode(p, chars)
        }
        break
      case 'para':
        for (const p of paragraphs(blocks, check.target)) obj(p, 'attrs')[prop] = structuredClone(value)
        break
      case 'cell':
        for (const t of blocks.filter((b) => b.type === 'table' && (!str(check.target, 'block') || str(b.attrs, 'blockId') === str(check.target, 'block'))))
          for (const cell of cellsOf(t, check.target)) obj(cell, 'attrs')[prop] = structuredClone(value)
        break
      case 'table':
        obj(blocks.find((b) => str(b.attrs, 'blockId') === str(check.target, 'block'))!, 'attrs')[prop] = value
        break
      case 'page': {
        const page = obj(settings, 'page')
        if (prop.startsWith('margin')) obj(page, 'margins')[prop.slice('margin'.length).toLowerCase()] = value
        else if (prop === 'borderStyle' || prop === 'borderColor') {
          const border = (page.border as Json | undefined) ?? { style: 'single', color: '#000000', width: 0.5 }
          border[prop === 'borderStyle' ? 'style' : 'color'] = value
          page.border = border
        } else page[prop] = value
        break
      }
      case 'header':
      case 'footer': {
        const hf = (settings[check.kind] as Json | undefined) ?? { text: '', align: 'left' }
        hf[prop] = value
        settings[check.kind] = hf
        break
      }
      case 'pageNumber': {
        const pn = (settings.pageNumber as Json | undefined) ?? { position: 'footer', align: 'center' }
        pn[prop] = value
        settings.pageNumber = pn
        break
      }
    }
  }
  for (const check of checks.filter((c) => c.kind === 'replace')) {
    const find = str(check, 'find')
    const replace = str(check, 'replace')
    for (const p of paragraphs(blocks, check.target)) {
      const chars = explode(p)
      const text = chars.map((x) => x.c).join('')
      const out: Ch[] = []
      let i = 0
      while (i < chars.length) {
        if (text.startsWith(find, i)) {
          for (const c of replace) out.push({ c, marks: structuredClone(chars[i].marks), br: false })
          i += find.length
        } else out.push(chars[i++])
      }
      implode(p, out)
    }
  }
  return state
}

// ------------------------------------------------------------------------------------------------ Excel

/** Does an Excel paper exactly as asked: styles, the model formula filled down, sheet and page settings. */
function solveExcel(template: unknown, checks: Check[]): unknown {
  const state = structuredClone(template) as Json
  const sheet = (state.sheets as Json[])[0]
  const cells = obj(sheet, 'cells')
  const page = obj(sheet, 'page')
  const style = (a: string) => obj(obj(cells, a), 's')
  const cellsIn = (range: string) => (range.includes(':') ? expandRange(range) : [range.toUpperCase()])
  for (const check of checks) {
    const prop = check.prop ?? ''
    const value = satisfy(check.value)
    switch (check.kind) {
      case 'cellStyle': {
        const range = cellsIn(str(check, 'range'))
        if (prop === 'borders') {
          for (const a of range) Object.assign(obj(style(a), 'borders'), { top: value, bottom: value, left: value, right: value })
        } else if (prop === 'outsideBorder') {
          const at = range.map(parseAddress)
          const [minC, maxC] = [Math.min(...at.map((x) => x.col)), Math.max(...at.map((x) => x.col))]
          const [minR, maxR] = [Math.min(...at.map((x) => x.row)), Math.max(...at.map((x) => x.row))]
          for (const x of at) {
            const b = obj(style(toAddress(x.col, x.row)), 'borders')
            if (x.row === minR) b.top = value
            if (x.row === maxR) b.bottom = value
            if (x.col === minC) b.left = value
            if (x.col === maxC) b.right = value
          }
        } else for (const a of range) style(a)[prop] = structuredClone(value)
        break
      }
      case 'formula': {
        const range = cellsIn(str(check, 'range'))
        const answer = str(check, 'answer') || (check.patterns as string[])[0]
        const first = parseAddress(range[0])
        for (const a of range) {
          const at = parseAddress(a)
          const cell = obj(cells, a)
          delete cell.v
          cell.f = shiftFormula(answer, at.row - first.row, at.col - first.col)
        }
        break
      }
      case 'sheet':
        if (prop === 'name' || prop === 'showGridlines' || prop === 'zoom') sheet[prop] = value
        else if (prop === 'orientation') page.orientation = value
        else if (prop === 'paperSize') page.size = value
        else if (prop.startsWith('margin')) obj(page, 'margins')[prop.slice('margin'.length).toLowerCase()] = value
        else if (prop.startsWith('header') || prop.startsWith('footer')) {
          const part = prop.startsWith('header') ? 'header' : 'footer'
          obj(page, part)[prop.slice(part.length).toLowerCase()] = value
        } else if (prop === 'pageNumber') {
          const [part, where] = String(value).split('-')
          obj(page, part)[where] = 'Page &[Page]'
        } else throw new Error(`The solver does not know the sheet property '${prop}'.`)
        break
      case 'colWidth':
        obj(sheet, 'colWidths')[str(check, 'range').toUpperCase()] = value
        break
      case 'rowHeight':
        obj(sheet, 'rowHeights')[str(check, 'range')] = value
        break
      case 'value':
        break // results come from the formulas
      default:
        throw new Error(`The solver does not know the check kind '${check.kind}'.`)
    }
  }
  return state
}

// ------------------------------------------------------------------------------------------------ Tests

const rankedSlugs = content.papers.map((p) => p.json.slug).filter((s) => RANKED.test(s)).sort()

describe('ranked Word and Excel model papers', () => {
  it('are bundled: 10 per level for each application, labelled MODEL PAPER, 15 tasks for 25 marks', async () => {
    for (const app of ['word', 'excel'] as const) {
      const list = await get<PaperListItem[]>(`/papers?kind=efficiency&application=${app}`)
      for (const level of LEVELS) {
        const sets = list.filter((p) => new RegExp(`^model-${app}-${level}-\\d\\d$`).test(p.slug))
        expect(sets).toHaveLength(10)
        for (const p of sets) {
          expect(p).toMatchObject({ difficulty: level, paperType: 'Model', authenticity: 'ModelPaper', isGenerated: false, maxMarks: 25 })
          expect(p.title.startsWith('MODEL PAPER')).toBe(true)
          const tasks = content.paper(p.slug)!.json.tasks!
          expect(tasks).toHaveLength(15)
          expect(tasks.reduce((sum, t) => sum + t.marks, 0)).toBe(25)
        }
      }
    }
  })

  it.each(rankedSlugs)('%s can be done to full marks', async (slug) => {
    expect(rankedSlugs).toHaveLength(60)
    const paper = content.paper(slug)!.json
    const checks = [...paper.tasks!].sort((a, b) => a.order - b.order).flatMap((t) => t.checks as unknown as Check[])
    const started = await post<EfficiencyAttempt>('/efficiency-attempts', { clientKey: newKey(), paperSlug: slug, mode: 'guided' })
    const state = paper.application === 'word' ? solveWord(started.template, checks) : solveExcel(started.template, checks)
    const r = await post<EfficiencyResult>(`/efficiency-attempts/${started.id}/submit`, { submissionKey: newKey(), state, events: [], activeSeconds: 300 })
    const wrong = r.tasks.filter((t) => t.outcome !== 'correct')
    expect(wrong, JSON.stringify(wrong, null, 1)).toEqual([])
    expect(r.marks).toBe(25)
  })
})
