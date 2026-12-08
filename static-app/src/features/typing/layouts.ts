/**
 * Hindi keyboard layouts for PRACTICE. The RSSB LDC typing test uses DevLys 010; the others are offered for candidates
 * who also prepare for tests typed in Kruti Dev 010 or in Unicode (Mangal) with Remington (GAIL) or InScript.
 *
 * Whatever the layout, the typed text is stored and marked as DevLys 010 keystrokes, so marks are always counted the
 * RSSB way by the same server-side evaluator:
 * - Kruti Dev 010 uses the same keys AND the same glyphs as DevLys 010 (all 94 printable keys rendered from both fonts
 *   are identical; the Kruti Dev font's metadata names DevLys 010; IIIT Hyderabad's kru2uni and m17n hi-remington give
 *   the same mapping). Only the font used to draw the text differs.
 * - Remington (GAIL) puts the same characters as DevLys 010 on every letter key and is typed in the same order (ि before
 *   the consonant, reph after it, as in Hindi Indic Input 3); 17 punctuation / number-row outputs differ. Each GAIL key
 *   is translated to the DevLys key that gives the same character. Sources: SIL Keyman remington_gail.kmn and the
 *   "Hindi Remington (GAIL)" keyboard of the Hindi Indic Input 3 guide (mpforest.gov.in), which agree on all 94 entries.
 * - InScript is typed in Unicode (logical) order; each word is converted to DevLys keystrokes for marking. Key map:
 *   Microsoft "Hindi Traditional" (learn.microsoft.com/globalization/keyboards/kbdinhin), which agrees with XKB in(deva)
 *   and m17n hi-inscript / hi-inscript2 on every letter and punctuation key.
 */
import { devlysToUnicode, unicodeToDevlys } from '../../engines/devlys/index.ts'

export type HindiLayout = 'devlys' | 'krutidev' | 'gail' | 'inscript'

export const hindiLayouts: { value: HindiLayout; label: string; hint: string }[] = [
  { value: 'devlys', label: 'DevLys 010', hint: 'used in the RSSB test: Remington keys, DevLys font' },
  { value: 'krutidev', label: 'Kruti Dev 010', hint: 'same keys and letters as DevLys 010, drawn in the Kruti Dev font' },
  { value: 'gail', label: 'Mangal · Remington (GAIL)', hint: 'Unicode text; letter keys as DevLys, some punctuation keys differ' },
  { value: 'inscript', label: 'Mangal · InScript', hint: 'Unicode text; the standard InScript (Hindi Traditional) keyboard' },
]

export const layoutLabel = (l: string | null | undefined) => hindiLayouts.find((x) => x.value === l)?.label ?? 'DevLys 010'
export const isHindiLayout = (v: unknown): v is HindiLayout => hindiLayouts.some((l) => l.value === v)
/** Layouts whose typing box shows Unicode text (the others show DevLys keystrokes in a legacy font). */
export const unicodeLayout = (l: HindiLayout) => l === 'gail' || l === 'inscript'

/** US keyboard: the character of each physical key, without and with Shift. */
const US: Record<string, [string, string]> = {
  Backquote: ['`', '~'], Digit1: ['1', '!'], Digit2: ['2', '@'], Digit3: ['3', '#'], Digit4: ['4', '$'], Digit5: ['5', '%'],
  Digit6: ['6', '^'], Digit7: ['7', '&'], Digit8: ['8', '*'], Digit9: ['9', '('], Digit0: ['0', ')'], Minus: ['-', '_'],
  Equal: ['=', '+'], BracketLeft: ['[', '{'], BracketRight: [']', '}'], Backslash: ['\\', '|'], Semicolon: [';', ':'],
  Quote: ["'", '"'], Comma: [',', '<'], Period: ['.', '>'], Slash: ['/', '?'],
}
for (const l of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') US['Key' + l] = [l.toLowerCase(), l]

/** Remington (GAIL): the character each key produces (normal, Shift). */
const GAIL: Record<string, [string, string]> = {
  Backquote: ['़', 'द्य'], Digit1: ['1', '।'], Digit2: ['2', '/'], Digit3: ['3', 'ः'], Digit4: ['4', '*'], Digit5: ['5', '-'],
  Digit6: ['6', '‘'], Digit7: ['7', '’'], Digit8: ['8', 'द्ध'], Digit9: ['9', 'त्र'], Digit0: ['0', 'ऋ'], Minus: [';', '.'],
  Equal: ['ृ', '्'], KeyQ: ['ु', 'फ'], KeyW: ['ू', 'ॅ'], KeyE: ['म', 'म्'], KeyR: ['त', 'त्'], KeyT: ['ज', 'ज्'],
  KeyY: ['ल', 'ल्'], KeyU: ['न', 'न्'], KeyI: ['प', 'प्'], KeyO: ['व', 'व्'], KeyP: ['च', 'च्'], BracketLeft: ['ख्', 'क्ष्'],
  BracketRight: [',', 'द्व'], Backslash: ['(', ')'], KeyA: ['ं', 'ा'], KeyS: ['े', 'ै'], KeyD: ['क', 'क्'], KeyF: ['ि', 'थ्'],
  KeyG: ['ह', 'ळ'], KeyH: ['ी', 'भ्'], KeyJ: ['र', 'श्र'], KeyK: ['ा', 'ज्ञ'], KeyL: ['स', 'स्'], Semicolon: ['य', 'रू'],
  Quote: ['श्', 'ष्'], KeyZ: ['्र', 'र्'], KeyX: ['ग', 'ग्'], KeyC: ['ब', 'ब्'], KeyV: ['अ', 'ट'], KeyB: ['इ', 'ठ'],
  KeyN: ['द', 'छ'], KeyM: ['उ', 'ड'], Comma: ['ए', 'ढ'], Period: ['ण्', 'झ'], Slash: ['ध्', 'घ्'],
}

/** InScript (Microsoft Hindi Traditional): the character each key produces (normal, Shift); '' = no character. */
const INSCRIPT: Record<string, [string, string]> = {
  Digit1: ['1', 'ऍ'], Digit2: ['2', 'ॅ'], Digit3: ['3', '्र'], Digit4: ['4', 'र्'], Digit5: ['5', 'ज्ञ'], Digit6: ['6', 'त्र'],
  Digit7: ['7', 'क्ष'], Digit8: ['8', 'श्र'], Digit9: ['9', '('], Digit0: ['0', ')'], Minus: ['-', 'ः'], Equal: ['ृ', 'ऋ'],
  KeyQ: ['ौ', 'औ'], KeyW: ['ै', 'ऐ'], KeyE: ['ा', 'आ'], KeyR: ['ी', 'ई'], KeyT: ['ू', 'ऊ'], KeyY: ['ब', 'भ'], KeyU: ['ह', 'ङ'],
  KeyI: ['ग', 'घ'], KeyO: ['द', 'ध'], KeyP: ['ज', 'झ'], BracketLeft: ['ड', 'ढ'], BracketRight: ['़', 'ञ'], Backslash: ['ॉ', 'ऑ'],
  KeyA: ['ो', 'ओ'], KeyS: ['े', 'ए'], KeyD: ['्', 'अ'], KeyF: ['ि', 'इ'], KeyG: ['ु', 'उ'], KeyH: ['प', 'फ'], KeyJ: ['र', 'ऱ'],
  KeyK: ['क', 'ख'], KeyL: ['त', 'थ'], Semicolon: ['च', 'छ'], Quote: ['ट', 'ठ'], KeyX: ['ं', 'ँ'], KeyC: ['म', 'ण'], KeyV: ['न', ''],
  KeyB: ['व', ''], KeyN: ['ल', 'ळ'], KeyM: ['स', 'श'], Comma: [',', 'ष'], Period: ['.', '।'], Slash: ['य', 'य़'],
  IntlBackslash: ['ॉ', 'ऑ'],
}

/**
 * For each GAIL key, the DevLys key that gives the same character (its own US key when the two layouts agree), or null
 * when DevLys 010 has no key for it without Alt. Derived from the DevLys engine, not written by hand.
 */
export const GAIL_TO_DEVLYS: Record<string, [string | null, string | null]> = (() => {
  const out = new Map<string, string>() // DevLys key → its character
  const byChar = new Map<string, string>()
  for (let c = 0x21; c <= 0x7e; c++) {
    const key = String.fromCharCode(c)
    const ch = devlysToUnicode(key).normalize('NFC')
    out.set(key, ch)
    if (!byChar.has(ch)) byChar.set(ch, key)
  }
  const pick = (own: string, want: string) => (out.get(own) === want.normalize('NFC') ? own : (byChar.get(want.normalize('NFC')) ?? null))
  return Object.fromEntries(Object.entries(GAIL).map(([code, [n, s]]) => [code, [pick(US[code][0], n), pick(US[code][1], s)]]))
})()

/** DevLys keystrokes for a GAIL key press (undefined: not a GAIL key; null: no DevLys equivalent). */
export function gailKey(code: string, shift: boolean): string | null | undefined {
  const m = GAIL_TO_DEVLYS[code]
  return m ? m[shift ? 1 : 0] : undefined
}

/** The Unicode character of an InScript key press (undefined: not an InScript key, or no character there). */
export function inscriptKey(code: string, shift: boolean): string | undefined {
  return INSCRIPT[code]?.[shift ? 1 : 0] || undefined
}

/** Marks a word that has no exact DevLys form (a stray vowel sign, ऊ…): it can then never count as correct. */
export const NO_DEVLYS = '¿'

/** DevLys keystrokes of one word typed in Unicode (InScript), for marking. */
export function encodeTypedWord(word: string): string {
  if (!word) return ''
  const r = unicodeToDevlys(word)
  return r.problems.length ? r.text + NO_DEVLYS : r.text
}

/** The Unicode reading of a DevLys word (to resume an InScript word after a reload). */
export function decodeTypedWord(devlys: string): string {
  return devlysToUnicode(devlys.split(NO_DEVLYS).join('')).normalize('NFC')
}
