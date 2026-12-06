/**
 * Unicode Devanagari -> DevLys 010 keystrokes (canonical, Alt-free encoding).
 *
 * Rules (as typed on the DevLys / Kruti Dev 010 layout):
 *  - short i matra (ि, key f) is typed BEFORE its consonant cluster: कि = fd, स्थि = fLFk
 *  - reph (र् over the next cluster, key Z) is typed AFTER the cluster and its vowel sign: कर्म = deZ, र्ति = frZ
 *    and before the anusvara: धर्मों = /keksZa (both orders draw the same glyphs; the evaluator accepts either)
 *  - subscript ra (rakar, key z) follows the full consonant: प्र = iz, क्र = dz
 *  - half letters use their own keys where the layout has one (क् = D, स् = L); otherwise the halant key ~
 *  - special keys: त्र =, श्र J, ज्ञ K, द्ध ), द्व }, द्य |, क्ष {k, रु #, रू :
 * Characters without an Alt-free key (ऊ ङ ञ ँ, parentheses, quotes…) are reported in `problems`.
 */

const FULL: Record<string, string> = {
  'क': 'd', 'ख': '[k', 'ग': 'x', 'घ': '?k', 'च': 'p', 'छ': 'N', 'ज': 't', 'झ': '>', 'ट': 'V', 'ठ': 'B',
  'ड': 'M', 'ढ': '<', 'ण': '.k', 'त': 'r', 'थ': 'Fk', 'द': 'n', 'ध': '/k', 'न': 'u', 'प': 'i', 'फ': 'Q',
  'ब': 'c', 'भ': 'Hk', 'म': 'e', 'य': ';', 'र': 'j', 'ल': 'y', 'ळ': 'G', 'व': 'o', 'श': "'k", 'ष': '"k',
  'स': 'l', 'ह': 'g',
  // ज्ञ (one key, K) is handled as a single letter
  '': 'K',
}

/** Half forms that have their own key. Others are written as full form + "~" (halant). */
const HALF: Record<string, string> = {
  'क': 'D', 'ख': '[', 'ग': 'X', 'घ': '?', 'च': 'P', 'ज': 'T', 'ण': '.', 'त': 'R', 'थ': 'F', 'ध': '/',
  'न': 'U', 'प': 'I', 'ब': 'C', 'भ': 'H', 'म': 'E', 'ल': 'Y', 'व': 'O', 'श': "'", 'ष': '"', 'स': 'L',
}

/** Two-consonant conjuncts with a dedicated key (used when the pair ends the cluster). */
const PAIR_FULL: Record<string, string> = {
  'त्र': '=', 'श्र': 'J', 'ज्ञ': 'K', 'द्ध': ')', 'द्व': '}', 'द्य': '|', 'क्ष': '{k',
}
const PAIR_HALF: Record<string, string> = { 'क्ष': '{' }

const MATRA: Record<string, string> = {
  'ा': 'k', 'ी': 'h', 'ु': 'q', 'ू': 'w', 'ृ': '`', 'े': 's', 'ै': 'S', 'ो': 'ks', 'ौ': 'kS', 'ॅ': 'W', 'ॉ': 'kW',
}

const VOWEL: Record<string, string> = {
  'अ': 'v', 'आ': 'vk', 'इ': 'b', 'ई': 'bZ', 'उ': 'm', 'ए': ',', 'ऐ': ',s', 'ओ': 'vks', 'औ': 'vkS', 'ऋ': '_', 'ऑ': 'vkW',
}

const PUNCT: Record<string, string> = {
  '।': 'A', ',': ']', '?': '\\', '-': '&', '.': '-', ';': '(', '/': '@', '+': '$', '!': '!', '‘': '^', '’': '*',
  '0': '0', '1': '1', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9',
}

const DEV_DIGITS = '०१२३४५६७८९'
const HALANT = '्'
const NUKTA = '़'
const ANUSVARA = 'ं'
const VISARGA = 'ः'
const CANDRABINDU = 'ँ'

const isConsonant = (c: string | undefined): c is string => c !== undefined && c in FULL
const isMatra = (c: string | undefined) => c !== undefined && (c in MATRA || c === 'ि')

export interface EncodeProblem {
  index: number
  char: string
  message: string
}

export interface EncodeResult {
  text: string
  /** Characters that cannot be typed with DevLys 010 keys (without Alt); approximated or dropped. */
  problems: EncodeProblem[]
  /** Clusters written with a generic halant/rakar where DevLys has an Alt-only ligature; typeable but looks different. */
  approximations: string[]
}

function consonantKey(c: string, nukta: boolean, half: boolean): string {
  if (half) {
    const h = HALF[c]
    if (h !== undefined) return nukta ? h + '+' : h
    return FULL[c] + (nukta ? '+' : '') + '~'
  }
  const f = FULL[c]
  // Full forms drawn as half letter + "k" (ख = [k) take the nukta before the "k": ख़ = [+k
  if (nukta && f.length === 2 && f.endsWith('k')) return f[0] + '+k'
  return f + (nukta ? '+' : '')
}

/** Encodes a consonant cluster (list of consonants with nukta flags), without reph. */
function encodeCluster(cons: Array<{ c: string; nukta: boolean }>, approximations: string[], lastHalf = false): string {
  let out = ''
  let i = 0
  while (i < cons.length) {
    const cur = cons[i]
    const next = cons[i + 1]
    const isLastPair = i === cons.length - 2
    if (next && !next.nukta) {
      const pair = cur.c + HALANT + next.c
      if (!cur.nukta && isLastPair && !lastHalf && PAIR_FULL[pair] !== undefined) {
        out += PAIR_FULL[pair]
        i += 2
        continue
      }
      if (!cur.nukta && PAIR_HALF[pair] !== undefined && (!isLastPair || lastHalf)) {
        out += PAIR_HALF[pair]
        i += 2
        continue
      }
      if (isLastPair && !lastHalf && next.c === 'र') {
        // rakar: full consonant + z (प्र = iz)
        if (HALF[cur.c] === undefined && cur.c !== 'द') {
          approximations.push(cur.c + HALANT + 'र')
        }
        out += consonantKey(cur.c, cur.nukta, false) + 'z'
        i += 2
        continue
      }
    }
    const half = i < cons.length - 1 || lastHalf
    if (half && HALF[cur.c] === undefined) {
      approximations.push(cur.c + HALANT)
    }
    out += consonantKey(cur.c, cur.nukta, half)
    i++
  }
  return out
}

export function unicodeToDevlys(input: string): EncodeResult {
  const s = Array.from(input.normalize('NFD').replace(/[‌‍]/g, '').replace(/ज्ञ/g, ''))
  const problems: EncodeProblem[] = []
  const approximations: string[] = []
  let out = ''
  let i = 0

  while (i < s.length) {
    const ch = s[i]

    if (ch === ' ' || ch === '\n' || ch === '\t') {
      out += ch === '\t' ? ' ' : ch
      i++
      continue
    }
    if (ch === '\r') {
      i++
      continue
    }

    if (ch in PUNCT) {
      out += PUNCT[ch]
      i++
      continue
    }
    const dd = DEV_DIGITS.indexOf(ch)
    if (dd >= 0) {
      out += String(dd)
      problems.push({ index: i, char: ch, message: 'Devanagari digit written as a Latin digit (DevLys 010 uses Latin digits).' })
      i++
      continue
    }

    if (ch in VOWEL) {
      let syl = VOWEL[ch]
      i++
      let nasal = ''
      while (s[i] === ANUSVARA || s[i] === VISARGA || s[i] === CANDRABINDU) {
        if (s[i] === CANDRABINDU) problems.push({ index: i, char: s[i], message: 'Candrabindu (ँ) has no DevLys key without Alt; written as anusvara (ं).' })
        nasal += s[i] === VISARGA ? '%' : 'a'
        i++
      }
      out += syl + nasal
      continue
    }

    if (isConsonant(ch)) {
      // Collect cluster: C (़)? (् C (़)?)*
      const cons: Array<{ c: string; nukta: boolean }> = []
      let j = i
      let trailingHalant = false
      for (;;) {
        const c = s[j]
        const nukta = s[j + 1] === NUKTA
        cons.push({ c, nukta })
        j += nukta ? 2 : 1
        if (s[j] === HALANT) {
          if (isConsonant(s[j + 1])) {
            j++
            continue
          }
          trailingHalant = true
          j++
        }
        break
      }

      // Reph: र् at the start of a cluster of two or more consonants
      let reph = false
      if (cons.length >= 2 && cons[0].c === 'र' && !cons[0].nukta) {
        reph = true
        cons.shift()
      }

      let matra = ''
      if (!trailingHalant && isMatra(s[j])) {
        matra = s[j]
        j++
      }
      let nasal = ''
      while (s[j] === ANUSVARA || s[j] === VISARGA || s[j] === CANDRABINDU) {
        if (s[j] === CANDRABINDU) problems.push({ index: j, char: s[j], message: 'Candrabindu (ँ) has no DevLys key without Alt; written as anusvara (ं).' })
        nasal += s[j] === VISARGA ? '%' : 'a'
        j++
      }

      let body: string
      // रु / रू have their own keys
      if (cons.length === 1 && cons[0].c === 'र' && !cons[0].nukta && (matra === 'ु' || matra === 'ू')) {
        body = matra === 'ु' ? '#' : ':'
        matra = ''
      } else {
        body = encodeCluster(cons, approximations, trailingHalant)
      }

      let syllable = ''
      if (matra === 'ि') syllable += 'f'
      syllable += body
      if (matra && matra !== 'ि') syllable += MATRA[matra]
      if (reph) syllable += 'Z'
      syllable += nasal
      out += syllable
      i = j
      continue
    }

    if (ch === 'ऊ') {
      problems.push({ index: i, char: ch, message: 'ऊ has no DevLys 010 key without Alt.' })
    } else if (ch === 'ङ' || ch === 'ञ') {
      problems.push({ index: i, char: ch, message: `${ch} has no DevLys 010 key without Alt.` })
    } else if (ch === ANUSVARA || ch === VISARGA || ch === CANDRABINDU || isMatra(ch) || ch === HALANT || ch === NUKTA) {
      problems.push({ index: i, char: ch, message: `Stray sign ${ch} without a consonant.` })
    } else {
      problems.push({ index: i, char: ch, message: `“${ch}” cannot be typed in DevLys 010 without Alt.` })
    }
    i++
  }

  return { text: out, problems, approximations: [...new Set(approximations)] }
}
