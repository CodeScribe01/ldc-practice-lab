/** Thrown when formula text cannot be parsed. `position` is a 0-based offset into the source text. */
export class FormulaParseError extends Error {
  readonly position: number

  constructor(message: string, position: number) {
    super(message)
    this.name = 'FormulaParseError'
    this.position = position
  }
}

export function isFormulaParseError(e: unknown): e is FormulaParseError {
  return e instanceof FormulaParseError
}
