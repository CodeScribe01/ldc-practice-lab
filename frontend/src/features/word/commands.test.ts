import { describe, expect, it } from 'vitest'
import { undo } from '@tiptap/pm/history'
import { TextSelection, type Command, type EditorState } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import raw from '../../../../content/papers/rssb-2026-official-sample-word-hi.json?raw'
import { unicodeToDevlys } from '../../engines/devlys/index.ts'
import type { PmNode, WordState } from '../efficiency/contract.ts'
import {
  alignAction,
  cellAlignmentAction,
  cellShadingAction,
  clearFormattingAction,
  fontColorAction,
  fontSizeAction,
  growFontAction,
  headerFooterAction,
  highlightAction,
  indentStepAction,
  marginsAction,
  orientationAction,
  pageBorderAction,
  pageColorAction,
  pageNumberAction,
  pageSizeAction,
  paragraphAction,
  shadingAction,
  strikeAction,
  tableAlignAction,
  tableBorderColorAction,
  tableBorderScopeAction,
  tableBorderStyleAction,
  toggleAction,
  toggleUnderlineAction,
  underlineAction,
  type WordAction,
} from './actions.ts'
import { cellSelectionFor, findMatches, findNextMatch, replaceAllTr, replaceSelectionMatch, selectTablePart, selectedParagraphs } from './commands.ts'
import { devlysKey, devlysValue, type DevlysBuffer } from './devlysBuffer.ts'
import { createEditorState, getWordState } from './editorState.ts'
import { getSelectionFormat } from './format.ts'
import { cmToPt, growSize, parseMeasure, ptToCm, shrinkSize } from './units.ts'

const sample = (JSON.parse(raw) as { document: WordState }).document

function fresh(): EditorState {
  return createEditorState(sample)
}

function apply(state: EditorState, cmd: Command | WordAction): EditorState {
  const c = typeof cmd === 'function' ? cmd : cmd.cmd
  let next = state
  const ok = c(state, (tr) => (next = state.apply(tr)))
  expect(ok).toBe(true)
  return next
}

/** Position of the top-level block with the given blockId. */
function blockPos(state: EditorState, id: string): { pos: number; size: number } {
  let found: { pos: number; size: number } | null = null
  state.doc.forEach((node, offset) => {
    if (node.attrs.blockId === id) found = { pos: offset, size: node.content.size }
  })
  if (!found) throw new Error('no block ' + id)
  return found
}

function selectBlock(state: EditorState, id: string): EditorState {
  const { pos, size } = blockPos(state, id)
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos + 1, pos + 1 + size)))
}

function json(state: EditorState) {
  return getWordState(state)
}

function block(state: EditorState, id: string): PmNode {
  return json(state).doc.content!.find((n) => n.attrs?.blockId === id)!
}

function tablePos(state: EditorState) {
  return blockPos(state, 't1').pos
}

function cells(state: EditorState): PmNode[][] {
  return block(state, 't1').content!.map((r) => r.content!)
}

describe('character formatting', () => {
  it('applies bold, double underline, 13 pt and red to a whole paragraph as exact mark JSON', () => {
    let s = selectBlock(fresh(), 'p2')
    s = apply(s, toggleAction(s, 'bold'))
    s = apply(s, underlineAction('double'))
    s = apply(s, fontSizeAction(s, 13))
    s = apply(s, fontColorAction('#FF0000'))
    const p2 = block(s, 'p2')
    expect(p2.content).toHaveLength(1)
    expect(p2.content![0].marks).toEqual([{ type: 'textStyle', attrs: { fontSize: 13, color: '#FF0000' } }, { type: 'bold' }, { type: 'underline', attrs: { style: 'double' } }])
    // other paragraphs untouched
    expect(block(s, 'p1').content![0].marks).toBeUndefined()
    expect(block(s, 'p2').attrs?.blockId).toBe('p2')
  })

  it('reports the skill of each action', () => {
    const s = selectBlock(fresh(), 'p1')
    expect(toggleAction(s, 'bold').skill).toBe('word.font.bold')
    expect(underlineAction('double').skill).toBe('word.font.doubleUnderline')
    expect(underlineAction('single').skill).toBe('word.font.underline')
    expect(strikeAction('double').skill).toBe('word.font.doubleStrike')
    expect(fontSizeAction(s, 14).skill).toBe('word.font.size')
    expect(highlightAction('#FFFF00').skill).toBe('word.font.highlight')
    expect(clearFormattingAction().skill).toBe('word.font.clear')
  })

  it('toggles bold off when the whole selection is bold, and keeps other textStyle attributes', () => {
    let s = selectBlock(fresh(), 'p3')
    s = apply(s, fontSizeAction(s, 14))
    s = apply(s, fontColorAction('#00B050'))
    s = apply(s, toggleAction(s, 'bold'))
    expect(getSelectionFormat(s).bold).toBe(true)
    s = apply(s, toggleAction(s, 'bold'))
    expect(block(s, 'p3').content![0].marks).toEqual([{ type: 'textStyle', attrs: { fontSize: 14, color: '#00B050' } }])
    s = apply(s, fontColorAction(null))
    expect(block(s, 'p3').content![0].marks).toEqual([{ type: 'textStyle', attrs: { fontSize: 14 } }])
  })

  it('stores the default size as no size at all', () => {
    let s = selectBlock(fresh(), 'p1')
    s = apply(s, fontSizeAction(s, 12))
    expect(block(s, 'p1').content![0].marks).toBeUndefined()
  })

  it('grows and shrinks along the Word size list', () => {
    expect(growSize(12)).toBe(14)
    expect(shrinkSize(12)).toBe(11)
    expect(growSize(72)).toBe(80)
    let s = selectBlock(fresh(), 'p1')
    s = apply(s, growFontAction(s, true))
    expect(getSelectionFormat(s).fontSize).toBe(14)
  })

  it('keeps subscript and superscript mutually exclusive', () => {
    let s = selectBlock(fresh(), 'p4')
    s = apply(s, toggleAction(s, 'subscript'))
    s = apply(s, toggleAction(s, 'superscript'))
    expect(block(s, 'p4').content![0].marks).toEqual([{ type: 'superscript' }])
  })

  it('applies strike styles, shadow and highlight', () => {
    let s = selectBlock(fresh(), 'p1')
    s = apply(s, strikeAction('double'))
    s = apply(s, toggleAction(s, 'shadow'))
    s = apply(s, highlightAction('#00FF00'))
    expect(block(s, 'p1').content![0].marks).toEqual([{ type: 'highlight', attrs: { color: '#00FF00' } }, { type: 'strike', attrs: { style: 'double' } }, { type: 'shadow' }])
    expect(getSelectionFormat(s)).toMatchObject({ strike: 'double', shadow: true, highlight: '#00FF00' })
  })

  it('Ctrl+U toggles a single underline', () => {
    let s = selectBlock(fresh(), 'p1')
    s = apply(s, toggleUnderlineAction(s))
    expect(block(s, 'p1').content![0].marks).toEqual([{ type: 'underline', attrs: { style: 'single' } }])
    s = apply(s, toggleUnderlineAction(s))
    expect(block(s, 'p1').content![0].marks).toBeUndefined()
  })

  it('formats part of a paragraph (one word) only', () => {
    let s = fresh()
    const { pos } = blockPos(s, 'p1')
    const text = s.doc.nodeAt(pos)!.textContent
    const i = text.indexOf('दिल्ली')
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, pos + 1 + i, pos + 1 + i + 'दिल्ली'.length)))
    s = apply(s, toggleAction(s, 'bold'))
    const runs = block(s, 'p1').content!
    expect(runs).toHaveLength(3)
    expect(runs[1]).toEqual({ type: 'text', text: 'दिल्ली', marks: [{ type: 'bold' }] })
  })

  it('Clear Formatting removes every mark but keeps paragraph formatting', () => {
    let s = selectBlock(fresh(), 'p2')
    s = apply(s, toggleAction(s, 'bold'))
    s = apply(s, highlightAction('#FFFF00'))
    s = apply(s, fontColorAction('#C00000'))
    s = apply(s, clearFormattingAction())
    const p2 = block(s, 'p2')
    expect(p2.content![0].marks).toBeUndefined()
    expect(p2.attrs?.align).toBe('justify')
  })
})

describe('paragraph formatting', () => {
  it('sets indents, first line, spacing and line spacing in points', () => {
    let s = selectBlock(fresh(), 'p2')
    s = apply(s, paragraphAction('indentLeft', cmToPt(1)))
    s = apply(s, paragraphAction('indentRight', cmToPt(1.5)))
    s = apply(s, paragraphAction('firstLine', cmToPt(1.27)))
    s = apply(s, paragraphAction('lineSpacing', 1.5))
    s = apply(s, paragraphAction('spaceAfter', 12))
    s = apply(s, paragraphAction('spaceBefore', 6))
    s = apply(s, alignAction('center'))
    const a = block(s, 'p2').attrs!
    expect(a.blockId).toBe('p2')
    expect(a.indentLeft as number).toBeCloseTo(28.35, 2)
    expect(Math.abs((a.indentLeft as number) - 28.35)).toBeLessThanOrEqual(0.01)
    expect(a.indentRight as number).toBeCloseTo(42.52, 2)
    expect(a.firstLine).toBe(36)
    expect(a).toMatchObject({ lineSpacing: 1.5, spaceAfter: 12, spaceBefore: 6, align: 'center' })
    expect(block(s, 'p1').attrs).toMatchObject({ indentLeft: 0, align: 'justify' })
  })

  it('converts units', () => {
    expect(cmToPt(1)).toBe(28.35)
    expect(cmToPt(2.54)).toBe(72)
    expect(ptToCm(36)).toBe(1.27)
    expect(parseMeasure('1.5 cm', 'cm')).toBe(1.5)
    expect(parseMeasure('15 mm', 'cm')).toBe(1.5)
    expect(parseMeasure('1"', 'cm')).toBe(2.54)
    expect(parseMeasure('12', 'pt')).toBe(12)
    expect(parseMeasure('abc', 'pt')).toBeNull()
  })

  it('increase / decrease indent move by 1.27 cm', () => {
    let s = selectBlock(fresh(), 'p3')
    s = apply(s, indentStepAction(true))
    expect(block(s, 'p3').attrs!.indentLeft).toBe(36)
    s = apply(s, indentStepAction(true))
    expect(block(s, 'p3').attrs!.indentLeft).toBe(72)
    s = apply(s, indentStepAction(false))
    expect(block(s, 'p3').attrs!.indentLeft).toBe(36)
    expect(indentStepAction(true).skill).toBe('word.para.leftIndent')
  })

  it('applies to all paragraphs of a multi-paragraph selection only', () => {
    let s = fresh()
    const a = blockPos(s, 'p1')
    const b = blockPos(s, 'p2')
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, a.pos + 3, b.pos + 5)))
    expect(selectedParagraphs(s).map((p) => p.node.attrs.blockId)).toEqual(['p1', 'p2'])
    s = apply(s, alignAction('right'))
    expect(block(s, 'p1').attrs!.align).toBe('right')
    expect(block(s, 'p2').attrs!.align).toBe('right')
    expect(block(s, 'p3').attrs!.align).toBe('justify')
  })

  it('paragraph shading', () => {
    let s = selectBlock(fresh(), 'p4')
    s = apply(s, shadingAction(s, '#FFFF00'))
    expect(block(s, 'p4').attrs!.shading).toBe('#FFFF00')
    s = apply(s, shadingAction(s, null))
    expect(block(s, 'p4').attrs!.shading).toBeNull()
  })
})

describe('find and replace', () => {
  it('Replace All replaces every occurrence (paragraphs and table) and reports the count', () => {
    const s = fresh()
    expect(findMatches(s.doc, 'पुस्तकालय')).toHaveLength(5)
    const { tr, count } = replaceAllTr(s, 'पुस्तकालय', 'लाइब्रेरी')
    expect(count).toBe(5)
    const next = s.apply(tr!)
    expect(findMatches(next.doc, 'पुस्तकालय')).toHaveLength(0)
    const out = json(next)
    const all = JSON.stringify(out.doc)
    expect(all.split('लाइब्रेरी').length - 1).toBe(5)
    // structure and ids unchanged
    expect(out.doc.content!.map((n) => n.attrs?.blockId)).toEqual(['h1', 'p1', 'p2', 'p3', 'p4', 't1'])
    expect(cells(next)[0][2].content![0].content![0].text).toBe('लाइब्रेरीों की अनुमानित संख्या')
  })

  it('keeps the formatting of the replaced text', () => {
    let s = selectBlock(fresh(), 'p2')
    s = apply(s, toggleAction(s, 'bold'))
    const { tr, count } = replaceAllTr(s, 'उन्हे', 'उन्हें')
    expect(count).toBe(5)
    s = s.apply(tr!)
    const p2 = block(s, 'p2')
    expect(p2.content).toHaveLength(1)
    expect(p2.content![0].marks).toEqual([{ type: 'bold' }])
    expect(p2.content![0].text).toContain('उन्हें')
  })

  it('returns zero when nothing matches', () => {
    expect(replaceAllTr(fresh(), 'xyz', 'abc')).toEqual({ tr: null, count: 0 })
  })

  it('finds the next match and replaces a selected match', () => {
    let s = fresh()
    const total = findMatches(s.doc, 'कलकत्ता').length
    expect(total).toBe(2)
    const m = findNextMatch(s.doc, 'कलकत्ता', 0)!
    // Not a match selected yet: nothing replaced
    expect(replaceSelectionMatch(s, 'कलकत्ता', 'कोलकाता')).toBeNull()
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, m.from, m.to)))
    const tr = replaceSelectionMatch(s, 'कलकत्ता', 'कोलकाता')
    expect(tr).not.toBeNull()
    s = s.apply(tr!)
    expect(findMatches(s.doc, 'कलकत्ता')).toHaveLength(total - 1)
    expect(findMatches(s.doc, 'कोलकाता')).toHaveLength(1)
    // wraps around to the remaining occurrence
    expect(findNextMatch(s.doc, 'कलकत्ता', s.doc.content.size)).toEqual(findMatches(s.doc, 'कलकत्ता')[0])
  })

  it('is case-insensitive unless Match case is on', () => {
    const s = fresh()
    expect(findMatches(s.doc, 'hindi')).toHaveLength(1)
    expect(findMatches(s.doc, 'hindi', { matchCase: true })).toHaveLength(0)
  })

  it('DevLys keystrokes decode to the Unicode search text', () => {
    const word = 'पुस्तकालय'
    const keys = unicodeToDevlys(word).text
    let b: DevlysBuffer = { prefix: '', keys: '' }
    for (const k of Array.from(keys)) b = devlysKey(b, k)!
    expect(devlysValue(b)).toBe(word)
    expect(findMatches(fresh().doc, devlysValue(b))).toHaveLength(5)
    b = devlysKey(b, 'Backspace')!
    expect(b.keys).toBe(Array.from(keys).slice(0, -1).join(''))
    expect(devlysKey(b, 'c', { ctrl: true })).toBeNull()
    // Backspace past the typed keys removes characters of the prefix
    expect(devlysKey({ prefix: 'ab', keys: '' }, 'Backspace')).toEqual({ prefix: 'a', keys: '' })
  })
})

describe('table', () => {
  it('shades the first row (cell selection) and removes the shading again', () => {
    let s = fresh()
    const map = TableMap.get(s.doc.nodeAt(tablePos(s))!)
    s = s.apply(s.tr.setSelection(cellSelectionFor(s.doc, tablePos(s), { top: 0, left: 0, bottom: 0, right: map.width - 1 })))
    const act = cellShadingAction('#FFC000')
    expect(act.skill).toBe('word.table.shading')
    s = apply(s, act)
    const c = cells(s)
    expect(c[0].map((x) => x.attrs!.background)).toEqual(['#FFC000', '#FFC000', '#FFC000', '#FFC000'])
    expect(c[1].map((x) => x.attrs!.background)).toEqual([null, null, null, null])
    // HOME › Shading on a cell selection shades the cells too
    expect(shadingAction(s, '#92D050').skill).toBe('word.table.shading')
    const remove = cellShadingAction(null)
    expect(remove.skill).toBe('word.table.removeShading')
    s = apply(s, remove)
    expect(cells(s)[0].map((x) => x.attrs!.background)).toEqual([null, null, null, null])
  })

  it('right-aligns the last two columns', () => {
    let s = fresh()
    const t = tablePos(s)
    s = s.apply(s.tr.setSelection(cellSelectionFor(s.doc, t, { top: 0, left: 2, bottom: 4, right: 3 })))
    s = apply(s, alignAction('right'))
    for (const row of cells(s)) {
      expect(row.map((c) => c.content![0].attrs!.align)).toEqual(['left', 'left', 'right', 'right'])
    }
  })

  it('makes the second column italic via Select Column', () => {
    let s = fresh()
    const t = tablePos(s)
    s = s.apply(s.tr.setSelection(cellSelectionFor(s.doc, t, { top: 2, left: 1, bottom: 2, right: 1 })))
    s = apply(s, selectTablePart('column'))
    s = apply(s, toggleAction(s, 'italic'))
    for (const row of cells(s)) {
      expect(row[1].content![0].content![0].marks).toEqual([{ type: 'italic' }])
      expect(row[0].content![0].content![0].marks).toBeUndefined()
    }
  })

  it('sets the font size of the whole table (word.table.fontSize)', () => {
    let s = fresh()
    const { pos } = blockPos(s, 't1')
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, pos + 4)))
    s = apply(s, selectTablePart('table'))
    const act = fontSizeAction(s, 14)
    expect(act.skill).toBe('word.table.fontSize')
    s = apply(s, act)
    for (const row of cells(s)) for (const c of row) expect(c.content![0].content![0].marks).toEqual([{ type: 'textStyle', attrs: { fontSize: 14 } }])
  })

  it('sets table alignment, borders and cell alignment', () => {
    let s = fresh()
    const { pos } = blockPos(s, 't1')
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, pos + 4)))
    expect(getSelectionFormat(s).inTable).toBe(true)
    s = apply(s, tableAlignAction('center'))
    s = apply(s, tableBorderStyleAction('double'))
    s = apply(s, tableBorderScopeAction('outside'))
    s = apply(s, tableBorderColorAction('#FF0000'))
    expect(block(s, 't1').attrs).toEqual({ blockId: 't1', align: 'center', borderStyle: 'double', borderScope: 'outside', borderColor: '#FF0000' })
    s = apply(s, cellAlignmentAction('center', 'right'))
    expect(cells(s)[0][0].attrs!.vAlign).toBe('center')
    expect(cells(s)[0][0].content![0].attrs!.align).toBe('right')
    expect(cells(s)[0][1].attrs!.vAlign).toBe('top')
  })

  it('does not report a table outside of it', () => {
    const s = selectBlock(fresh(), 'p1')
    expect(getSelectionFormat(s).inTable).toBe(false)
    expect(tableAlignAction('center').cmd(s)).toBe(false)
  })
})

describe('page settings', () => {
  it('updates settings and undo restores them', () => {
    let s = fresh()
    s = apply(s, orientationAction('landscape'))
    s = apply(s, pageSizeAction('Legal'))
    s = apply(s, marginsAction({ top: cmToPt(2), bottom: cmToPt(2), left: cmToPt(2), right: cmToPt(2) }))
    s = apply(s, pageColorAction('#FFFF00'))
    s = apply(s, pageBorderAction({ style: 'double', color: '#000000', width: 0.5 }))
    s = apply(s, headerFooterAction('header', 'Hindi Efficiency Test', 'right'))
    s = apply(s, headerFooterAction('footer', 'Model Paper', 'center'))
    s = apply(s, pageNumberAction({ position: 'footer', align: 'right' }))
    const st = json(s).settings
    expect(st.page).toEqual({
      size: 'Legal',
      orientation: 'landscape',
      margins: { top: 56.69, bottom: 56.69, left: 56.69, right: 56.69 },
      color: '#FFFF00',
      border: { style: 'double', color: '#000000', width: 0.5 },
    })
    expect(st.header).toEqual({ text: 'Hindi Efficiency Test', align: 'right' })
    expect(st.footer).toEqual({ text: 'Model Paper', align: 'center' })
    expect(st.pageNumber).toEqual({ position: 'footer', align: 'right' })
    // the document content is unchanged
    expect(json(s).doc).toEqual(json(fresh()).doc)
    let u = s
    undo(u, (tr) => (u = u.apply(tr)))
    expect(json(u).settings.pageNumber).toBeNull()
    s = apply(s, pageNumberAction(null))
    s = apply(s, pageBorderAction(null))
    expect(json(s).settings.pageNumber).toBeNull()
    expect(json(s).settings.page.border).toBeNull()
  })

  it('reports page skills', () => {
    expect(orientationAction('landscape').skill).toBe('word.page.orientation')
    expect(pageSizeAction('A4').skill).toBe('word.page.size')
    expect(marginsAction({ top: 1, bottom: 1, left: 1, right: 1 }).skill).toBe('word.page.margins')
    expect(pageColorAction(null).skill).toBe('word.page.color')
    expect(pageBorderAction(null).skill).toBe('word.page.border')
    expect(headerFooterAction('header', 'x', 'left').skill).toBe('word.header.text')
    expect(headerFooterAction('footer', 'x', 'left').skill).toBe('word.footer.text')
    expect(pageNumberAction(null).skill).toBe('word.pageNumber')
  })
})
