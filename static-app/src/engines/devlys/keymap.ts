/**
 * DevLys 010 keyboard layout (Remington-style legacy font; same key layout as Kruti Dev 010).
 *
 * In a legacy font the computer stores the *ASCII key* that was pressed; the font draws a Devanagari glyph for it.
 * The RSSB 2026 typing test compares those raw keystrokes (official example: केवल = "dsoy").
 * Glyph identities below were verified by rendering every cmap entry of the font served by the RSSB mock portal.
 * Only keys reachable without Alt are listed: Alt/Ctrl are blocked in the examination.
 */
export interface KeyCap {
  /** Physical key (unshifted character on a US keyboard). */
  key: string
  shiftKey: string
  /** Glyph drawn for the unshifted key. */
  glyph: string
  shiftGlyph: string
  /** Row index 0..3 (number row .. bottom row). */
  row: number
}

const rows: Array<Array<[string, string, string, string]>> = [
  [
    ['`', 'ृ', '~', '्'], ['1', '1', '!', '!'], ['2', '2', '@', '/'], ['3', '3', '#', 'रु'], ['4', '4', '$', '+'],
    ['5', '5', '%', 'ः'], ['6', '6', '^', '‘'], ['7', '7', '&', '-'], ['8', '8', '*', '’'], ['9', '9', '(', ';'],
    ['0', '0', ')', 'द्ध'], ['-', '.', '_', 'ऋ'], ['=', 'त्र', '+', '़'],
  ],
  [
    ['q', 'ु', 'Q', 'फ'], ['w', 'ू', 'W', 'ॅ'], ['e', 'म', 'E', 'म्'], ['r', 'त', 'R', 'त्'], ['t', 'ज', 'T', 'ज्'],
    ['y', 'ल', 'Y', 'ल्'], ['u', 'न', 'U', 'न्'], ['i', 'प', 'I', 'प्'], ['o', 'व', 'O', 'व्'], ['p', 'च', 'P', 'च्'],
    ['[', 'ख्', '{', 'क्ष्'], [']', ',', '}', 'द्व'], ['\\', '?', '|', 'द्य'],
  ],
  [
    ['a', 'ं', 'A', '।'], ['s', 'े', 'S', 'ै'], ['d', 'क', 'D', 'क्'], ['f', 'ि', 'F', 'थ्'], ['g', 'ह', 'G', 'ळ'],
    ['h', 'ी', 'H', 'भ्'], ['j', 'र', 'J', 'श्र'], ['k', 'ा', 'K', 'ज्ञ'], ['l', 'स', 'L', 'स्'], [';', 'य', ':', 'रू'],
    ["'", 'श्', '"', 'ष्'],
  ],
  [
    ['z', '्र', 'Z', 'र्'], ['x', 'ग', 'X', 'ग्'], ['c', 'ब', 'C', 'ब्'], ['v', 'अ', 'V', 'ट'], ['b', 'इ', 'B', 'ठ'],
    ['n', 'द', 'N', 'छ'], ['m', 'उ', 'M', 'ड'], [',', 'ए', '<', 'ढ'], ['.', 'ण्', '>', 'झ'], ['/', 'ध्', '?', 'घ्'],
  ],
]

export const KEYBOARD: KeyCap[][] = rows.map((r, row) =>
  r.map(([key, glyph, shiftKey, shiftGlyph]) => ({ key, glyph, shiftKey, shiftGlyph, row })),
)

/** Glyph drawn for each typeable ASCII character (space and newline excluded). */
export const GLYPH: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(KEYBOARD.flat().flatMap((k) => [[k.key, k.glyph], [k.shiftKey, k.shiftGlyph]])),
)

/** Finds the key cap (and whether Shift is needed) for an ASCII character. */
export function keyFor(ch: string): { cap: KeyCap; shift: boolean } | null {
  for (const cap of KEYBOARD.flat()) {
    if (cap.key === ch) return { cap, shift: false }
    if (cap.shiftKey === ch) return { cap, shift: true }
  }
  return null
}

/** Home-row finger assignment for the visual keyboard (touch typing). */
export const FINGER: Readonly<Record<string, string>> = Object.freeze({
  '`': 'L5', '1': 'L5', q: 'L5', a: 'L5', z: 'L5',
  '2': 'L4', w: 'L4', s: 'L4', x: 'L4',
  '3': 'L3', e: 'L3', d: 'L3', c: 'L3',
  '4': 'L2', r: 'L2', f: 'L2', v: 'L2', '5': 'L2', t: 'L2', g: 'L2', b: 'L2',
  '6': 'R2', y: 'R2', h: 'R2', n: 'R2', '7': 'R2', u: 'R2', j: 'R2', m: 'R2',
  '8': 'R3', i: 'R3', k: 'R3', ',': 'R3',
  '9': 'R4', o: 'R4', l: 'R4', '.': 'R4',
  '0': 'R5', p: 'R5', ';': 'R5', '/': 'R5', '-': 'R5', '[': 'R5', "'": 'R5', '=': 'R5', ']': 'R5', '\\': 'R5',
})

/** True when every character can be typed on the DevLys layout without Alt (space/newline allowed). */
export function isTypeable(devlys: string): boolean {
  for (const ch of devlys) {
    if (ch === ' ' || ch === '\n') continue
    if (!(ch in GLYPH)) return false
  }
  return true
}
