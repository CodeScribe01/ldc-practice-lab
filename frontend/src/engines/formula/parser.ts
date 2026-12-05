import { normalizeRange } from './address.ts'
import type { BinaryOp, Expr } from './ast.ts'
import { FormulaParseError } from './errors.ts'
import { functionArity } from './functions.ts'
import { tokenize, type Token } from './lexer.ts'

/**
 * Binary operator precedence (higher binds tighter). Unary +/-, postfix % and the range
 * operator ":" bind tighter than all of these, in that order (Excel semantics: =-2^2 is 4).
 * All binary operators are left-associative, including ^ (=2^3^2 is 64).
 */
const BINARY_PRECEDENCE: Readonly<Record<BinaryOp, number>> = {
  '=': 1,
  '<>': 1,
  '<': 1,
  '>': 1,
  '<=': 1,
  '>=': 1,
  '&': 2,
  '+': 3,
  '-': 3,
  '*': 4,
  '/': 4,
  '^': 5,
}

function isBinaryOp(op: string): op is BinaryOp {
  return Object.hasOwn(BINARY_PRECEDENCE, op)
}

export type ParseResult =
  | { readonly ok: true; readonly ast: Expr }
  | { readonly ok: false; readonly error: { readonly message: string; readonly position: number } }

/** Parses a formula (with or without the leading "="). Throws FormulaParseError on invalid input. */
export function parseFormula(src: string): Expr {
  const start = src.startsWith('=') ? 1 : 0
  return new Parser(tokenize(src, start)).parseFormula()
}

/** Non-throwing variant of parseFormula. */
export function tryParseFormula(src: string): ParseResult {
  try {
    return { ok: true, ast: parseFormula(src) }
  } catch (e) {
    if (e instanceof FormulaParseError) return { ok: false, error: { message: e.message, position: e.position } }
    throw e
  }
}

class Parser {
  private readonly tokens: Token[]
  private index = 0

  constructor(tokens: Token[]) {
    this.tokens = tokens
  }

  parseFormula(): Expr {
    if (this.peek().type === 'eof') throw new FormulaParseError('Empty formula', this.peek().pos)
    const e = this.parseBinary(1)
    const t = this.peek()
    if (t.type !== 'eof') throw this.unexpected(t)
    return e
  }

  private peek(): Token {
    return this.tokens[this.index]
  }

  private next(): Token {
    return this.tokens[this.index++]
  }

  private unexpected(t: Token): FormulaParseError {
    return t.type === 'eof'
      ? new FormulaParseError('Unexpected end of formula', t.pos)
      : new FormulaParseError(`Unexpected token '${describe(t)}'`, t.pos)
  }

  /** Precedence climbing over the binary operators. */
  private parseBinary(minPrec: number): Expr {
    let left = this.parsePostfix()
    for (;;) {
      const t = this.peek()
      if (t.type !== 'op' || !isBinaryOp(t.op)) return left
      const prec = BINARY_PRECEDENCE[t.op]
      if (prec < minPrec) return left
      this.next()
      const right = this.parseBinary(prec + 1)
      left = { kind: 'binary', op: t.op, left, right }
    }
  }

  /** unary ('%')* */
  private parsePostfix(): Expr {
    let e = this.parseUnary()
    for (let t = this.peek(); t.type === 'op' && t.op === '%'; t = this.peek()) {
      this.next()
      e = { kind: 'percent', operand: e }
    }
    return e
  }

  /** ('+' | '-')* range */
  private parseUnary(): Expr {
    const t = this.peek()
    if (t.type === 'op' && (t.op === '-' || t.op === '+')) {
      this.next()
      return { kind: 'unary', op: t.op, operand: this.parseUnary() }
    }
    return this.parseRange()
  }

  /** primary (':' ref)? — the range operator only joins two cell references. */
  private parseRange(): Expr {
    const first = this.parsePrimary()
    if (this.peek().type !== 'colon') return first
    const colon = this.next()
    if (first.kind !== 'ref') throw new FormulaParseError("Range operator ':' requires cell references", colon.pos)
    const t = this.next()
    if (t.type !== 'ref') throw this.unexpected(t)
    const { start, end } = normalizeRange(first.address, t.address)
    return { kind: 'range', start, end }
  }

  private parsePrimary(): Expr {
    const t = this.next()
    switch (t.type) {
      case 'number':
        return { kind: 'number', value: t.value }
      case 'string':
        return { kind: 'string', value: t.value }
      case 'bool':
        return { kind: 'bool', value: t.value }
      case 'error':
        return { kind: 'error', code: t.code }
      case 'ref':
        return { kind: 'ref', address: t.address }
      case 'name':
        return { kind: 'name', name: t.name }
      case 'func':
        return this.parseCall(t.name, t.pos)
      case 'lparen': {
        const inner = this.parseBinary(1)
        const close = this.next()
        if (close.type !== 'rparen') throw close.type === 'eof' ? new FormulaParseError("Missing ')'", close.pos) : this.unexpected(close)
        return { kind: 'paren', inner }
      }
      default:
        throw this.unexpected(t)
    }
  }

  private parseCall(name: string, pos: number): Expr {
    this.next() // "(" — guaranteed by the lexer for 'func' tokens
    const args: Expr[] = []
    if (this.peek().type === 'rparen') {
      this.next()
    } else {
      for (;;) {
        args.push(this.parseBinary(1))
        const t = this.next()
        if (t.type === 'rparen') break
        if (t.type !== 'comma') throw t.type === 'eof' ? new FormulaParseError("Missing ')'", t.pos) : this.unexpected(t)
      }
    }
    const arity = functionArity(name)
    if (arity && (args.length < arity.min || args.length > arity.max)) {
      throw new FormulaParseError(`Wrong number of arguments for ${name}`, pos)
    }
    return { kind: 'func', name, args }
  }
}

function describe(t: Token): string {
  switch (t.type) {
    case 'number':
      return String(t.value)
    case 'string':
      return `"${t.value}"`
    case 'bool':
      return t.value ? 'TRUE' : 'FALSE'
    case 'error':
      return t.code
    case 'ref':
      return 'reference'
    case 'func':
    case 'name':
      return t.name
    case 'op':
      return t.op
    case 'lparen':
      return '('
    case 'rparen':
      return ')'
    case 'comma':
      return ','
    case 'colon':
      return ':'
    case 'eof':
      return 'end of formula'
  }
}
