/**
 * Pure workbook model helpers of the Excel simulator: defaults, geometry (characters/points -> pixels),
 * ranges, cell cleaning and display text. Shapes follow src/features/efficiency/contract.ts and the C# parser
 * backend/src/LdcApp.Core/Efficiency/Excel/WorkbookModel.cs.
 */
import type { CellStyle, SheetCell, SheetState, WorkbookState } from '../efficiency/contract.ts'
import {
  SUPPORTED_NUMBER_FORMATS,
  columnName,
  formatValue,
  isErrorValue,
  numberToText,
  roundHalfAway,
  coerceInput,
  toAddress,
  tryParseAddress,
  columnIndex,
  evaluateSheet,
  type CellInput,
  type CellValue,
} from '../../engines/formula/index.ts'

// ------------------------------------------------------------------------------------------ constants

/** Columns A..AZ and rows 1..500 are reachable in the grid. */
export const GRID_COLS = 52
export const GRID_ROWS = 500
export const DEFAULT_COL_WIDTH = 8.43
export const DEFAULT_ROW_HEIGHT = 15
export const DEFAULT_FONT_SIZE = 11
export const DEFAULT_FONT_FAMILY = 'Calibri'
export const MIN_ZOOM = 10
export const MAX_ZOOM = 400
export const MAX_COL_WIDTH = 255
export const MAX_ROW_HEIGHT = 409
export const PAGE_NUMBER_TOKEN = '&[Page]'

export interface CellPos {
  col: number
  row: number
}

/** Inclusive, normalised rectangle of 0-based column/row indexes. */
export interface Rect {
  c1: number
  r1: number
  c2: number
  r2: number
}

export type SelectionMode = 'cells' | 'cols' | 'rows'

export interface Selection {
  /** The active cell (white cell inside the highlighted range). */
  active: CellPos
  /** Corner where the selection started. */
  anchor: CellPos
  /** Opposite corner (moves with Shift+arrows / dragging). */
  focus: CellPos
  mode: SelectionMode
}

// ------------------------------------------------------------------------------------------ workbook defaults

export function defaultPage(): SheetState['page'] {
  return {
    orientation: 'portrait',
    size: 'A4',
    margins: { top: 0.75, bottom: 0.75, left: 0.7, right: 0.7, header: 0.3, footer: 0.3 },
    header: { left: '', center: '', right: '' },
    footer: { left: '', center: '', right: '' },
  }
}

export function createSheet(name = 'Sheet1'): SheetState {
  return { name, cells: {}, colWidths: {}, rowHeights: {}, showGridlines: true, zoom: 100, page: defaultPage() }
}

export function createWorkbook(): WorkbookState {
  return { sheets: [createSheet()] }
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

/**
 * Fills in missing fields (with the C# parser's defaults) without touching what is present, so a complete
 * workbook round-trips unchanged.
 */
export function normalizeWorkbook(input: unknown): WorkbookState {
  const raw = isObject(input) && Array.isArray(input.sheets) ? input.sheets : []
  const sheets = raw.filter(isObject).map((s, i): SheetState => {
    const d = createSheet(`Sheet${i + 1}`)
    const page = isObject(s.page) ? (s.page as Partial<SheetState['page']>) : {}
    return {
      ...d,
      ...(s as Partial<SheetState>),
      name: typeof s.name === 'string' ? s.name : d.name,
      cells: isObject(s.cells) ? (s.cells as SheetState['cells']) : {},
      colWidths: isObject(s.colWidths) ? (s.colWidths as SheetState['colWidths']) : {},
      rowHeights: isObject(s.rowHeights) ? (s.rowHeights as SheetState['rowHeights']) : {},
      showGridlines: typeof s.showGridlines === 'boolean' ? s.showGridlines : true,
      zoom: typeof s.zoom === 'number' ? s.zoom : 100,
      page: {
        ...d.page,
        ...page,
        margins: { ...d.page.margins, ...(isObject(page.margins) ? page.margins : {}) },
        header: { ...d.page.header, ...(isObject(page.header) ? page.header : {}) },
        footer: { ...d.page.footer, ...(isObject(page.footer) ? page.footer : {}) },
      },
    }
  })
  return { sheets: sheets.length > 0 ? sheets : [createSheet()] }
}

// ------------------------------------------------------------------------------------------ geometry

/** Excel column width (characters of the default font) -> pixels at 100% zoom. */
export function colWidthToPx(chars: number): number {
  if (chars <= 0) return 0
  return Math.round(chars * 7 + 5)
}

export function pxToColWidth(px: number): number {
  if (px <= 5) return 0
  return Math.round(((px - 5) / 7) * 100) / 100
}

/** Row height in points -> pixels at 100% zoom. */
export function rowHeightToPx(points: number): number {
  return Math.max(0, Math.round((points * 4) / 3))
}

export function pxToRowHeight(px: number): number {
  return Math.round(px * 0.75 * 100) / 100
}

export function colWidthOf(sheet: SheetState, col: number): number {
  const w = sheet.colWidths[columnName(col)]
  return typeof w === 'number' ? w : DEFAULT_COL_WIDTH
}

/** Explicit row height (points) or undefined when the row uses the automatic height. */
export function explicitRowHeight(sheet: SheetState, row: number): number | undefined {
  const h = sheet.rowHeights[String(row + 1)]
  return typeof h === 'number' ? h : undefined
}

/** Automatic height (points) for a row whose largest font is `fontSize`, as Excel grows rows for big fonts. */
export function autoRowHeightFor(fontSize: number): number {
  if (fontSize <= DEFAULT_FONT_SIZE) return DEFAULT_ROW_HEIGHT
  return Math.max(DEFAULT_ROW_HEIGHT, Math.round((fontSize * 1.34) / 0.75) * 0.75)
}

// ------------------------------------------------------------------------------------------ ranges

export function normRect(a: CellPos, b: CellPos): Rect {
  return { c1: Math.min(a.col, b.col), r1: Math.min(a.row, b.row), c2: Math.max(a.col, b.col), r2: Math.max(a.row, b.row) }
}

export function rectContains(r: Rect, p: CellPos): boolean {
  return p.col >= r.c1 && p.col <= r.c2 && p.row >= r.r1 && p.row <= r.r2
}

export function rectCellCount(r: Rect): number {
  return (r.c2 - r.c1 + 1) * (r.r2 - r.r1 + 1)
}

export function cellRect(p: CellPos): Rect {
  return { c1: p.col, r1: p.row, c2: p.col, r2: p.row }
}

export function addr(col: number, row: number): string {
  return toAddress(col, row)
}

export function posOf(address: string): CellPos | null {
  const a = tryParseAddress(address)
  return a ? { col: a.col, row: a.row } : null
}

/** "A1" or "A1:E1". */
export function rectToRef(r: Rect): string {
  const a = addr(r.c1, r.r1)
  return r.c1 === r.c2 && r.r1 === r.r2 ? a : `${a}:${addr(r.c2, r.r2)}`
}

/** All A1 addresses of a rectangle, row-major. */
export function rectAddresses(r: Rect): string[] {
  const out: string[] = []
  for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) out.push(addr(col, row))
  return out
}

/**
 * Parses a Name Box reference: "B3", "a1:e5", "$A$1", "C:C" (columns), "2:4" (rows). Returns null when invalid
 * or outside the grid.
 */
export function parseRef(text: string): { rect: Rect; mode: SelectionMode } | null {
  const t = text.trim().replaceAll('$', '').toUpperCase()
  if (t === '') return null
  const parts = t.split(':')
  if (parts.length > 2) return null
  const [p1, p2 = p1] = parts
  if (/^[A-Z]{1,3}$/.test(p1) && /^[A-Z]{1,3}$/.test(p2)) {
    try {
      const a = columnIndex(p1)
      const b = columnIndex(p2)
      if (Math.max(a, b) >= GRID_COLS) return null
      return { rect: { c1: Math.min(a, b), c2: Math.max(a, b), r1: 0, r2: GRID_ROWS - 1 }, mode: 'cols' }
    } catch {
      return null
    }
  }
  if (/^\d+$/.test(p1) && /^\d+$/.test(p2)) {
    const a = Number(p1) - 1
    const b = Number(p2) - 1
    if (Math.min(a, b) < 0 || Math.max(a, b) >= GRID_ROWS) return null
    return { rect: { r1: Math.min(a, b), r2: Math.max(a, b), c1: 0, c2: GRID_COLS - 1 }, mode: 'rows' }
  }
  const s = tryParseAddress(p1)
  const e = tryParseAddress(p2)
  if (!s || !e) return null
  const rect = normRect({ col: s.col, row: s.row }, { col: e.col, row: e.row })
  if (rect.c2 >= GRID_COLS || rect.r2 >= GRID_ROWS) return null
  return { rect, mode: 'cells' }
}

export function selectionRect(sel: Selection): Rect {
  const r = normRect(sel.anchor, sel.focus)
  if (sel.mode === 'cols') return { ...r, r1: 0, r2: GRID_ROWS - 1 }
  if (sel.mode === 'rows') return { ...r, c1: 0, c2: GRID_COLS - 1 }
  return r
}

/** Text of the Name Box: "A1", "A1:E1", "B:B", "1:3". */
export function selectionRef(sel: Selection): string {
  const r = normRect(sel.anchor, sel.focus)
  if (sel.mode === 'cols') return `${columnName(r.c1)}:${columnName(r.c2)}`
  if (sel.mode === 'rows') return `${r.r1 + 1}:${r.r2 + 1}`
  return rectToRef(r)
}

export function singleSelection(p: CellPos): Selection {
  return { active: p, anchor: p, focus: p, mode: 'cells' }
}

/** Bounding box of the cells that hold a value or formula, or null for an empty sheet. */
export function usedRect(sheet: SheetState): Rect | null {
  let rect: Rect | null = null
  for (const [key, cell] of Object.entries(sheet.cells)) {
    if (!hasContent(cell)) continue
    const p = posOf(key)
    if (!p) continue
    rect = rect
      ? { c1: Math.min(rect.c1, p.col), r1: Math.min(rect.r1, p.row), c2: Math.max(rect.c2, p.col), r2: Math.max(rect.r2, p.row) }
      : cellRect(p)
  }
  return rect
}

/**
 * Cells a formatting command touches. Whole-row/column selections are limited to the used range (as the C#
 * evaluator expands "1" or "B"), because the contract has no row/column formats.
 */
export function formatRect(sel: Selection, sheet: SheetState): Rect {
  const r = selectionRect(sel)
  if (sel.mode === 'cells') return r
  const used = usedRect(sheet) ?? { c1: 0, r1: 0, c2: 0, r2: 0 }
  if (sel.mode === 'cols') return { c1: r.c1, c2: r.c2, r1: used.r1, r2: used.r2 }
  return { r1: r.r1, r2: r.r2, c1: used.c1, c2: used.c2 }
}

// ------------------------------------------------------------------------------------------ cells and styles

export function hasContent(cell: SheetCell | undefined): boolean {
  if (!cell) return false
  if (typeof cell.f === 'string' && cell.f.length > 1) return true
  return cell.v !== undefined && cell.v !== null && cell.v !== ''
}

const STYLE_DEFAULTS: Record<string, unknown> = {
  bold: false,
  italic: false,
  underline: 'none',
  strike: false,
  fontSize: DEFAULT_FONT_SIZE,
  fontFamily: DEFAULT_FONT_FAMILY,
  sub: false,
  sup: false,
  hAlign: 'general',
  vAlign: 'bottom',
  indent: 0,
  numFmt: 'General',
  wrap: false,
}

/** Removes default-valued and undefined properties; returns undefined when nothing is left. */
export function cleanStyle(s: CellStyle | undefined): CellStyle | undefined {
  if (!s) return undefined
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(s)) {
    if (v === undefined || v === null || v === '') continue
    if (k === 'borders') {
      const b: Record<string, unknown> = {}
      for (const [side, line] of Object.entries(v as Record<string, unknown>)) if (line) b[side] = line
      if (Object.keys(b).length > 0) out.borders = b
      continue
    }
    if (Object.hasOwn(STYLE_DEFAULTS, k) && STYLE_DEFAULTS[k] === v) continue
    out[k] = v
  }
  return Object.keys(out).length > 0 ? (out as CellStyle) : undefined
}

/** Canonical cell: `{v}` or `{f}` plus optional `s`; undefined when the cell carries nothing. */
export function cleanCell(cell: SheetCell | undefined): SheetCell | undefined {
  if (!cell) return undefined
  const out: SheetCell = {}
  if (typeof cell.f === 'string' && cell.f.length > 1) out.f = cell.f
  else if (cell.v !== undefined && cell.v !== null && cell.v !== '') out.v = cell.v
  if (cell.s) out.s = cell.s
  return out.f !== undefined || out.v !== undefined || out.s !== undefined ? out : undefined
}

/** Returns a new cells record with `address` set to the cleaned cell (or removed). */
export function putCell(cells: SheetState['cells'], address: string, cell: SheetCell | undefined): SheetState['cells'] {
  const clean = cleanCell(cell)
  if (!clean) {
    if (!Object.hasOwn(cells, address)) return cells
    const next = { ...cells }
    delete next[address]
    return next
  }
  return { ...cells, [address]: clean }
}

/** Structural equality for JSON-like values (key order ignored). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  return ka.every((k) => Object.hasOwn(b, k) && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

export function styleAt(sheet: SheetState, address: string): CellStyle {
  return sheet.cells[address]?.s ?? {}
}

/** Evaluates a sheet with the formula engine, skipping keys that are not valid A1 addresses. */
export function evaluateCells(cells: SheetState['cells']): Record<string, CellValue> {
  const inputs: Record<string, CellInput> = {}
  for (const [key, cell] of Object.entries(cells)) if (tryParseAddress(key) && cell && typeof cell === 'object') inputs[key] = cell
  return evaluateSheet(inputs)
}

// ------------------------------------------------------------------------------------------ display

const FIXED_FMT_RE = /^(₹|\$)?(#,##0|0)(?:\.(0+))?(%)?$/

export interface NumFmtParts {
  prefix: string
  group: boolean
  places: number
  percent: boolean
}

/** Splits fixed number formats ("0.00", "#,##0", "0.0%", "₹#,##0.00") into parts; null for General/Text/others. */
export function parseNumFmt(numFmt: string | undefined): NumFmtParts | null {
  const m = FIXED_FMT_RE.exec(numFmt ?? '')
  if (!m) return null
  return { prefix: m[1] ?? '', group: m[2] === '#,##0', places: m[3]?.length ?? 0, percent: m[4] === '%' }
}

export function buildNumFmt(p: NumFmtParts): string {
  return `${p.prefix}${p.group ? '#,##0' : '0'}${p.places > 0 ? '.' + '0'.repeat(p.places) : ''}${p.percent ? '%' : ''}`
}

/**
 * Display text of a value. Uses the formula engine's formatValue; fixed formats it does not list (e.g. "0.0" made
 * by Increase Decimal) are rendered with the engine's rounding.
 */
export function formatCellValue(value: CellValue, numFmt: string | undefined): string {
  const fmt = numFmt ?? 'General'
  if (typeof value !== 'number' || (SUPPORTED_NUMBER_FORMATS as readonly string[]).includes(fmt)) return formatValue(value, fmt)
  const p = parseNumFmt(fmt)
  if (!p || !Number.isFinite(value)) return formatValue(value, 'General')
  const x = p.percent ? value * 100 : value
  const r = roundHalfAway(x, p.places)
  const body = Math.abs(r).toLocaleString('en-US', { minimumFractionDigits: p.places, maximumFractionDigits: p.places, useGrouping: p.group })
  return `${r < 0 ? '-' : ''}${p.prefix}${body}${p.percent ? '%' : ''}`
}

/** Number of decimals shown for a value under General (used by Increase/Decrease Decimal). */
export function displayedDecimals(value: CellValue, numFmt: string | undefined): number {
  const p = parseNumFmt(numFmt)
  if (p) return p.places
  if (typeof value !== 'number') return 0
  const text = formatValue(value, 'General')
  if (/e/i.test(text)) return 0
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

export type ValueKind = 'empty' | 'number' | 'text' | 'bool' | 'error'

export function valueKind(v: CellValue): ValueKind {
  if (v === null || v === '') return 'empty'
  if (typeof v === 'number') return 'number'
  if (typeof v === 'string') return 'text'
  if (typeof v === 'boolean') return 'bool'
  return isErrorValue(v) ? 'error' : 'text'
}

/** Text shown in the formula bar / in-cell editor for a stored cell. */
export function cellEditText(cell: SheetCell | undefined): string {
  if (!cell) return ''
  if (typeof cell.f === 'string' && cell.f.length > 1) return cell.f
  const v = cell.v
  if (v === undefined || v === null) return ''
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') {
    const p = parseNumFmt(cell.s?.numFmt)
    return p?.percent ? `${numberToText(roundHalfAway(v * 100, 13))}%` : numberToText(v)
  }
  // Text that would be read back as something else is shown with Excel's leading apostrophe.
  const back = coerceInput(v)
  return back.v === v ? v : `'${v}`
}

export function fontStack(family: string | undefined): string {
  switch (family ?? DEFAULT_FONT_FAMILY) {
    case 'Calibri':
      return 'Calibri, Carlito, "Segoe UI", Arial, sans-serif'
    case 'Arial':
      return 'Arial, "Liberation Sans", Helvetica, sans-serif'
    case 'Times New Roman':
      return '"Times New Roman", "Liberation Serif", Times, serif'
    case 'Cambria':
      return 'Cambria, Caladea, Georgia, serif'
    case 'Mangal':
      return 'Mangal, "Nirmala UI", "Noto Sans Devanagari", sans-serif'
    default:
      return `"${family}", Calibri, Arial, sans-serif`
  }
}

/** Rough text width in pixels at 100% zoom (used for AutoFit and wrapped-row heights). */
export function estimateTextWidth(text: string, style: CellStyle | undefined): number {
  const px = ((style?.fontSize ?? DEFAULT_FONT_SIZE) * 4) / 3
  let units = 0
  for (const ch of text) {
    if (/[ilI.,:;'|!]/.test(ch)) units += 0.28
    else if (/[mwMW@]/.test(ch)) units += 0.85
    else if (/[A-Z]/.test(ch)) units += 0.6
    else if (/[0-9]/.test(ch)) units += 0.507
    else if (ch === ' ') units += 0.25
    else units += 0.5
  }
  return units * px * (style?.bold ? 1.07 : 1)
}
