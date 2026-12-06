/**
 * Numeric text recognition shared by cell-input coercion and formula arithmetic ("12"+1).
 * Accepts optional surrounding whitespace, a leading sign, thousands separators
 * (western "1,234,567" or Indian "12,34,567"), decimals, an exponent and a trailing "%".
 */
const NUMERIC_RE = /^([+-])?(\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3}|\d+)?(?:\.(\d*))?(?:[eE]([+-]?\d+))?(%)?$/

export function trimWhitespace(s: string): string {
  return s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')
}

/** Returns the number represented by `text`, or null if it is not numeric. */
export function parseNumericText(text: string): number | null {
  const m = NUMERIC_RE.exec(trimWhitespace(text))
  if (!m) return null
  const [, sign = '', intPart = '', frac, exp, percent] = m
  if (intPart === '' && (frac === undefined || frac === '')) return null
  const literal = `${sign}${intPart.replaceAll(',', '') || '0'}.${frac ?? ''}0e${exp ?? '0'}`
  let value = Number(literal)
  if (!Number.isFinite(value)) return null
  if (percent) value /= 100
  return value === 0 ? 0 : value
}
