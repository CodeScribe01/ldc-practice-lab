import type { CellAddress } from './address.ts'
import type { ErrorCode } from './types.ts'

export type BinaryOp = '+' | '-' | '*' | '/' | '^' | '&' | '=' | '<>' | '<' | '>' | '<=' | '>='
export type UnaryOp = '+' | '-'

export interface NumberNode {
  readonly kind: 'number'
  readonly value: number
}
export interface StringNode {
  readonly kind: 'string'
  readonly value: string
}
export interface BoolNode {
  readonly kind: 'bool'
  readonly value: boolean
}
/** Error literal such as #REF! (also produced when a shifted reference goes out of bounds). */
export interface ErrorNode {
  readonly kind: 'error'
  readonly code: ErrorCode
}
export interface RefNode {
  readonly kind: 'ref'
  readonly address: CellAddress
}
/** A rectangular range; corners are normalised to top-left / bottom-right. */
export interface RangeNode {
  readonly kind: 'range'
  readonly start: CellAddress
  readonly end: CellAddress
}
export interface UnaryNode {
  readonly kind: 'unary'
  readonly op: UnaryOp
  readonly operand: Expr
}
export interface PercentNode {
  readonly kind: 'percent'
  readonly operand: Expr
}
export interface BinaryNode {
  readonly kind: 'binary'
  readonly op: BinaryOp
  readonly left: Expr
  readonly right: Expr
}
/** Explicit parentheses (kept so formulas print back faithfully). */
export interface ParenNode {
  readonly kind: 'paren'
  readonly inner: Expr
}
export interface FuncNode {
  readonly kind: 'func'
  /** Uppercase function name. */
  readonly name: string
  readonly args: readonly Expr[]
}
/** A bare identifier (defined names are not supported, so it evaluates to #NAME?). */
export interface NameNode {
  readonly kind: 'name'
  readonly name: string
}

export type Expr =
  | NumberNode
  | StringNode
  | BoolNode
  | ErrorNode
  | RefNode
  | RangeNode
  | UnaryNode
  | PercentNode
  | BinaryNode
  | ParenNode
  | FuncNode
  | NameNode

/** Returns the direct children of a node. */
export function childrenOf(e: Expr): readonly Expr[] {
  switch (e.kind) {
    case 'unary':
    case 'percent':
      return [e.operand]
    case 'binary':
      return [e.left, e.right]
    case 'paren':
      return [e.inner]
    case 'func':
      return e.args
    default:
      return []
  }
}

/** Pre-order traversal. */
export function walk(e: Expr, visit: (node: Expr) => void): void {
  visit(e)
  for (const c of childrenOf(e)) walk(c, visit)
}
