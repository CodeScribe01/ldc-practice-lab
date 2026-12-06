/**
 * Small re-implementations of the .NET behaviour the C# evaluator relies on (invariant culture), so that the
 * TypeScript port produces byte-identical strings: double formatting ("R", "0.##"), double/int parsing,
 * char.IsWhiteSpace, Trim, ordinal ignore-case comparison, ToUpperInvariant, Math.Round (banker's rounding)
 * and JsonNode.ToJsonString() escaping. Verified against .NET by the "dotnet" section of efficiency-cases.json.
 */

// ------------------------------------------------------------------------------------------ whitespace

/** char.IsWhiteSpace for one UTF-16 code unit. */
export function isWhiteSpace(code: number): boolean {
  if (code <= 0x20) return code === 0x20 || (code >= 0x09 && code <= 0x0d)
  if (code < 0x85) return false
  return (
    code === 0x85 ||
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000
  )
}

/** string.Trim() (removes char.IsWhiteSpace code units at both ends). */
export function trim(s: string): string {
  let start = 0
  let end = s.length
  while (start < end && isWhiteSpace(s.charCodeAt(start))) start++
  while (end > start && isWhiteSpace(s.charCodeAt(end - 1))) end--
  return s.slice(start, end)
}

/** string.Join(' ', s.Split((char[])null, RemoveEmptyEntries)). */
export function normalizeSpaces(s: string): string {
  const parts: string[] = []
  let start = -1
  for (let i = 0; i < s.length; i++) {
    if (isWhiteSpace(s.charCodeAt(i))) {
      if (start >= 0) parts.push(s.slice(start, i))
      start = -1
    } else if (start < 0) {
      start = i
    }
  }
  if (start >= 0) parts.push(s.slice(start))
  return parts.join(' ')
}

// ------------------------------------------------------------------------------------------ casing

const upperCache = new Map<number, number>()
const lowerCache = new Map<number, number>()

// Where .NET 10 invariant casing differs from ECMAScript (Node 22 ICU): .NET keeps U+0131 "ı" as is, maps Greek
// letters with ypogegrammeni 1:1 to their title-case form, and does not know some Unicode 16 letters.
const UPPER_OVERRIDES = new Map<number, number>([
  [0x131, 0x131], [0x19b, 0x19b], [0x264, 0x264], [0x1c8a, 0x1c8a],
  ...[0x1f80, 0x1f90, 0x1fa0].flatMap((base) => Array.from({ length: 8 }, (_, k) => [base + k, base + k + 8] as [number, number])),
  [0x1fb3, 0x1fbc], [0x1fc3, 0x1fcc], [0x1ff3, 0x1ffc],
  [0xa7cd, 0xa7cd], [0xa7cf, 0xa7cf], [0xa7d3, 0xa7d3], [0xa7d5, 0xa7d5], [0xa7db, 0xa7db],
])
const LOWER_OVERRIDES = new Map<number, number>([0x1c89, 0xa7cb, 0xa7cc, 0xa7ce, 0xa7d2, 0xa7d4, 0xa7da, 0xa7dc].map((c) => [c, c]))

/** Simple (1:1) case mapping of one code point, as .NET's invariant casing does (no "ß" -> "SS"). */
function simpleMap(cp: number, upper: boolean): number {
  const cache = upper ? upperCache : lowerCache
  const hit = cache.get(cp)
  if (hit !== undefined) return hit
  let result = cp
  const override = (upper ? UPPER_OVERRIDES : LOWER_OVERRIDES).get(cp)
  if (override !== undefined) {
    result = override
  } else if (cp < 0xd800 || cp > 0xdfff) {
    const ch = String.fromCodePoint(cp)
    const mapped = upper ? ch.toUpperCase() : ch.toLowerCase()
    // Keep 1:1 mappings that stay within the same UTF-16 length (.NET maps code units/points 1:1).
    if (mapped !== ch && mapped.length === ch.length && mapped.codePointAt(0) !== undefined && [...mapped].length === 1) {
      result = mapped.codePointAt(0) ?? cp
    }
  }
  cache.set(cp, result)
  return result
}

function mapCase(s: string, upper: boolean): string {
  // Fast path: ASCII only.
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7f]*$/.test(s)) return upper ? s.toUpperCase() : s.toLowerCase()
  let out = ''
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0
    out += String.fromCodePoint(simpleMap(cp, upper))
  }
  return out
}

/** string.ToUpperInvariant(). */
export function toUpperInvariant(s: string): string {
  return mapCase(s, true)
}

/** string.ToLowerInvariant(). */
export function toLowerInvariant(s: string): string {
  return mapCase(s, false)
}

/** string.Equals(a, b, StringComparison.OrdinalIgnoreCase). */
export function equalsIgnoreCase(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return toUpperInvariant(a) === toUpperInvariant(b)
}

/** a.Contains(b, StringComparison.OrdinalIgnoreCase). */
export function containsIgnoreCase(a: string, b: string): boolean {
  return toUpperInvariant(a).includes(toUpperInvariant(b))
}

// ------------------------------------------------------------------------------------------ numbers: parsing

const FLOAT_RE = /^[\t\n\v\f\r ]*([+-]?)((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[\t\n\v\f\r ]*$/
const INT_RE = /^[\t\n\v\f\r ]*([+-]?\d+)[\t\n\v\f\r ]*$/

/** double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out d) — null when it fails. */
export function tryParseDouble(s: string): number | null {
  const m = FLOAT_RE.exec(s)
  if (m) {
    const v = Number(m[2])
    return m[1] === '-' ? -v : v
  }
  const t = trim(s)
  if (equalsIgnoreCase(t, 'Infinity')) return Infinity
  if (equalsIgnoreCase(t, '-Infinity')) return -Infinity
  if (equalsIgnoreCase(t, 'NaN')) return NaN
  if (t.startsWith('+')) {
    const rest = t.slice(1)
    if (equalsIgnoreCase(rest, 'Infinity')) return Infinity
    if (equalsIgnoreCase(rest, 'NaN')) return NaN
    return null
  }
  if (t.startsWith('-') && equalsIgnoreCase(t.slice(1), 'NaN')) return NaN
  return null
}

/** int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out n) — null when it fails. */
export function tryParseInt(s: string | null | undefined): number | null {
  if (s === null || s === undefined) return null
  const m = INT_RE.exec(s)
  if (!m) return null
  const v = Number(m[1])
  return v >= -2147483648 && v <= 2147483647 ? (v === 0 ? 0 : v) : null
}

/** int.Parse(s, CultureInfo.InvariantCulture) — throws when it fails. */
export function parseInt32(s: string): number {
  const v = tryParseInt(s)
  if (v === null) throw new Error(`The input string '${s}' was not in a correct format.`)
  return v
}

// ------------------------------------------------------------------------------------------ numbers: formatting

interface Decimal {
  /** Significant digits without leading/trailing zeros ("" = zero). */
  digits: string
  /** Value = 0.digits × 10^scale. */
  scale: number
}

const f64 = new Float64Array(1)
const u32 = new Uint32Array(f64.buffer)
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1

/** Exact decimal expansion of |x| (x finite). */
function exactDecimal(x: number): Decimal {
  f64[0] = Math.abs(x)
  const lo = u32[LITTLE_ENDIAN ? 0 : 1]
  const hi = u32[LITTLE_ENDIAN ? 1 : 0]
  const biased = (hi >>> 20) & 0x7ff
  let mantissa = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo)
  let exp: number
  if (biased === 0) {
    exp = -1074
  } else {
    mantissa |= 1n << 52n
    exp = biased - 1075
  }
  if (mantissa === 0n) return { digits: '', scale: 0 }
  let digits: string
  let scale: number
  if (exp >= 0) {
    digits = (mantissa << BigInt(exp)).toString()
    scale = digits.length
  } else {
    digits = (mantissa * 5n ** BigInt(-exp)).toString()
    scale = digits.length + exp
  }
  return stripZeros({ digits, scale })
}

function stripZeros(d: Decimal): Decimal {
  let end = d.digits.length
  while (end > 0 && d.digits.charCodeAt(end - 1) === 48) end--
  let start = 0
  while (start < end && d.digits.charCodeAt(start) === 48) start++
  if (start === end) return { digits: '', scale: 0 }
  return { digits: d.digits.slice(start, end), scale: d.scale - start }
}

/** Rounds the digit string to `keep` digits. `tiesToEven` = IEEE (Dragon4) rule, otherwise half up (RoundNumber). */
function roundDigits(d: Decimal, keep: number, tiesToEven: boolean): Decimal {
  if (d.digits.length <= keep) return d
  if (keep < 0) return { digits: '', scale: 0 }
  const next = d.digits.charCodeAt(keep) - 48
  let up: boolean
  if (tiesToEven) {
    const rest = d.digits.slice(keep + 1)
    const exactHalf = next === 5 && /^0*$/.test(rest)
    if (exactHalf) up = keep > 0 && (d.digits.charCodeAt(keep - 1) - 48) % 2 === 1
    else up = next >= 5
  } else {
    up = next >= 5
  }
  let digits = d.digits.slice(0, keep)
  let scale = d.scale
  if (up) {
    let i = digits.length - 1
    while (i >= 0 && digits[i] === '9') i--
    if (i < 0) {
      digits = '1'
      scale += 1
    } else {
      digits = digits.slice(0, i) + String.fromCharCode(digits.charCodeAt(i) + 1)
    }
  }
  return stripZeros({ digits, scale })
}

/** Shortest round-trip digits of |x| (x finite, non-zero), as .NET Core 3.0+ and ECMAScript both produce. */
function shortestDecimal(x: number): Decimal {
  const s = Math.abs(x).toExponential()
  const e = s.indexOf('e')
  const mantissa = s.slice(0, e).replace('.', '')
  const exp = Number(s.slice(e + 1))
  return stripZeros({ digits: mantissa, scale: exp + 1 })
}

function nonFinite(x: number): string | null {
  if (Number.isNaN(x)) return 'NaN'
  if (x === Infinity) return 'Infinity'
  if (x === -Infinity) return '-Infinity'
  return null
}

/** double.ToString("R" / default, CultureInfo.InvariantCulture) = Convert.ToString(double, InvariantCulture). */
export function formatRoundTrip(x: number): string {
  const nf = nonFinite(x)
  if (nf !== null) return nf
  const negative = x < 0 || Object.is(x, -0)
  if (x === 0) return negative ? '-0' : '0'
  const d = shortestDecimal(x)
  const sign = negative ? '-' : ''
  // .NET: scientific when the exponent exceeds max(digit count, 17 = double round-trip digits) or is below -4.
  const maxDigits = Math.max(d.digits.length, 17)
  if (d.scale > maxDigits || d.scale < -3) {
    const exp = d.scale - 1
    const mant = d.digits.length > 1 ? `${d.digits[0]}.${d.digits.slice(1)}` : d.digits
    const expText = String(Math.abs(exp)).padStart(2, '0')
    return `${sign}${mant}E${exp < 0 ? '-' : '+'}${expText}`
  }
  return sign + plain(d)
}

function plain(d: Decimal): string {
  if (d.scale <= 0) return `0.${'0'.repeat(-d.scale)}${d.digits}`
  if (d.scale >= d.digits.length) return d.digits + '0'.repeat(d.scale - d.digits.length)
  return `${d.digits.slice(0, d.scale)}.${d.digits.slice(d.scale)}`
}

/**
 * double.ToString("0.###…", CultureInfo.InvariantCulture) with `maxDecimals` '#' places: the value is first reduced
 * to 15 significant digits, then rounded half-up on that digit string (the .NET custom-format double rounding).
 */
export function formatFixedHashes(x: number, maxDecimals: number): string {
  const nf = nonFinite(x)
  if (nf !== null) return nf
  const negative = x < 0 || Object.is(x, -0)
  let d = x === 0 ? { digits: '', scale: 0 } : roundDigits(exactDecimal(x), 15, true)
  if (d.digits !== '') d = roundDigits(d, d.scale + maxDecimals, false)
  if (d.digits === '') return negative ? '-0' : '0'
  const intPart = d.scale > 0 ? (d.scale >= d.digits.length ? d.digits + '0'.repeat(d.scale - d.digits.length) : d.digits.slice(0, d.scale)) : '0'
  const frac = d.scale >= d.digits.length ? '' : d.scale >= 0 ? d.digits.slice(d.scale) : '0'.repeat(-d.scale) + d.digits
  return (negative ? '-' : '') + intPart + (frac === '' ? '' : '.' + frac)
}

/** ValueMatcher.DescribeActual's d.ToString("0.##"). */
export const format2 = (x: number): string => formatFixedHashes(x, 2)

// ------------------------------------------------------------------------------------------ rounding

/** Math.Round(double) — round half to even (keeps the sign of zero, like .NET). */
export function roundHalfEven(x: number): number {
  if (!Number.isFinite(x)) return x
  const t = Math.trunc(x)
  const frac = Math.abs(x - t) // exact: |t| <= |x| < 2|t| or t = 0
  const away = t + Math.sign(x)
  const r = frac < 0.5 ? t : frac > 0.5 ? away : t % 2 === 0 ? t : away
  if (r === 0) return x < 0 || Object.is(x, -0) ? -0 : 0
  return r
}

/** Math.Round(value, digits) with MidpointRounding.ToEven, exactly as .NET implements it (scale, round, unscale). */
export function mathRound(value: number, digits: number): number {
  if (Math.abs(value) < 1e16) {
    const power10 = 10 ** digits
    return roundHalfEven(value * power10) / power10
  }
  return value
}

// ------------------------------------------------------------------------------------------ JSON text

function escapeJsonString(s: string): string {
  let out = '"'
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0x20 && c <= 0x7e && c !== 0x22 && c !== 0x26 && c !== 0x27 && c !== 0x2b && c !== 0x3c && c !== 0x3e && c !== 0x5c && c !== 0x60) {
      out += s[i]
      continue
    }
    switch (c) {
      case 0x0a:
        out += '\\n'
        break
      case 0x0d:
        out += '\\r'
        break
      case 0x09:
        out += '\\t'
        break
      case 0x5c:
        out += '\\\\'
        break
      case 0x08:
        out += '\\b'
        break
      case 0x0c:
        out += '\\f'
        break
      default:
        out += '\\u' + c.toString(16).toUpperCase().padStart(4, '0')
    }
  }
  return out + '"'
}

/**
 * JsonNode.ToJsonString() with the default options (JavaScriptEncoder.Default: non-ASCII and HTML-sensitive
 * characters escaped as \uXXXX). Numbers are written as ECMAScript prints them, which equals the source JSON text
 * whenever that text is canonical (as in every paper and in the test vectors).
 */
export function toJsonString(v: unknown): string {
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'string') return escapeJsonString(v)
  if (typeof v === 'number') return Number.isFinite(v) ? JSON.stringify(v) : escapeJsonString(String(v))
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (Array.isArray(v)) return '[' + v.map((x) => toJsonString(x)).join(',') + ']'
  if (typeof v === 'object') {
    return '{' + Object.entries(v as Record<string, unknown>).map(([k, x]) => escapeJsonString(k) + ':' + toJsonString(x)).join(',') + '}'
  }
  return 'null'
}

function toIndentedJson(v: unknown, indent: string): string {
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]'
    const inner = indent + '  '
    return '[\n' + v.map((x) => inner + toIndentedJson(x, inner)).join(',\n') + '\n' + indent + ']'
  }
  if (v !== null && typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>)
    if (entries.length === 0) return '{}'
    const inner = indent + '  '
    return '{\n' + entries.map(([k, x]) => inner + escapeJsonString(k) + ': ' + toIndentedJson(x, inner)).join(',\n') + '\n' + indent + '}'
  }
  return toJsonString(v)
}

/** JsonNode.ToString(): strings unquoted, anything else as indented JSON; a null node interpolates as "". */
export function nodeToString(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') return v
  return toIndentedJson(v, '')
}

/** string.Trim('"'). */
export function trimQuotes(s: string): string {
  let start = 0
  let end = s.length
  while (start < end && s.charCodeAt(start) === 0x22) start++
  while (end > start && s.charCodeAt(end - 1) === 0x22) end--
  return s.slice(start, end)
}

// ------------------------------------------------------------------------------------------ JSON node access

export type JsonObject = Record<string, unknown>

/** `node as JsonObject` (null for arrays, values and null). */
export function asObject(v: unknown): JsonObject | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as JsonObject) : null
}

/** `node as JsonArray`. */
export function asArray(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null
}

/** JsonObject.TryGetPropertyValue (own properties only). */
export function prop(obj: JsonObject | null | undefined, key: string): unknown {
  return obj && Object.hasOwn(obj, key) ? obj[key] : undefined
}

export function hasProp(obj: JsonObject, key: string): boolean {
  return Object.hasOwn(obj, key)
}
