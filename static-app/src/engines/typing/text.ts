import { normalizeDevlysWord } from '../devlys/index.ts'

/**
 * Text primitives with .NET semantics (TypingEvaluator.Tokenize / CountExtraSpaces / NormalizeDevlys and
 * StringComparison.OrdinalIgnoreCase). Strings are handled as UTF-16 code units, like C# chars.
 */

/**
 * .NET char.IsWhiteSpace for one UTF-16 code unit: U+0009-U+000D, U+0020, U+0085, U+00A0, U+1680, U+2000-U+200A,
 * U+2028, U+2029, U+202F, U+205F, U+3000. Differs from JS \s, which lacks U+0085 and includes U+FEFF.
 */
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

/** text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries): words separated by any .NET whitespace. */
export function tokenize(text: string): string[] {
  const words: string[] = []
  let start = -1
  for (let i = 0; i < text.length; i++) {
    if (isWhiteSpace(text.charCodeAt(i))) {
      if (start >= 0) words.push(text.slice(start, i))
      start = -1
    } else if (start < 0) {
      start = i
    }
  }
  if (start >= 0) words.push(text.slice(start))
  return words
}

/**
 * DevLys 010: the reph key (Z) and the anusvara key (a) draw the same glyphs in either order, so "aZ" is compared
 * as "Za" (single left-to-right pass, like C# string.Replace).
 */
export function normalizeDevlys(text: string): string {
  return normalizeDevlysWord(text)
}

/** Whitespace beyond a single separator between words (informational only, never affects marks). */
export function countExtraSpaces(typed: string): number {
  let extra = 0
  let run = 0
  let seenWord = false
  for (let i = 0; i < typed.length; i++) {
    if (isWhiteSpace(typed.charCodeAt(i))) {
      run++
    } else {
      if (run > 0) extra += seenWord ? run - 1 : run
      run = 0
      seenWord = true
    }
  }
  return extra
}

/**
 * Simple (1:1) uppercase mapping as used by .NET ordinal-ignore-case comparison. JS toUpperCase applies full
 * case mapping (ß -> SS, ᾳ -> ΑΙ), so multi-character results fall back to the character itself, with the
 * simple mappings of the Greek iota-subscript letters restored. .NET's ordinal casing also leaves ı (U+0131)
 * and ſ (U+017F) alone. Letters added in recent Unicode versions may still differ between runtimes.
 */
function simpleUpper(cp: number): number {
  if (cp < 0x80) return cp >= 0x61 && cp <= 0x7a ? cp - 0x20 : cp
  if (cp === 0x131 || cp === 0x17f) return cp
  if (cp >= 0x1f80 && cp <= 0x1faf) return (cp & 0xf) < 8 ? cp + 8 : cp
  if (cp === 0x1fb3 || cp === 0x1fc3 || cp === 0x1ff3) return cp + 9
  const upper = String.fromCodePoint(cp).toUpperCase()
  const ucp = upper.codePointAt(0) ?? cp
  return upper.length === (ucp > 0xffff ? 2 : 1) ? ucp : cp
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff

/** string.Equals(a, b, StringComparison.OrdinalIgnoreCase). */
export function ordinalEqualsIgnoreCase(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const ca = a.charCodeAt(i)
    const cb = b.charCodeAt(i)
    if (ca < 0x80 && cb < 0x80) {
      if (ca !== cb && simpleUpper(ca) !== simpleUpper(cb)) return false
      continue
    }
    if (isHigh(ca) && isHigh(cb) && i + 1 < a.length && isLow(a.charCodeAt(i + 1)) && isLow(b.charCodeAt(i + 1))) {
      const pa = a.codePointAt(i) ?? ca
      const pb = b.codePointAt(i) ?? cb
      if (pa !== pb && simpleUpper(pa) !== simpleUpper(pb)) return false
      i++
      continue
    }
    if (ca !== cb && (isHigh(ca) || isLow(ca) || isHigh(cb) || isLow(cb) || simpleUpper(ca) !== simpleUpper(cb))) return false
  }
  return true
}
