/**
 * Port of backend/src/LdcApp.Core/Efficiency/ValueMatcher.cs (ValueMatcher + ColorFamily).
 *
 * Rubric values are JSON (C# JsonNode): `null`/missing = JSON null, plain objects = JsonObject, arrays = JsonArray,
 * booleans / numbers / strings = JsonValue. Actual values are what the C# evaluator boxes into `object?`: null,
 * boolean, number (double) or string.
 */
import {
  asObject,
  containsIgnoreCase,
  equalsIgnoreCase,
  format2,
  formatRoundTrip,
  hasProp,
  nodeToString,
  normalizeSpaces,
  prop,
  toJsonString,
  toLowerInvariant,
  trimQuotes,
  tryParseDouble,
} from './dotnet.ts'

/** A value boxed as C# `object?` by the evaluators. */
export type Actual = string | number | boolean | null

/** JsonNode.GetValue&lt;string&gt;() — throws for anything but a JSON string. */
function getString(v: unknown): string {
  if (typeof v !== 'string') throw new Error('An element of type ' + jsonKind(v) + ' cannot be converted to System.String.')
  return v
}

/** JsonNode.GetValue&lt;double&gt;() — throws for anything but a JSON number. */
function getDouble(v: unknown): number {
  if (typeof v !== 'number') throw new Error('An element of type ' + jsonKind(v) + ' cannot be converted to System.Double.')
  return v
}

function jsonKind(v: unknown): string {
  if (v === null || v === undefined) return 'Null'
  if (Array.isArray(v)) return 'Array'
  if (typeof v === 'object') return 'Object'
  if (typeof v === 'boolean') return v ? 'True' : 'False'
  return typeof v === 'number' ? 'Number' : 'String'
}

/** Convert.ToString(actual, CultureInfo.InvariantCulture). */
export function convertToString(actual: Actual): string {
  if (actual === null) return ''
  if (typeof actual === 'boolean') return actual ? 'True' : 'False'
  if (typeof actual === 'number') return formatRoundTrip(actual)
  return actual
}

export function matches(expected: unknown, actual: Actual, tolerance: number | null = null): boolean {
  if (expected === null || expected === undefined) {
    return actual === null || (typeof actual === 'string' && (actual.length === 0 || actual === 'none')) || actual === false
  }

  if (Array.isArray(expected)) return false

  const obj = asObject(expected)
  if (obj) {
    const family = prop(obj, 'family')
    if (family !== undefined && family !== null) {
      return typeof actual === 'string' && colorFamilyIs(actual, getString(family))
    }
    const contains = prop(obj, 'contains')
    if (contains !== undefined && contains !== null) {
      return typeof actual === 'string' && containsIgnoreCase(normalizeSpaces(actual), normalizeSpaces(getString(contains)))
    }
    const min = prop(obj, 'min')
    if (min !== undefined && min !== null) {
      const a = toDouble(actual)
      const mx = prop(obj, 'max')
      const max = mx !== undefined && mx !== null ? getDouble(mx) : Number.MAX_VALUE
      return a !== null && a >= getDouble(min) - 1e-9 && a <= max + 1e-9
    }
    const anyOf = prop(obj, 'anyOf')
    if (Array.isArray(anyOf)) {
      return anyOf.some((option) => matches(option, actual, tolerance))
    }
    return false
  }

  if (typeof expected === 'boolean') {
    return typeof actual === 'boolean' ? actual === expected : !expected && actual === null
  }
  if (typeof expected === 'number') {
    const a = toDouble(actual)
    return a !== null && Math.abs(a - expected) <= (tolerance ?? 0.01) + 1e-9
  }
  if (typeof expected === 'string') {
    const s = expected
    if (actual === null) return s === 'none' || s === '' || s === 'auto'
    const a = convertToString(actual)
    if (s.startsWith('#') && a.startsWith('#')) return equalsIgnoreCase(s, a)
    return equalsIgnoreCase(normalizeSpaces(s), normalizeSpaces(a))
  }
  return false
}

export function describe(expected: unknown): string {
  if (expected === null || expected === undefined) return 'none'
  const o = asObject(expected)
  if (o && hasProp(o, 'family')) return `${nodeToString(o.family)} colour`
  if (o && hasProp(o, 'contains')) return `contains "${nodeToString(o.contains)}"`
  if (o && hasProp(o, 'anyOf')) {
    if (o.anyOf === null || o.anyOf === undefined) throw new Error('Object reference not set to an instance of an object.')
    return 'one of ' + toJsonString(o.anyOf)
  }
  return trimQuotes(toJsonString(expected))
}

export function describeActual(actual: Actual): string {
  if (actual === null) return 'none'
  if (typeof actual === 'boolean') return actual ? 'yes' : 'no'
  if (typeof actual === 'number') return format2(actual)
  return actual
}

export function toDouble(value: Actual): number | null {
  if (typeof value === 'number') return value
  if (typeof value === 'string') return tryParseDouble(value)
  return null
}

// ------------------------------------------------------------------------------------------ ColorFamily

/** Colour families so that "make the text red" accepts any of Office's reds (Red #FF0000, Dark Red #C00000, ...). */
export function colorFamilyIs(hex: string, family: string): boolean {
  const rgb = parseHex(hex)
  if (!rgb) return false
  const [r, g, b] = rgb
  const max = Math.max(r, Math.max(g, b))
  const min = Math.min(r, Math.min(g, b))
  const l = (max + min) / 2
  const delta = max - min
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1))
  let h = 0
  if (delta > 0) {
    if (max === r) h = 60 * (((g - b) / delta) % 6)
    else if (max === g) h = 60 * ((b - r) / delta + 2)
    else h = 60 * ((r - g) / delta + 4)
  }
  if (h < 0) h += 360

  const chromatic = s >= 0.35 && l >= 0.12 && l <= 0.9
  switch (toLowerInvariant(family)) {
    case 'black':
      return l < 0.15
    case 'white':
      return l > 0.95
    case 'grey':
    case 'gray':
      return s < 0.15 && l >= 0.15 && l <= 0.95
    case 'red':
      return chromatic && (h >= 340 || h < 12)
    // Office's standard "Orange" is #FFC000 (hue 45.2°), so orange runs to 50°.
    case 'orange':
      return chromatic && h >= 12 && h < 50
    case 'yellow':
      return chromatic && h >= 50 && h < 70
    case 'green':
      return chromatic && h >= 70 && h < 170
    case 'blue':
      return chromatic && h >= 170 && h < 260
    case 'purple':
      return chromatic && h >= 260 && h < 320
    case 'pink':
      return chromatic && h >= 320 && h < 340
    default:
      return false
  }
}

const HEX_RE = /^[\t\n\v\f\r ]*([0-9A-Fa-f]+)[\t\n\v\f\r ]*$/

function parseHex(hex: string): [number, number, number] | null {
  let i = 0
  while (i < hex.length && hex.charCodeAt(i) === 0x23) i++
  const h = hex.slice(i)
  if (h.length !== 6) return null
  const m = HEX_RE.exec(h)
  if (!m) return null
  const value = parseInt(m[1], 16)
  return [((value >> 16) & 0xff) / 255.0, ((value >> 8) & 0xff) / 255.0, (value & 0xff) / 255.0]
}
