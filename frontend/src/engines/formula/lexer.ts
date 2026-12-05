import { tryParseAddress, type CellAddress } from './address.ts'
import { FormulaParseError } from './errors.ts'
import { LITERAL_ERROR_CODES, type ErrorCode } from './types.ts'

export type TokenType =
  | 'number'
  | 'string'
  | 'bool'
  | 'error'
  | 'ref'
  | 'func' // identifier immediately followed by "("
  | 'name'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'colon'
  | 'eof'

interface TokenBase {
  readonly pos: number
}

export type Token =
  | (TokenBase & { readonly type: 'number'; readonly value: number })
  | (TokenBase & { readonly type: 'string'; readonly value: string })
  | (TokenBase & { readonly type: 'bool'; readonly value: boolean })
  | (TokenBase & { readonly type: 'error'; readonly code: ErrorCode })
  | (TokenBase & { readonly type: 'ref'; readonly address: CellAddress })
  | (TokenBase & { readonly type: 'func' | 'name'; readonly name: string })
  | (TokenBase & { readonly type: 'op'; readonly op: string })
  | (TokenBase & { readonly type: 'lparen' | 'rparen' | 'comma' | 'colon' | 'eof' })

const NUMBER_RE = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/
const WORD_RE = /^[A-Za-z_\\$][A-Za-z0-9_.$]*/
const NAME_RE = /^[A-Za-z_\\][A-Za-z0-9_.]*$/
const TWO_CHAR_OPS = ['<=', '>=', '<>']
const ONE_CHAR_OPS = '+-*/^&%=<>'

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n'
}

/** Splits formula text into tokens, starting at offset `start` (positions are offsets into `src`). Throws FormulaParseError. */
export function tokenize(src: string, start = 0): Token[] {
  const tokens: Token[] = []
  let i = start
  while (i < src.length) {
    const ch = src[i]
    if (isWhitespace(ch)) {
      i++
      continue
    }
    const pos = i
    const rest = src.slice(i)

    if (ch === '"') {
      let value = ''
      i++
      for (;;) {
        if (i >= src.length) throw new FormulaParseError('Unterminated string literal', pos)
        if (src[i] === '"') {
          if (src[i + 1] === '"') {
            value += '"'
            i += 2
            continue
          }
          i++
          break
        }
        value += src[i++]
      }
      tokens.push({ type: 'string', value, pos })
      continue
    }

    const num = NUMBER_RE.exec(rest)
    if (num) {
      const value = Number(num[0])
      if (!Number.isFinite(value)) throw new FormulaParseError('Number is too large', pos)
      tokens.push({ type: 'number', value, pos })
      i += num[0].length
      continue
    }

    if (ch === '#') {
      const upper = rest.toUpperCase()
      const code = LITERAL_ERROR_CODES.find((c) => upper.startsWith(c))
      if (!code) throw new FormulaParseError('Unknown error literal', pos)
      tokens.push({ type: 'error', code, pos })
      i += code.length
      continue
    }

    const word = WORD_RE.exec(rest)
    if (word) {
      const text = word[0]
      i += text.length
      tokens.push(classifyWord(text, src[i] === '(', pos))
      continue
    }

    const two = rest.slice(0, 2)
    if (TWO_CHAR_OPS.includes(two)) {
      tokens.push({ type: 'op', op: two, pos })
      i += 2
      continue
    }
    if (ONE_CHAR_OPS.includes(ch)) {
      tokens.push({ type: 'op', op: ch, pos })
      i++
      continue
    }
    if (ch === '(') tokens.push({ type: 'lparen', pos })
    else if (ch === ')') tokens.push({ type: 'rparen', pos })
    else if (ch === ',') tokens.push({ type: 'comma', pos })
    else if (ch === ':') tokens.push({ type: 'colon', pos })
    else throw new FormulaParseError(`Unexpected character '${ch}'`, pos)
    i++
  }
  tokens.push({ type: 'eof', pos: src.length })
  return tokens
}

function classifyWord(text: string, followedByParen: boolean, pos: number): Token {
  if (followedByParen) {
    if (!NAME_RE.test(text)) throw new FormulaParseError(`Invalid function name '${text}'`, pos)
    return { type: 'func', name: text.toUpperCase(), pos }
  }
  const address = tryParseAddress(text)
  if (address) return { type: 'ref', address, pos }
  const upper = text.toUpperCase()
  if (upper === 'TRUE' || upper === 'FALSE') return { type: 'bool', value: upper === 'TRUE', pos }
  if (!NAME_RE.test(text)) throw new FormulaParseError(`Invalid reference '${text}'`, pos)
  return { type: 'name', name: upper, pos }
}
