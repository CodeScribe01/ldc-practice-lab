import { GLYPH } from './keymap.ts'

/**
 * DevLys 010 keystrokes -> Unicode Devanagari, for previews when the DevLys font is not available and for
 * showing mistakes in readable form. Handles everything typeable without Alt (see keymap.ts).
 * Output is in NFD (nukta letters decomposed), matching unicodeToDevlys' input normalisation.
 */
const REPH = ''
const CONS = '[क-हळ]'
const MATRAS_AND_SIGNS = new Set(['ा', 'ि', 'ी', 'ु', 'ू', 'ृ', 'े', 'ै', 'ो', 'ौ', 'ं', 'ः', 'ॅ', 'ॉ', '़'])

const SHORT_I = new RegExp(`ि((?:${CONS}़?्)*${CONS}़?(?:्र)?)`, 'gu')

export function devlysToUnicode(devlys: string): string {
  let u = ''
  const chars = Array.from(devlys)
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]
    if (c === 'b' && chars[i + 1] === 'Z') {
      u += 'ई'
      i++
      continue
    }
    if (c === 'Z') {
      u += REPH
      continue
    }
    if (c === ' ' || c === '\n') {
      u += c
      continue
    }
    u += GLYPH[c] ?? c
  }

  // Half letter + aa-stroke = full letter (ख = [k, क्ष = {k, त = Rk)
  u = u.replace(/़्ा/g, '़').replace(/्ा/g, '').replace(/़्/g, '़्')
  // Two-part vowel signs and independent vowels
  u = u.replace(/ाे/g, 'ो').replace(/ाै/g, 'ौ').replace(/ाॅ/g, 'ॉ')
  u = u.replace(/अा/g, 'आ').replace(/अो/g, 'ओ').replace(/अौ/g, 'औ').replace(/अॉ/g, 'ऑ').replace(/एे/g, 'ऐ')
  // Short i is typed before its cluster
  u = u.replace(SHORT_I, '$1ि')

  // Reph is typed after its cluster and vowel sign
  let idx: number
  while ((idx = u.indexOf(REPH)) >= 0) {
    let p = idx
    while (p > 0 && MATRAS_AND_SIGNS.has(u[p - 1])) p--
    // rakar on the cluster (्र)
    if (p >= 2 && u[p - 1] === 'र' && u[p - 2] === '्') p -= 2
    if (p > 0 && /[क-ह]/u.test(u[p - 1])) p--
    // u[p - 2] is a consonant (U+0915–U+0939) or a nukta (U+093C, as in क़्); the nukta is wanted here.
    // oxlint-disable-next-line no-misleading-character-class
    while (p >= 2 && u[p - 1] === '्' && /[क-ह़]/u.test(u[p - 2])) {
      p -= 2
      if (u[p] === '़' && p > 0) p--
    }
    u = u.slice(0, p) + 'र्' + u.slice(p, idx) + u.slice(idx + 1)
  }
  return u
}
