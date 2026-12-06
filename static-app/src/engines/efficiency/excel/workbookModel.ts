/**
 * Port of backend/src/LdcApp.Core/Efficiency/Excel/WorkbookModel.cs: the Excel-simulator workbook state
 * `{ sheets: [ { name, cells: { A1: { v, f, s } }, colWidths, rowHeights, showGridlines, zoom, page } ] }`
 * (see features/efficiency/contract.ts WorkbookState). Page margins are in inches, column widths in characters,
 * row heights in points.
 */
import { evaluateSheet, parseAddress, toAddress, tryParseAddress, type CellInput, type CellValue } from '../../formula/index.ts'
import { asArray, asObject, containsIgnoreCase, formatRoundTrip, prop, toUpperInvariant, tryParseInt, type JsonObject } from '../dotnet.ts'
import type { Actual } from '../valueMatcher.ts'

export interface CellStyle {
  bold: boolean
  italic: boolean
  underline: string
  strike: boolean
  fontSize: number
  fontColor: string | null
  fontFamily: string
  fill: string | null
  subscript: boolean
  superscript: boolean
  hAlign: string
  vAlign: string
  indent: number
  numFmt: string
  wrap: boolean
  borderTop: string | null
  borderBottom: string | null
  borderLeft: string | null
  borderRight: string | null
}

export const CELL_STYLE_PROP_NAMES = [
  'bold', 'italic', 'underline', 'strike', 'fontSize', 'fontColor', 'fontFamily', 'fill', 'sub', 'sup',
  'hAlign', 'vAlign', 'indent', 'numFmt', 'wrap', 'borderTop', 'borderBottom', 'borderLeft', 'borderRight',
] as const

export const defaultCellStyle = (): CellStyle => ({
  bold: false,
  italic: false,
  underline: 'none',
  strike: false,
  fontSize: 11,
  fontColor: null,
  fontFamily: 'Calibri',
  fill: null,
  subscript: false,
  superscript: false,
  hAlign: 'general',
  vAlign: 'bottom',
  indent: 0,
  numFmt: 'General',
  wrap: false,
  borderTop: null,
  borderBottom: null,
  borderLeft: null,
  borderRight: null,
})

/** CellStyle.Get(prop) */
export function styleGet(s: CellStyle, p: string): Actual {
  switch (p) {
    case 'bold':
      return s.bold
    case 'italic':
      return s.italic
    case 'underline':
      return s.underline
    case 'strike':
      return s.strike
    case 'fontSize':
      return s.fontSize
    case 'fontColor':
    case 'color':
      return s.fontColor
    case 'fontFamily':
      return s.fontFamily
    case 'fill':
      return s.fill
    case 'sub':
    case 'subscript':
      return s.subscript
    case 'sup':
    case 'superscript':
      return s.superscript
    case 'hAlign':
      return s.hAlign
    case 'vAlign':
      return s.vAlign
    case 'indent':
      return s.indent
    case 'numFmt':
      return s.numFmt
    case 'wrap':
      return s.wrap
    case 'borderTop':
      return s.borderTop
    case 'borderBottom':
      return s.borderBottom
    case 'borderLeft':
      return s.borderLeft
    case 'borderRight':
      return s.borderRight
    case 'borders':
      return s.borderTop !== null && s.borderBottom !== null && s.borderLeft !== null && s.borderRight !== null ? s.borderTop : null
    default:
      return null
  }
}

export interface CellModel {
  address: string
  /** null = empty (C# CellValue.Empty). */
  value: CellValue
  formula: string | null
  style: CellStyle
}

export const hasContent = (c: CellModel): boolean => c.formula !== null || c.value !== null

/** CellModel.ContentKey: canonical content for integrity comparison. */
export function contentKey(c: CellModel): string {
  if (c.formula !== null) return 'F:' + toUpperInvariant(c.formula.replaceAll(' ', ''))
  const v = c.value
  if (v === null) return ''
  if (typeof v === 'number') return 'N:' + formatRoundTrip(v)
  if (typeof v === 'string') return 'T:' + v
  if (typeof v === 'boolean') return 'B:' + (v ? 'True' : 'False')
  return 'E:' + v.error
}

export const DEFAULT_COL_WIDTH = 8.43
export const DEFAULT_ROW_HEIGHT = 15

export class SheetModel {
  name = 'Sheet1'
  readonly cells = new Map<string, CellModel>()
  readonly colWidths = new Map<string, number>()
  readonly rowHeights = new Map<number, number>()
  showGridlines = true
  zoom = 100
  orientation = 'portrait'
  paperSize = 'A4'
  marginTop = 0.75
  marginBottom = 0.75
  marginLeft = 0.7
  marginRight = 0.7
  marginHeader = 0.3
  marginFooter = 0.3
  header: [string, string, string] = ['', '', '']
  footer: [string, string, string] = ['', '', '']

  cell(address: string): CellModel {
    return this.cells.get(address) ?? { address, value: null, formula: null, style: defaultCellStyle() }
  }

  colWidth(col: string): number {
    return this.colWidths.get(col) ?? DEFAULT_COL_WIDTH
  }

  rowHeight(row: number): number {
    return this.rowHeights.get(row) ?? DEFAULT_ROW_HEIGHT
  }

  /** Bounding box (0-based inclusive) of cells that have content, or null for an empty sheet. */
  usedRange(): { minCol: number; minRow: number; maxCol: number; maxRow: number } | null {
    let box: { minCol: number; minRow: number; maxCol: number; maxRow: number } | null = null
    for (const c of this.cells.values()) {
      if (!hasContent(c)) continue
      const a = parseAddress(c.address)
      if (box === null) box = { minCol: a.col, minRow: a.row, maxCol: a.col, maxRow: a.row }
      else {
        box.minCol = Math.min(box.minCol, a.col)
        box.minRow = Math.min(box.minRow, a.row)
        box.maxCol = Math.max(box.maxCol, a.col)
        box.maxRow = Math.max(box.maxRow, a.row)
      }
    }
    return box
  }

  evaluate(): Map<string, CellValue> {
    const inputs = new Map<string, CellInput>()
    for (const c of this.cells.values()) {
      if (!hasContent(c)) continue
      inputs.set(c.address, c.formula !== null ? { f: c.formula } : { v: c.value as number | string | boolean })
    }
    return new Map(Object.entries(evaluateSheet(inputs)))
  }

  pageNumberLocation(): string | null {
    const names = ['left', 'center', 'right']
    for (let i = 0; i < 3; i++) if (containsIgnoreCase(this.header[i], '&[Page]')) return 'header-' + names[i]
    for (let i = 0; i < 3; i++) if (containsIgnoreCase(this.footer[i], '&[Page]')) return 'footer-' + names[i]
    return null
  }
}

export interface WorkbookModel {
  sheets: SheetModel[]
}

function str(o: JsonObject | null, k: string): string | null {
  const v = prop(o, k)
  return typeof v === 'string' ? v : null
}

function num(o: JsonObject | null, k: string): number | null {
  const v = prop(o, k)
  return typeof v === 'number' ? v : null
}

function bool(o: JsonObject | null, k: string): boolean {
  return prop(o, k) === true
}

export function parseWorkbook(root: unknown): WorkbookModel {
  if (root === null || root === undefined) throw new Error('Empty workbook JSON.')
  if (!asObject(root)) throw new Error(`The node must be of type 'JsonObject'.`)
  const wb: WorkbookModel = { sheets: [] }
  for (const s of asArray(prop(root as JsonObject, 'sheets')) ?? []) {
    const sheet = asObject(s)
    if (!sheet) continue
    const page = asObject(prop(sheet, 'page')) ?? {}
    const margins = asObject(prop(page, 'margins')) ?? {}
    const header = asObject(prop(page, 'header')) ?? {}
    const footer = asObject(prop(page, 'footer')) ?? {}
    const model = new SheetModel()
    model.name = str(sheet, 'name') ?? `Sheet${wb.sheets.length + 1}`
    const g = prop(sheet, 'showGridlines')
    model.showGridlines = typeof g === 'boolean' ? g : true
    model.zoom = num(sheet, 'zoom') ?? 100
    model.orientation = str(page, 'orientation') ?? 'portrait'
    model.paperSize = str(page, 'size') ?? 'A4'
    model.marginTop = num(margins, 'top') ?? 0.75
    model.marginBottom = num(margins, 'bottom') ?? 0.75
    model.marginLeft = num(margins, 'left') ?? 0.7
    model.marginRight = num(margins, 'right') ?? 0.7
    model.marginHeader = num(margins, 'header') ?? 0.3
    model.marginFooter = num(margins, 'footer') ?? 0.3
    model.header = [str(header, 'left') ?? '', str(header, 'center') ?? '', str(header, 'right') ?? '']
    model.footer = [str(footer, 'left') ?? '', str(footer, 'center') ?? '', str(footer, 'right') ?? '']

    for (const [key, value] of Object.entries(asObject(prop(sheet, 'colWidths')) ?? {})) {
      if (typeof value === 'number') model.colWidths.set(toUpperInvariant(key), value)
    }
    for (const [key, value] of Object.entries(asObject(prop(sheet, 'rowHeights')) ?? {})) {
      const row = tryParseInt(key)
      if (typeof value === 'number' && row !== null) model.rowHeights.set(row, value)
    }
    for (const [key, value] of Object.entries(asObject(prop(sheet, 'cells')) ?? {})) {
      const cell = asObject(value)
      const addr = cell ? tryParseAddress(key) : null
      if (!cell || !addr) continue
      const a = toAddress(addr.col, addr.row)
      const c: CellModel = { address: a, value: null, formula: null, style: parseStyle(asObject(prop(cell, 's'))) }
      const f = str(cell, 'f')
      if (f !== null && f.length > 1) {
        c.formula = f.startsWith('=') ? f : '=' + f
      } else {
        const v = prop(cell, 'v')
        if (typeof v === 'number') c.value = v
        else if (typeof v === 'boolean') c.value = v
        else if (typeof v === 'string' && v.length > 0) c.value = v
      }
      model.cells.set(a, c)
    }
    wb.sheets.push(model)
  }
  if (wb.sheets.length === 0) wb.sheets.push(new SheetModel())
  return wb
}

function parseStyle(s: JsonObject | null): CellStyle {
  if (s === null) return defaultCellStyle()
  const borders = asObject(prop(s, 'borders')) ?? {}
  return {
    bold: bool(s, 'bold'),
    italic: bool(s, 'italic'),
    underline: str(s, 'underline') ?? 'none',
    strike: bool(s, 'strike'),
    fontSize: num(s, 'fontSize') ?? 11,
    fontColor: str(s, 'fontColor'),
    fontFamily: str(s, 'fontFamily') ?? 'Calibri',
    fill: str(s, 'fill'),
    subscript: bool(s, 'sub'),
    superscript: bool(s, 'sup'),
    hAlign: str(s, 'hAlign') ?? 'general',
    vAlign: str(s, 'vAlign') ?? 'bottom',
    indent: num(s, 'indent') ?? 0,
    numFmt: str(s, 'numFmt') ?? 'General',
    wrap: bool(s, 'wrap'),
    borderTop: str(borders, 'top'),
    borderBottom: str(borders, 'bottom'),
    borderLeft: str(borders, 'left'),
    borderRight: str(borders, 'right'),
  }
}
