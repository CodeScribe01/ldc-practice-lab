// Exact doubles 10^0 .. 10^15, as in .NET's Math.RoundPower10Double.
const POW10 = [1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15]

/** .NET Math.Round(double): nearest integer, ties to even, sign preserved (-0.5 -> -0). */
function roundToEvenInteger(x: number): number {
  const r = Math.round(x) // ties toward +Infinity
  return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r
}

/**
 * .NET Math.Round(value, digits) with the default MidpointRounding.ToEven ("banker's rounding"): scales by 10^digits,
 * rounds the double to the nearest integer with ties to even, then divides back. Like .NET it works on the binary
 * value, so Math.Round(2.675, 2) is 2.68 (2.675 * 100 is exactly 267.5 in binary) and Math.Round(0.03125, 4) is 0.0312.
 */
export function roundHalfEven(value: number, digits: number): number {
  if (!Number.isInteger(digits) || digits < 0 || digits > 15) throw new RangeError(`digits must be 0..15, got ${digits}`)
  if (!(Math.abs(value) < 1e16)) return value
  const power = POW10[digits]
  return roundToEvenInteger(value * power) / power
}
