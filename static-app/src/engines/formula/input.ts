import { parseNumericText, trimWhitespace } from './numericText.ts'
import type { CellInput } from './types.ts'

/**
 * Interprets text typed into a cell the way Excel does:
 * "" -> empty, "=..." -> formula, "'text" -> literal text, TRUE/FALSE -> boolean,
 * numeric text ("1,234.5", "-7", "50%", "1e3") -> number, anything else -> text as typed.
 */
export function coerceInput(raw: string): CellInput {
  if (raw === '') return { v: null }
  if (raw.startsWith('=') && raw.length > 1) return { f: raw }
  if (raw.startsWith("'")) return { v: raw.slice(1) }
  const upper = trimWhitespace(raw).toUpperCase()
  if (upper === 'TRUE') return { v: true }
  if (upper === 'FALSE') return { v: false }
  const n = parseNumericText(raw)
  return n === null ? { v: raw } : { v: n }
}
