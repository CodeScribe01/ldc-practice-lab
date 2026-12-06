/**
 * Pure commands of the Excel simulator. Every function takes a sheet/workbook and returns a new one (inputs are
 * never mutated), so the component can keep immutable undo snapshots.
 */
import type { BorderLine, CellStyle, SheetCell, SheetState, WorkbookState } from '../efficiency/contract.ts'
import {
  coerceInput,
  columnName,
  functionsUsed,
  printFormula,
  shiftFormula,
  tryParseFormula,
  type CellValue,
} from '../../engines/formula/index.ts'
import {
  GRID_COLS,
  GRID_ROWS,
  MAX_COL_WIDTH,
  MAX_ROW_HEIGHT,
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_NUMBER_TOKEN,
  addr,
  buildNumFmt,
  cleanCell,
  cleanStyle,
  estimateTextWidth,
  formatCellValue,
  deepEqual,
  hasContent,
  parseNumFmt,
  posOf,
  pxToColWidth,
  rectContains,
  type CellPos,
  type Rect,
} from './model.ts'

// ------------------------------------------------------------------------------------------ data entry

export type EntryResult =
  | { ok: true; cell: { v?: number | string | boolean | null; f?: string } }
  | { ok: false; message: string; position: number }

/** Unbalanced "(" count outside string literals. */
function unclosedParens(text: string): number {
  let depth = 0
  let inString = false
  for (const ch of text) {
    if (ch === '"') inString = !inString
    else if (!inString && ch === '(') depth++
    else if (!inString && ch === ')') depth--
  }
  return depth
}

/**
 * Interprets typed text like Excel (via the engine's coerceInput). Formulas are validated and normalised
 * ("=sum(c2:d2" -> "=SUM(C2:D2)", Excel's automatic closing parenthesis included); a leading "+"/"-" that forms a
 * valid formula becomes one ("+C2+D2" -> "=+C2+D2").
 */
export function parseEntry(raw: string): EntryResult {
  const input = coerceInput(raw)
  let formula = input.f
  if (formula === undefined && /^[+-]/.test(raw) && typeof input.v === 'string') {
    const parsed = tryParseFormula('=' + raw)
    if (parsed.ok && !(parsed.ast.kind === 'unary' && parsed.ast.operand.kind === 'name')) formula = '=' + raw
  }
  if (formula === undefined) return { ok: true, cell: { v: input.v ?? null } }
  let parsed = tryParseFormula(formula)
  if (!parsed.ok) {
    const missing = unclosedParens(formula)
    if (missing > 0) {
      const fixed = tryParseFormula(formula + ')'.repeat(missing))
      if (fixed.ok) parsed = fixed
    }
  }
  if (!parsed.ok) return { ok: false, message: parsed.error.message, position: parsed.error.position }
  return { ok: true, cell: { f: printFormula(parsed.ast) } }
}

/** Writes an entry into a cell, keeping its style. Formulas drop `v`; empty input removes the value. */
export function setCellContent(sheet: SheetState, address: string, content: { v?: SheetCell['v']; f?: string }): SheetState {
  const old = sheet.cells[address]
  return withCells(sheet, (set) => set(address, { ...(content.f ? { f: content.f } : { v: content.v ?? null }), s: old?.s }))
}

/** Types `raw` into a cell. Throws Error when the formula is invalid (use parseEntry to validate first). */
export function enterText(sheet: SheetState, address: string, raw: string): SheetState {
  const r = parseEntry(raw)
  if (!r.ok) throw new Error(r.message)
  return setCellContent(sheet, address, r.cell)
}

/**
 * Ctrl+Enter: puts the entry in every cell of the range, adjusting relative references from the active cell.
 */
export function enterIntoRange(sheet: SheetState, rect: Rect, active: CellPos, raw: string): SheetState {
  const r = parseEntry(raw)
  if (!r.ok) throw new Error(r.message)
  return withCells(sheet, (set) => {
    for (let row = rect.r1; row <= rect.r2; row++) {
      for (let col = rect.c1; col <= rect.c2; col++) {
        let content = r.cell
        if (r.cell.f && (row !== active.row || col !== active.col)) {
          try {
            content = { f: shiftFormula(r.cell.f, row - active.row, col - active.col) }
          } catch {
            content = r.cell
          }
        }
        const key = addr(col, row)
        const old = sheet.cells[key]
        set(key, { ...(content.f ? { f: content.f } : { v: content.v ?? null }), s: old?.s })
      }
    }
  })
}

/** Batch-edits cells: `set` stores the cleaned cell (or removes it); unchanged cells keep their identity. */
function withCells(sheet: SheetState, edit: (set: (key: string, cell: SheetCell | undefined) => void) => void): SheetState {
  let draft: SheetState['cells'] | null = null
  const set = (key: string, cell: SheetCell | undefined): void => {
    const clean = cleanCell(cell)
    const current = (draft ?? sheet.cells)[key]
    if (deepEqual(current, clean)) return
    draft ??= { ...sheet.cells }
    if (clean) draft[key] = clean
    else delete draft[key]
  }
  edit(set)
  return draft ? { ...sheet, cells: draft } : sheet
}

function mapCellsInRect(sheet: SheetState, rect: Rect, fn: (cell: SheetCell) => SheetCell | undefined): SheetState {
  return withCells(sheet, (set) => {
    for (const [key, cell] of Object.entries(sheet.cells)) {
      const p = posOf(key)
      if (p && rectContains(rect, p)) set(key, fn(cell))
    }
  })
}

/** Delete key: removes values/formulas, keeps formats. */
export function clearContents(sheet: SheetState, rect: Rect): SheetState {
  return mapCellsInRect(sheet, rect, (c) => (c.s ? { s: c.s } : undefined))
}

export function clearFormats(sheet: SheetState, rect: Rect): SheetState {
  return mapCellsInRect(sheet, rect, (c) => ({ v: c.v, f: c.f }))
}

export function clearAll(sheet: SheetState, rect: Rect): SheetState {
  return mapCellsInRect(sheet, rect, () => undefined)
}

// ------------------------------------------------------------------------------------------ formatting

export type StylePatch = Partial<CellStyle> | ((old: CellStyle) => Partial<CellStyle>)

function mergeStyle(old: CellStyle, patch: Partial<CellStyle>): CellStyle | undefined {
  const next: CellStyle = { ...old, ...patch }
  if (patch.sup === true) delete next.sub
  if (patch.sub === true) delete next.sup
  return cleanStyle(next)
}

/**
 * Applies a style patch to every cell of the range (creating style-only cells). A property set to `undefined`
 * is removed (back to the default).
 */
export function applyStyle(sheet: SheetState, rect: Rect, patch: StylePatch): SheetState {
  return withCells(sheet, (set) => {
    for (let row = rect.r1; row <= rect.r2; row++) {
      for (let col = rect.c1; col <= rect.c2; col++) {
        const key = addr(col, row)
        const old = sheet.cells[key]
        const p = typeof patch === 'function' ? patch(old?.s ?? {}) : patch
        set(key, { ...old, s: mergeStyle(old?.s ?? {}, p) })
      }
    }
  })
}

export type BorderSide = 'top' | 'bottom' | 'left' | 'right'

/** Per-edge border change: a line style sets, null clears, undefined leaves unchanged. */
export interface BorderEdges {
  top?: BorderLine | null
  bottom?: BorderLine | null
  left?: BorderLine | null
  right?: BorderLine | null
  insideH?: BorderLine | null
  insideV?: BorderLine | null
}

export type BorderPreset =
  | 'bottom'
  | 'top'
  | 'left'
  | 'right'
  | 'none'
  | 'all'
  | 'outside'
  | 'thickBox'
  | 'bottomDouble'
  | 'thickBottom'
  | 'topBottom'
  | 'topThickBottom'
  | 'topDoubleBottom'

export const BORDER_PRESETS: Record<BorderPreset, { label: string; edges: BorderEdges }> = {
  bottom: { label: 'Bottom Border', edges: { bottom: 'thin' } },
  top: { label: 'Top Border', edges: { top: 'thin' } },
  left: { label: 'Left Border', edges: { left: 'thin' } },
  right: { label: 'Right Border', edges: { right: 'thin' } },
  none: { label: 'No Border', edges: { top: null, bottom: null, left: null, right: null, insideH: null, insideV: null } },
  all: { label: 'All Borders', edges: { top: 'thin', bottom: 'thin', left: 'thin', right: 'thin', insideH: 'thin', insideV: 'thin' } },
  outside: { label: 'Outside Borders', edges: { top: 'thin', bottom: 'thin', left: 'thin', right: 'thin' } },
  thickBox: { label: 'Thick Box Border', edges: { top: 'thick', bottom: 'thick', left: 'thick', right: 'thick' } },
  bottomDouble: { label: 'Bottom Double Border', edges: { bottom: 'double' } },
  thickBottom: { label: 'Thick Bottom Border', edges: { bottom: 'thick' } },
  topBottom: { label: 'Top and Bottom Border', edges: { top: 'thin', bottom: 'thin' } },
  topThickBottom: { label: 'Top and Thick Bottom Border', edges: { top: 'thin', bottom: 'thick' } },
  topDoubleBottom: { label: 'Top and Double Bottom Border', edges: { top: 'thin', bottom: 'double' } },
}

function withBorder(s: CellStyle, side: BorderSide, line: BorderLine | null): CellStyle {
  const borders = { ...s.borders }
  if (line) borders[side] = line
  else delete borders[side]
  return { ...s, borders }
}

const OPPOSITE: Record<BorderSide, BorderSide> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
const SIDES: readonly BorderSide[] = ['top', 'bottom', 'left', 'right']

/**
 * Sets borders on a range. Outer edges use top/bottom/left/right, lines between cells insideH/insideV. Clearing an
 * outer edge also clears the facing side of the neighbouring cell (it is the same visible line).
 */
export function setBorders(sheet: SheetState, rect: Rect, edges: BorderEdges): SheetState {
  const sideLine = (row: number, col: number, side: BorderSide): BorderLine | null | undefined => {
    switch (side) {
      case 'top':
        return row === rect.r1 ? edges.top : edges.insideH
      case 'bottom':
        return row === rect.r2 ? edges.bottom : edges.insideH
      case 'left':
        return col === rect.c1 ? edges.left : edges.insideV
      case 'right':
        return col === rect.c2 ? edges.right : edges.insideV
    }
  }
  const restyle = (set: (key: string, cell: SheetCell | undefined) => void, col: number, row: number, changes: [BorderSide, BorderLine | null][]): void => {
    if (changes.length === 0 || col < 0 || row < 0 || col >= GRID_COLS || row >= GRID_ROWS) return
    const key = addr(col, row)
    const old = sheet.cells[key]
    let s: CellStyle = old?.s ?? {}
    for (const [side, line] of changes) s = withBorder(s, side, line)
    set(key, { ...old, s: cleanStyle(s) })
  }
  return withCells(sheet, (set) => {
    for (let row = rect.r1; row <= rect.r2; row++) {
      for (let col = rect.c1; col <= rect.c2; col++) {
        const changes: [BorderSide, BorderLine | null][] = []
        for (const side of SIDES) {
          const line = sideLine(row, col, side)
          if (line !== undefined) changes.push([side, line])
        }
        restyle(set, col, row, changes)
      }
    }
    // A cleared outer edge also clears the neighbouring cell's facing side (the same visible line).
    for (const side of SIDES) {
      if (edges[side] !== null) continue
      const opposite = OPPOSITE[side]
      const hasSide = (col: number, row: number): boolean => Boolean(sheet.cells[addr(col, row)]?.s?.borders?.[opposite])
      if (side === 'top' || side === 'bottom') {
        const row = side === 'top' ? rect.r1 - 1 : rect.r2 + 1
        if (row < 0 || row >= GRID_ROWS) continue
        for (let col = rect.c1; col <= rect.c2; col++) if (hasSide(col, row)) restyle(set, col, row, [[opposite, null]])
      } else {
        const col = side === 'left' ? rect.c1 - 1 : rect.c2 + 1
        if (col < 0 || col >= GRID_COLS) continue
        for (let row = rect.r1; row <= rect.r2; row++) if (hasSide(col, row)) restyle(set, col, row, [[opposite, null]])
      }
    }
  })
}

export function applyBorderPreset(sheet: SheetState, rect: Rect, preset: BorderPreset): SheetState {
  return setBorders(sheet, rect, BORDER_PRESETS[preset].edges)
}

/** Increase/Decrease Decimal: "General" (showing `shown` decimals) -> "0.0", "0.00" -> "0.0", "#,##0" -> "#,##0.0"... */
export function stepDecimals(numFmt: string | undefined, shown: number, delta: number): string {
  const p = parseNumFmt(numFmt) ?? { prefix: '', group: false, places: shown, percent: false }
  const places = Math.max(0, Math.min(10, p.places + delta))
  return buildNumFmt({ ...p, places })
}

export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72]

/** Grow/Shrink Font: next size in Excel's list. */
export function stepFontSize(current: number, dir: 1 | -1): number {
  if (dir > 0) return FONT_SIZES.find((s) => s > current) ?? Math.min(409, current + 10)
  return [...FONT_SIZES].reverse().find((s) => s < current) ?? Math.max(1, current - 1)
}

/** Increase/Decrease Indent: general alignment becomes left (indent), as in Excel. */
export function indentPatch(old: CellStyle, delta: 1 | -1): Partial<CellStyle> {
  const indent = Math.max(0, Math.min(15, (old.indent ?? 0) + delta))
  const hAlign = old.hAlign === 'right' || old.hAlign === 'left' ? old.hAlign : indent > 0 ? 'left' : old.hAlign
  return { indent: indent || undefined, hAlign }
}

// ------------------------------------------------------------------------------------------ fill handle

/**
 * Range the fill handle extends to when dragged to `pos`: one direction only (the larger move wins), or null
 * when the pointer is still inside the source.
 */
export function fillTarget(src: Rect, pos: CellPos): Rect | null {
  const down = pos.row - src.r2
  const up = src.r1 - pos.row
  const right = pos.col - src.c2
  const left = src.c1 - pos.col
  const vertical = Math.max(down, up, 0)
  const horizontal = Math.max(right, left, 0)
  if (vertical === 0 && horizontal === 0) return null
  if (vertical >= horizontal) return down > 0 ? { ...src, r2: pos.row } : { ...src, r1: pos.row }
  return right > 0 ? { ...src, c2: pos.col } : { ...src, c1: pos.col }
}

const mod = (a: number, n: number): number => ((a % n) + n) % n

/**
 * Fill handle: copies the source block (values, formulas, styles) over `dest`, which contains `src` and extends
 * it. Formulas are adjusted with the engine's shiftFormula (relative parts move, $ parts stay).
 */
export function fillRange(sheet: SheetState, src: Rect, dest: Rect): SheetState {
  const h = src.r2 - src.r1 + 1
  const w = src.c2 - src.c1 + 1
  return withCells(sheet, (set) => {
    for (let row = dest.r1; row <= dest.r2; row++) {
      for (let col = dest.c1; col <= dest.c2; col++) {
        if (rectContains(src, { col, row })) continue
        const sRow = src.r1 + mod(row - src.r1, h)
        const sCol = src.c1 + mod(col - src.c1, w)
        const source = sheet.cells[addr(sCol, sRow)]
        let cell: SheetCell | undefined
        if (source) {
          cell = {}
          if (source.f) {
            try {
              cell.f = shiftFormula(source.f, row - sRow, col - sCol)
            } catch {
              cell.f = source.f
            }
          } else if (source.v !== undefined) cell.v = source.v
          if (source.s) cell.s = source.s
        }
        set(addr(col, row), cell)
      }
    }
  })
}

/**
 * Double-click on the fill handle: fills down as far as the data in the neighbouring column goes (left column
 * first, then right). Returns null when there is nothing to fill.
 */
export function autoFillDownTarget(sheet: SheetState, src: Rect): Rect | null {
  const filled = (col: number, row: number): boolean => col >= 0 && col < GRID_COLS && hasContent(sheet.cells[addr(col, row)])
  for (const col of [src.c1 - 1, src.c2 + 1]) {
    if (!filled(col, src.r1) && !filled(col, src.r2 + 1)) continue
    let row = src.r2
    while (row + 1 < GRID_ROWS && filled(col, row + 1)) row++
    if (row > src.r2) return { ...src, r2: row }
  }
  return null
}

// ------------------------------------------------------------------------------------------ dimensions

export function setColumnWidth(sheet: SheetState, c1: number, c2: number, width: number): SheetState {
  const w = Math.round(Math.max(0, Math.min(MAX_COL_WIDTH, width)) * 100) / 100
  const colWidths = { ...sheet.colWidths }
  for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) colWidths[columnName(c)] = w
  return { ...sheet, colWidths }
}

export function setRowHeight(sheet: SheetState, r1: number, r2: number, height: number): SheetState {
  const h = Math.round(Math.max(0, Math.min(MAX_ROW_HEIGHT, height)) * 100) / 100
  const rowHeights = { ...sheet.rowHeights }
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) rowHeights[String(r + 1)] = h
  return { ...sheet, rowHeights }
}

/** AutoFit Row Height: removes explicit heights so rows size to their content. */
export function autoFitRows(sheet: SheetState, r1: number, r2: number): SheetState {
  const rowHeights = { ...sheet.rowHeights }
  for (let r = r1; r <= r2; r++) delete rowHeights[String(r + 1)]
  return { ...sheet, rowHeights }
}

export type MeasureText = (text: string, style: CellStyle | undefined) => number

/** AutoFit Column Width from the displayed text of each cell (pixels at 100% -> characters). */
export function autoFitColumns(
  sheet: SheetState,
  c1: number,
  c2: number,
  values: Readonly<Record<string, CellValue>>,
  measure: MeasureText = estimateTextWidth,
): SheetState {
  const widest = new Map<number, number>()
  for (const [key, cell] of Object.entries(sheet.cells)) {
    const p = posOf(key)
    if (!p || p.col < c1 || p.col > c2 || !hasContent(cell)) continue
    const text = formatCellValue(values[key] ?? null, cell.s?.numFmt)
    const px = measure(text, cell.s) + 7 + (cell.s?.indent ?? 0) * 9
    widest.set(p.col, Math.max(widest.get(p.col) ?? 0, px))
  }
  let next = sheet
  for (let c = c1; c <= c2; c++) {
    const px = widest.get(c)
    if (px !== undefined) next = setColumnWidth(next, c, c, Math.max(1, pxToColWidth(Math.ceil(px))))
  }
  return next
}

// ------------------------------------------------------------------------------------------ sheet and page

/** Excel's sheet name rules; returns an error message or null. */
export function validateSheetName(wb: WorkbookState, index: number, name: string): string | null {
  if (name.trim() === '') return 'The sheet name cannot be blank.'
  if (name.length > 31) return 'A sheet name cannot contain more than 31 characters.'
  if (/[:\\/?*[\]]/.test(name)) return 'A sheet name cannot contain any of these characters: : \\ / ? * [ ]'
  if (name.startsWith("'") || name.endsWith("'")) return 'A sheet name cannot begin or end with an apostrophe.'
  if (wb.sheets.some((s, i) => i !== index && s.name.toLowerCase() === name.toLowerCase())) {
    return 'That name is already taken. Try a different one.'
  }
  return null
}

export function renameSheet(wb: WorkbookState, index: number, name: string): WorkbookState {
  const error = validateSheetName(wb, index, name)
  if (error) throw new Error(error)
  return updateSheet(wb, index, (s) => (s.name === name ? s : { ...s, name }))
}

export function updateSheet(wb: WorkbookState, index: number, fn: (s: SheetState) => SheetState): WorkbookState {
  const old = wb.sheets[index]
  if (!old) return wb
  const next = fn(old)
  if (next === old) return wb
  const sheets = wb.sheets.slice()
  sheets[index] = next
  return { ...wb, sheets }
}

export function setGridlines(sheet: SheetState, show: boolean): SheetState {
  return sheet.showGridlines === show ? sheet : { ...sheet, showGridlines: show }
}

export function clampZoom(zoom: number): number {
  return Math.round(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)))
}

export function setZoom(sheet: SheetState, zoom: number): SheetState {
  const z = clampZoom(zoom)
  return sheet.zoom === z ? sheet : { ...sheet, zoom: z }
}

export function setOrientation(sheet: SheetState, orientation: 'portrait' | 'landscape'): SheetState {
  return sheet.page.orientation === orientation ? sheet : { ...sheet, page: { ...sheet.page, orientation } }
}

export function setPaperSize(sheet: SheetState, size: string): SheetState {
  return sheet.page.size === size ? sheet : { ...sheet, page: { ...sheet.page, size } }
}

export type Margins = SheetState['page']['margins']

export const MARGIN_PRESETS: Record<'normal' | 'wide' | 'narrow', { label: string; margins: Margins }> = {
  normal: { label: 'Normal', margins: { top: 0.75, bottom: 0.75, left: 0.7, right: 0.7, header: 0.3, footer: 0.3 } },
  wide: { label: 'Wide', margins: { top: 1, bottom: 1, left: 1, right: 1, header: 0.5, footer: 0.5 } },
  narrow: { label: 'Narrow', margins: { top: 0.75, bottom: 0.75, left: 0.25, right: 0.25, header: 0.3, footer: 0.3 } },
}

export function setMargins(sheet: SheetState, margins: Partial<Margins>): SheetState {
  const m = { ...sheet.page.margins }
  for (const [k, v] of Object.entries(margins) as [keyof Margins, number | undefined][]) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) m[k] = Math.round(v * 1000) / 1000
  }
  return { ...sheet, page: { ...sheet.page, margins: m } }
}

export type HFPart = 'header' | 'footer'
export type HFSection = 'left' | 'center' | 'right'

export function setHeaderFooter(sheet: SheetState, part: HFPart, section: HFSection, text: string): SheetState {
  if (sheet.page[part][section] === text) return sheet
  return { ...sheet, page: { ...sheet.page, [part]: { ...sheet.page[part], [section]: text } } }
}

/** Header/footer section texts in Excel's codes; "&[Page]" is the page number. */
export const HF_CODES = [
  { label: 'Page Number', code: PAGE_NUMBER_TOKEN },
  { label: 'Number of Pages', code: '&[Pages]' },
  { label: 'Current Date', code: '&[Date]' },
  { label: 'Current Time', code: '&[Time]' },
  { label: 'Sheet Name', code: '&[Tab]' },
] as const

// ------------------------------------------------------------------------------------------ formulas

/** AutoSum range guess: numbers directly above the cell, otherwise numbers directly to its left. */
export function guessSumRange(values: Readonly<Record<string, CellValue>>, pos: CellPos): Rect | null {
  const numeric = (col: number, row: number): boolean => col >= 0 && row >= 0 && typeof values[addr(col, row)] === 'number'
  if (numeric(pos.col, pos.row - 1)) {
    let r = pos.row - 1
    while (numeric(pos.col, r - 1)) r--
    return { c1: pos.col, c2: pos.col, r1: r, r2: pos.row - 1 }
  }
  if (numeric(pos.col - 1, pos.row)) {
    let c = pos.col - 1
    while (numeric(c - 1, pos.row)) c--
    return { r1: pos.row, r2: pos.row, c1: c, c2: pos.col - 1 }
  }
  return null
}

const FUNCTION_SKILLS: Record<string, string> = {
  SUM: 'excel.function.sum',
  AVERAGE: 'excel.function.average',
  MAX: 'excel.function.max',
  MIN: 'excel.function.min',
  UPPER: 'excel.function.text',
  LOWER: 'excel.function.text',
  PROPER: 'excel.function.text',
  TRIM: 'excel.function.text',
  LEN: 'excel.function.text',
  CONCATENATE: 'excel.function.text',
}

/** Skills shown by an entered formula: excel.formula.basic plus the function skills it uses. */
export function formulaSkills(formula: string): string[] {
  const skills = ['excel.formula.basic']
  try {
    for (const fn of functionsUsed(formula)) {
      const s = FUNCTION_SKILLS[fn]
      if (s && !skills.includes(s)) skills.push(s)
    }
  } catch {
    // invalid formulas only count as basic
  }
  return skills
}

/** True when a reference may be inserted at the end of `text` (formula "point" mode). */
export function canInsertReference(text: string): boolean {
  if (!text.startsWith('=')) return false
  return /[=+\-*/^(,:&<>]\s*$/.test(text)
}

/** Page-number location as the evaluator reports it ("footer-center"), or null. */
export function pageNumberLocation(sheet: SheetState): string | null {
  for (const part of ['header', 'footer'] as const) {
    for (const section of ['left', 'center', 'right'] as const) {
      if (sheet.page[part][section].toLowerCase().includes(PAGE_NUMBER_TOKEN.toLowerCase())) return `${part}-${section}`
    }
  }
  return null
}

const REF_RE = /(?<![A-Za-z0-9_.$])(\$?[A-Za-z]{1,3}\$?\d{1,7})(?::(\$?[A-Za-z]{1,3}\$?\d{1,7}))?(?![A-Za-z0-9_(])/g

/** Cell references in formula text (string literals ignored), for coloured highlights while editing. */
export function formulaRefRects(text: string): Rect[] {
  if (!text.startsWith('=')) return []
  const body = text.replace(/"[^"]*"?/g, (m) => ' '.repeat(m.length))
  const out: Rect[] = []
  for (const m of body.matchAll(REF_RE)) {
    const a = posOf(m[1])
    const b = m[2] ? posOf(m[2]) : a
    if (!a || !b || Math.max(a.col, b.col) >= GRID_COLS || Math.max(a.row, b.row) >= GRID_ROWS) continue
    out.push({ c1: Math.min(a.col, b.col), r1: Math.min(a.row, b.row), c2: Math.max(a.col, b.col), r2: Math.max(a.row, b.row) })
  }
  return out
}
