/** A1-style address helpers. Columns and rows are 0-based internally. */

export const MAX_COLS = 16384 // A..XFD
export const MAX_ROWS = 1048576
/** Largest range expandRange() will materialise. */
export const MAX_EXPAND_CELLS = 1_000_000

export interface CellAddress {
  col: number
  row: number
  colAbs: boolean
  rowAbs: boolean
}

export interface RangeAddress {
  start: CellAddress
  end: CellAddress
}

const CELL_RE = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})$/

export function isValidCol(col: number): boolean {
  return Number.isInteger(col) && col >= 0 && col < MAX_COLS
}

export function isValidRow(row: number): boolean {
  return Number.isInteger(row) && row >= 0 && row < MAX_ROWS
}

/** "A" -> 0, "xfd" -> 16383. Throws RangeError for invalid names. */
export function columnIndex(name: string): number {
  if (!/^[A-Za-z]{1,3}$/.test(name)) throw new RangeError(`Invalid column name: ${name}`)
  let n = 0
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  if (n > MAX_COLS) throw new RangeError(`Column out of range: ${name}`)
  return n - 1
}

/** 0 -> "A", 16383 -> "XFD". Throws RangeError for out-of-range indexes. */
export function columnName(index: number): string {
  if (!isValidCol(index)) throw new RangeError(`Invalid column index: ${index}`)
  let n = index + 1
  let s = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    s = String.fromCharCode(65 + rem) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

/** Parses "B3", "$B$3", "b$3"... Returns null when invalid or out of bounds. */
export function tryParseAddress(ref: string): CellAddress | null {
  const m = CELL_RE.exec(ref.trim())
  if (!m) return null
  const letters = m[2].toUpperCase()
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  const col = n - 1
  const row = Number(m[4]) - 1
  if (!isValidCol(col) || !isValidRow(row)) return null
  return { col, row, colAbs: m[1] === '$', rowAbs: m[3] === '$' }
}

/** Parses an A1 address; throws RangeError when invalid. */
export function parseAddress(ref: string): CellAddress {
  const a = tryParseAddress(ref)
  if (!a) throw new RangeError(`Invalid cell address: ${ref}`)
  return a
}

/** (1, 2) -> "B3"; optional absolute markers -> "$B$3". */
export function toAddress(col: number, row: number, colAbs = false, rowAbs = false): string {
  if (!isValidRow(row)) throw new RangeError(`Invalid row index: ${row}`)
  return `${colAbs ? '$' : ''}${columnName(col)}${rowAbs ? '$' : ''}${row + 1}`
}

/** Formats an address keeping its absolute markers. */
export function formatAddress(a: CellAddress): string {
  return toAddress(a.col, a.row, a.colAbs, a.rowAbs)
}

/**
 * Orders the corners of a range so that start is top-left and end is bottom-right.
 * Each coordinate keeps its own absolute marker (as Excel does).
 */
export function normalizeRange(start: CellAddress, end: CellAddress): RangeAddress {
  const [c1, c1Abs, c2, c2Abs] =
    start.col <= end.col ? [start.col, start.colAbs, end.col, end.colAbs] : [end.col, end.colAbs, start.col, start.colAbs]
  const [r1, r1Abs, r2, r2Abs] =
    start.row <= end.row ? [start.row, start.rowAbs, end.row, end.rowAbs] : [end.row, end.rowAbs, start.row, start.rowAbs]
  return {
    start: { col: c1, row: r1, colAbs: c1Abs, rowAbs: r1Abs },
    end: { col: c2, row: r2, colAbs: c2Abs, rowAbs: r2Abs },
  }
}

/** Parses "A1:B3" (any corner order) or a single cell "A1". Throws RangeError when invalid. */
export function parseRange(range: string): RangeAddress {
  const parts = range.split(':')
  if (parts.length > 2) throw new RangeError(`Invalid range: ${range}`)
  const start = parseAddress(parts[0])
  const end = parts.length === 2 ? parseAddress(parts[1]) : start
  return normalizeRange(start, end)
}

/** "A1:B2" -> ["A1","B1","A2","B2"] (row-major, no $ markers). */
export function expandRange(range: string): string[] {
  const { start, end } = parseRange(range)
  const count = (end.col - start.col + 1) * (end.row - start.row + 1)
  if (count > MAX_EXPAND_CELLS) throw new RangeError(`Range too large to expand: ${range}`)
  const out: string[] = []
  for (let r = start.row; r <= end.row; r++) {
    for (let c = start.col; c <= end.col; c++) out.push(toAddress(c, r))
  }
  return out
}

/** Normalises a cell address to uppercase without $ markers ("$b$3" -> "B3"). */
export function normalizeAddress(ref: string): string {
  const a = parseAddress(ref)
  return toAddress(a.col, a.row)
}

/** Numeric key that sorts in row-major order. */
export function cellKey(col: number, row: number): number {
  return row * MAX_COLS + col
}
