/**
 * Decimal-digit helpers shared by ROUND, number formatting and number -> text conversion.
 *
 * Like Excel, numbers are first reduced to 15 significant digits; all further rounding is
 * done on that decimal digit string (half away from zero), so e.g. ROUND(2.675, 2) = 2.68.
 *
 * A Digits value represents |x| = 0.D x 10^pointPos, i.e. `pointPos` digits of D come before
 * the decimal point. An empty digit string means zero.
 */
export interface Digits {
  readonly digits: string
  readonly pointPos: number
}

const ZERO: Digits = { digits: '', pointPos: 0 }

/** Decomposes |x| into `sig` significant decimal digits (x must be finite). */
export function decompose(x: number, sig = 15): Digits {
  const a = Math.abs(x)
  if (a === 0) return ZERO
  // toExponential is exact and rounds exact ties up (the C# port reproduces this with BigInteger).
  const s = a.toExponential(sig - 1) // "d.ddddde+N"
  const ePos = s.search(/e/i)
  const mantissa = s.slice(0, ePos).replace('.', '')
  const exp = Number(s.slice(ePos + 1))
  return stripTrailingZeros({ digits: mantissa, pointPos: exp + 1 })
}

export function stripTrailingZeros(d: Digits): Digits {
  const digits = d.digits.replace(/0+$/, '')
  return digits === '' ? ZERO : { digits, pointPos: d.pointPos }
}

/** Keeps the first `keep` digits, rounding half away from zero. */
export function roundAt(d: Digits, keep: number): Digits {
  const { digits, pointPos } = d
  if (keep >= digits.length) return d
  if (keep < 0) return ZERO
  const roundUp = digits.charCodeAt(keep) >= 53 // '5'
  if (keep === 0) return roundUp ? { digits: '1', pointPos: pointPos + 1 } : ZERO
  const head = digits.slice(0, keep).split('').map(Number)
  if (roundUp) {
    let i = head.length - 1
    while (i >= 0 && head[i] === 9) {
      head[i] = 0
      i--
    }
    if (i < 0) return stripTrailingZeros({ digits: '1' + head.join(''), pointPos: pointPos + 1 })
    head[i]++
  }
  return stripTrailingZeros({ digits: head.join(''), pointPos })
}

/** Rounds to `places` decimal places (negative = tens, hundreds, ...). */
export function roundToPlaces(d: Digits, places: number): Digits {
  return roundAt(d, d.pointPos + places)
}

/** Plain decimal rendering of a Digits value ("0.00123", "1500"). */
export function renderPlain(d: Digits): string {
  const { digits, pointPos } = d
  if (digits === '') return '0'
  if (pointPos <= 0) return '0.' + '0'.repeat(-pointPos) + digits
  if (pointPos >= digits.length) return digits + '0'.repeat(pointPos - digits.length)
  return digits.slice(0, pointPos) + '.' + digits.slice(pointPos)
}

/** Scientific rendering in Excel style ("1.23457E+11", "1E-10"). */
export function renderScientific(d: Digits): string {
  if (d.digits === '') return '0'
  const exp = d.pointPos - 1
  const mantissa = d.digits.length > 1 ? `${d.digits[0]}.${d.digits.slice(1)}` : d.digits
  const absExp = String(Math.abs(exp)).padStart(2, '0')
  return `${mantissa}E${exp < 0 ? '-' : '+'}${absExp}`
}

/** Renders with exactly `places` decimals; the integer part may be grouped with commas. */
export function renderFixed(d: Digits, places: number, group: boolean): string {
  const { digits, pointPos } = d
  let intPart = ''
  for (let i = 0; i < pointPos; i++) intPart += i < digits.length ? digits[i] : '0'
  if (intPart === '') intPart = '0'
  if (group) intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  let frac = ''
  for (let i = 0; i < places; i++) {
    const idx = pointPos + i
    frac += idx >= 0 && idx < digits.length ? digits[idx] : '0'
  }
  return places > 0 ? `${intPart}.${frac}` : intPart
}

/** Converts a Digits value back to a double (exact decimal parse). */
export function digitsToNumber(d: Digits): number {
  if (d.digits === '') return 0
  return Number(`${d.digits}e${d.pointPos - d.digits.length}`)
}

/**
 * Excel-style number -> text conversion (used by &, text functions and formula printing):
 * up to 15 significant digits, trailing zeros removed, scientific outside 1e-9 <= |x| < 1e15.
 */
export function numberToText(x: number): string {
  if (x === 0 || !Number.isFinite(x)) return x === 0 ? '0' : String(x)
  const d = decompose(x, 15)
  const exp = d.pointPos - 1
  const body = exp >= 15 || exp < -9 ? renderScientific(d) : renderPlain(d)
  return x < 0 ? `-${body}` : body
}

/** True when two numbers are equal at 15 significant digits (Excel comparison semantics). */
export function equalAt15Digits(a: number, b: number): boolean {
  if (a === b) return true
  if ((a < 0) !== (b < 0)) return false
  const da = decompose(a, 15)
  const db = decompose(b, 15)
  return da.digits === db.digits && da.pointPos === db.pointPos
}
