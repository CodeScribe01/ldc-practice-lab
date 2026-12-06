import { describe, expect, it } from 'vitest'
import raw from '../../../../content/papers/rssb-2026-official-sample-excel-en.json?raw'
import { blockedEfficiencyKey, type SheetState, type WorkbookState } from '../efficiency/contract.ts'
import { evaluateSheet, toR1C1Pattern } from '../../engines/formula/index.ts'
import {
  applyBorderPreset,
  applyStyle,
  autoFillDownTarget,
  autoFitColumns,
  clearContents,
  clearFormats,
  enterIntoRange,
  enterText,
  fillRange,
  fillTarget,
  formulaSkills,
  guessSumRange,
  indentPatch,
  MARGIN_PRESETS,
  pageNumberLocation,
  parseEntry,
  renameSheet,
  setColumnWidth,
  setGridlines,
  setHeaderFooter,
  setMargins,
  setOrientation,
  setRowHeight,
  setZoom,
  stepDecimals,
  stepFontSize,
  validateSheetName,
} from './commands.ts'
import {
  cellEditText,
  colWidthToPx,
  createSheet,
  formatCellValue,
  formatRect,
  normalizeWorkbook,
  parseRef,
  pxToColWidth,
  rowHeightToPx,
  selectionRef,
  type Rect,
} from './model.ts'

const sample = (): WorkbookState => normalizeWorkbook((JSON.parse(raw) as { spreadsheet: unknown }).spreadsheet)
const sheet0 = (): SheetState => sample().sheets[0]
const R = (c1: number, r1: number, c2 = c1, r2 = r1): Rect => ({ c1, r1, c2, r2 })

describe('data entry', () => {
  it('stores constants as {v} and formulas as {f}', () => {
    let s = createSheet()
    s = enterText(s, 'A1', 'Hello')
    s = enterText(s, 'A2', '1,234.5')
    s = enterText(s, 'A3', 'true')
    s = enterText(s, 'A4', "'00123")
    s = enterText(s, 'A5', '=sum(a2, 10)')
    expect(s.cells).toEqual({
      A1: { v: 'Hello' },
      A2: { v: 1234.5 },
      A3: { v: true },
      A4: { v: '00123' },
      A5: { f: '=SUM(A2,10)' },
    })
  })

  it('drops v when a formula replaces a constant and keeps the style', () => {
    let s = createSheet()
    s = enterText(s, 'B2', '5')
    s = applyStyle(s, R(1, 1), { bold: true })
    s = enterText(s, 'B2', '=1+1')
    expect(s.cells.B2).toEqual({ f: '=1+1', s: { bold: true } })
  })

  it('clearing removes the key, or keeps a style-only cell', () => {
    let s = createSheet()
    s = enterText(s, 'A1', 'x')
    s = enterText(s, 'A1', '')
    expect(s.cells).toEqual({})
    s = enterText(s, 'B1', 'y')
    s = applyStyle(s, R(1, 0), { italic: true })
    s = clearContents(s, R(0, 0, 5, 5))
    expect(s.cells).toEqual({ B1: { s: { italic: true } } })
    s = clearFormats(s, R(1, 0))
    expect(s.cells).toEqual({})
  })

  it('validates formulas, closes missing parentheses and accepts +/- formulas', () => {
    expect(parseEntry('=SUM(C2:D2')).toEqual({ ok: true, cell: { f: '=SUM(C2:D2)' } })
    expect(parseEntry('=C2+')).toMatchObject({ ok: false })
    expect(parseEntry('+C2+D2')).toEqual({ ok: true, cell: { f: '=+C2+D2' } })
    expect(parseEntry('-5')).toEqual({ ok: true, cell: { v: -5 } })
    expect(parseEntry('- none')).toEqual({ ok: true, cell: { v: '- none' } })
  })

  it('Ctrl+Enter fills the range with adjusted formulas', () => {
    const s = enterIntoRange(sheet0(), R(4, 1, 4, 3), { col: 4, row: 1 }, '=C2+D2')
    expect([s.cells.E2.f, s.cells.E3.f, s.cells.E4.f]).toEqual(['=C2+D2', '=C3+D3', '=C4+D4'])
  })

  it('edit text shows formulas, numbers and apostrophes like the formula bar', () => {
    expect(cellEditText({ f: '=A1' })).toBe('=A1')
    expect(cellEditText({ v: 0.5, s: { numFmt: '0%' } })).toBe('50%')
    expect(cellEditText({ v: '123' })).toBe("'123")
    expect(cellEditText({ v: 'abc' })).toBe('abc')
  })
})

describe('fill handle', () => {
  it('fills =SUM(C2:D2) from E2 down to E7 with relative references and recomputes', () => {
    let s = enterText(sheet0(), 'E2', '=SUM(C2:D2)')
    s = applyStyle(s, R(4, 1), { numFmt: '0.00' })
    const target = fillTarget(R(4, 1), { col: 4, row: 6 })
    expect(target).toEqual(R(4, 1, 4, 6))
    s = fillRange(s, R(4, 1), target as Rect)
    expect(s.cells.E7).toEqual({ f: '=SUM(C7:D7)', s: { numFmt: '0.00' } })
    const values = evaluateSheet(s.cells)
    expect(['E2', 'E3', 'E4', 'E5', 'E6', 'E7'].map((a) => values[a])).toEqual([135, 124, 141, 158, 111, 175])
    for (const a of ['E2', 'E3', 'E4', 'E5', 'E6', 'E7']) expect(toR1C1Pattern(s.cells[a].f as string, a)).toBe('=SUM(RC[-2]:RC[-1])')
  })

  it('keeps absolute references and fills right', () => {
    let s = enterText(sheet0(), 'E2', '=C2*$C$2')
    s = fillRange(s, R(4, 1), R(4, 1, 4, 3))
    expect(s.cells.E4.f).toBe('=C4*$C$2')
    s = enterText(s, 'C8', '=SUM(C2:C7)')
    s = fillRange(s, R(2, 7), fillTarget(R(2, 7), { col: 3, row: 7 }) as Rect)
    expect(s.cells.D8.f).toBe('=SUM(D2:D7)')
  })

  it('copies constants and repeats multi-cell sources', () => {
    let s = createSheet()
    s = enterText(s, 'A1', 'x')
    s = enterText(s, 'A2', '2')
    s = fillRange(s, R(0, 0, 0, 1), R(0, 0, 0, 4))
    expect([s.cells.A3.v, s.cells.A4.v, s.cells.A5.v]).toEqual(['x', 2, 'x'])
  })

  it('double-click fill handle goes as far as the neighbouring column', () => {
    const s = enterText(sheet0(), 'E2', '=C2+D2')
    expect(autoFillDownTarget(s, R(4, 1))).toEqual(R(4, 1, 4, 6))
  })
})

describe('formatting', () => {
  it('bold on A1:E1 sets s.bold on all five cells, creating style-only cells', () => {
    let s = createSheet()
    s = enterText(s, 'A1', 'Roll')
    s = applyStyle(s, R(0, 0, 4, 0), { bold: true })
    expect(Object.keys(s.cells)).toEqual(['A1', 'B1', 'C1', 'D1', 'E1'])
    expect(s.cells.A1).toEqual({ v: 'Roll', s: { bold: true } })
    expect(s.cells.E1).toEqual({ s: { bold: true } })
    s = applyStyle(s, R(0, 0, 4, 0), { bold: false })
    expect(s.cells).toEqual({ A1: { v: 'Roll' } })
  })

  it('underline double, strike, number format, colours and super/subscript', () => {
    let s = createSheet()
    s = applyStyle(s, R(0, 0), { underline: 'double', strike: true, numFmt: '0.00', fontColor: '#FF0000', fill: '#FFFF00', fontSize: 14 })
    expect(s.cells.A1.s).toEqual({ underline: 'double', strike: true, numFmt: '0.00', fontColor: '#FF0000', fill: '#FFFF00', fontSize: 14 })
    s = applyStyle(s, R(0, 0), { sub: true })
    s = applyStyle(s, R(0, 0), { sup: true })
    expect(s.cells.A1.s?.sup).toBe(true)
    expect(s.cells.A1.s?.sub).toBeUndefined()
    s = applyStyle(s, R(0, 0), { underline: 'none', fill: undefined, numFmt: 'General', fontSize: 11 })
    expect(s.cells.A1.s).toEqual({ strike: true, fontColor: '#FF0000', sup: true })
  })

  it('All Borders sets every side of every cell', () => {
    const s = applyBorderPreset(createSheet(), R(0, 0, 1, 1), 'all')
    for (const a of ['A1', 'B1', 'A2', 'B2']) expect(s.cells[a].s?.borders).toEqual({ top: 'thin', bottom: 'thin', left: 'thin', right: 'thin' })
  })

  it('Thick Box Border sets only the outside edges', () => {
    const s = applyBorderPreset(createSheet(), R(0, 0, 2, 2), 'thickBox')
    expect(s.cells.A1.s?.borders).toEqual({ top: 'thick', left: 'thick' })
    expect(s.cells.B1.s?.borders).toEqual({ top: 'thick' })
    expect(s.cells.C3.s?.borders).toEqual({ bottom: 'thick', right: 'thick' })
    expect(s.cells.B2).toBeUndefined()
  })

  it('No Border clears the range and the facing sides of neighbours', () => {
    let s = applyBorderPreset(createSheet(), R(0, 0, 2, 2), 'all')
    s = applyBorderPreset(s, R(1, 1), 'none')
    expect(s.cells.B2).toBeUndefined()
    expect(s.cells.B1.s?.borders).toEqual({ top: 'thin', left: 'thin', right: 'thin' })
    expect(s.cells.A2.s?.borders).toEqual({ top: 'thin', bottom: 'thin', left: 'thin' })
  })

  it('number formats, decimals and display', () => {
    expect(stepDecimals(undefined, 0, 1)).toBe('0.0')
    expect(stepDecimals('0.0', 1, 1)).toBe('0.00')
    expect(stepDecimals('#,##0.00', 2, -1)).toBe('#,##0.0')
    expect(stepDecimals('0%', 0, 1)).toBe('0.0%')
    expect(formatCellValue(64, '0.00')).toBe('64.00')
    expect(formatCellValue(1234.56, '0.0')).toBe('1234.6')
    expect(formatCellValue(0.125, '0.0%')).toBe('12.5%')
    expect(formatCellValue({ error: '#DIV/0!' }, 'General')).toBe('#DIV/0!')
  })

  it('indent turns general alignment into left indent; font size steps', () => {
    expect(indentPatch({}, 1)).toEqual({ indent: 1, hAlign: 'left' })
    expect(indentPatch({ hAlign: 'right', indent: 1 }, -1)).toEqual({ indent: undefined, hAlign: 'right' })
    expect(stepFontSize(11, 1)).toBe(12)
    expect(stepFontSize(12, 1)).toBe(14)
    expect(stepFontSize(11, -1)).toBe(10)
  })

  it('whole-row selections format only the used columns', () => {
    const s = sheet0()
    const rect = formatRect({ active: { col: 0, row: 0 }, anchor: { col: 0, row: 0 }, focus: { col: 0, row: 0 }, mode: 'rows' }, s)
    expect(rect).toEqual(R(0, 0, 4, 0))
  })
})

describe('sheet and page', () => {
  it('rename, gridlines, zoom, orientation', () => {
    let wb = sample()
    wb = renameSheet(wb, 0, 'Report')
    expect(wb.sheets[0].name).toBe('Report')
    expect(validateSheetName(wb, 0, 'a/b')).toMatch(/cannot contain/)
    expect(() => renameSheet(wb, 0, '')).toThrow()
    let s = wb.sheets[0]
    s = setGridlines(s, false)
    s = setZoom(s, 120)
    s = setOrientation(s, 'landscape')
    expect([s.showGridlines, s.zoom, s.page.orientation]).toEqual([false, 120, 'landscape'])
    expect(setZoom(s, 1000).zoom).toBe(400)
  })

  it('margins in inches, header centre, page number in footer centre', () => {
    let s = sheet0()
    s = setMargins(s, { top: 1, bottom: 1, left: 1, right: 1 })
    expect(s.page.margins).toEqual({ top: 1, bottom: 1, left: 1, right: 1, header: 0.3, footer: 0.3 })
    s = setMargins(s, MARGIN_PRESETS.wide.margins)
    expect(s.page.margins.header).toBe(0.5)
    s = setHeaderFooter(s, 'header', 'center', 'Student Marks')
    s = setHeaderFooter(s, 'footer', 'center', '&[Page]')
    expect(s.page.header).toEqual({ left: '', center: 'Student Marks', right: '' })
    expect(s.page.footer.center).toBe('&[Page]')
    expect(pageNumberLocation(s)).toBe('footer-center')
  })

  it('column width 20 and row height 30', () => {
    let s = setColumnWidth(sheet0(), 1, 1, 20)
    s = setRowHeight(s, 0, 0, 30)
    expect(s.colWidths).toEqual({ B: 20, E: 12 })
    expect(s.rowHeights).toEqual({ '1': 30 })
    expect(colWidthToPx(8.43)).toBe(64)
    expect(pxToColWidth(colWidthToPx(20))).toBe(20)
    expect(rowHeightToPx(15)).toBe(20)
  })

  it('AutoFit widens a column to its longest text', () => {
    const s = sheet0()
    const fitted = autoFitColumns(s, 1, 1, evaluateSheet(s.cells), (text) => text.length * 7)
    expect(fitted.colWidths.B).toBe(pxToColWidth(14 * 7 + 7))
  })
})

describe('formulas helpers', () => {
  it('AutoSum guesses the numbers above, else to the left', () => {
    const s = sheet0()
    const values = evaluateSheet(s.cells)
    expect(guessSumRange(values, { col: 4, row: 1 })).toEqual(R(2, 1, 3, 1))
    expect(guessSumRange(values, { col: 2, row: 7 })).toEqual(R(2, 1, 2, 6))
    expect(guessSumRange(values, { col: 9, row: 9 })).toBeNull()
  })

  it('maps formulas to skills', () => {
    expect(formulaSkills('=C2+D2')).toEqual(['excel.formula.basic'])
    expect(formulaSkills('=ROUND(AVERAGE(C2:C7),2)')).toEqual(['excel.formula.basic', 'excel.function.average'])
    expect(formulaSkills('=UPPER(B2)')).toEqual(['excel.formula.basic', 'excel.function.text'])
  })

  it('parses Name Box references', () => {
    expect(parseRef('a1:e1')).toEqual({ rect: R(0, 0, 4, 0), mode: 'cells' })
    expect(parseRef('$B$3')).toEqual({ rect: R(1, 2), mode: 'cells' })
    expect(parseRef('C:C')?.mode).toBe('cols')
    expect(parseRef('zz')).toBeNull()
    expect(selectionRef({ active: { col: 0, row: 0 }, anchor: { col: 0, row: 0 }, focus: { col: 4, row: 0 }, mode: 'cells' })).toBe('A1:E1')
  })
})

describe('official sample and restrictions', () => {
  it('loads the official sample spreadsheet and round-trips it unchanged', () => {
    const original = (JSON.parse(raw) as { spreadsheet: WorkbookState }).spreadsheet
    const loaded = normalizeWorkbook(original)
    expect(loaded).toEqual(original)
    expect(JSON.parse(JSON.stringify(loaded))).toEqual(original)
    // A no-op command keeps the identity.
    expect(applyStyle(loaded.sheets[0], R(9, 9), {})).toBe(loaded.sheets[0])
  })

  it('blocks Cut/Copy/Paste, Select All, function keys and the menu key; allows Ctrl+Z', () => {
    const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
      blockedEfficiencyKey({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods })
    for (const k of ['c', 'v', 'x', 'a']) expect(key(k, { ctrlKey: true })).not.toBeNull()
    expect(key('F2')).not.toBeNull()
    expect(key('ContextMenu')).not.toBeNull()
    expect(key('z', { ctrlKey: true })).toBeNull()
    expect(key('y', { ctrlKey: true })).toBeNull()
    expect(key('b', { ctrlKey: true })).toBeNull()
  })
})
