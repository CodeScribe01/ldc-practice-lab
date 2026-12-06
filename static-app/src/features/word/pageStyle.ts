import type { BorderStyle } from '../efficiency/contract.ts'

/** CSS border for a page border setting (shared with the page view). */
export function pageBorderCss(b: { style: BorderStyle; color: string; width: number }): string {
  const px = Math.max(1, (b.width * 4) / 3)
  switch (b.style) {
    case 'double':
      return `${Math.max(3, px * 3)}px double ${b.color}`
    case 'triple':
      return `${Math.max(5, px * 5)}px double ${b.color}`
    case 'thick':
      return `${Math.max(3, px * 2.5)}px solid ${b.color}`
    case 'dotted':
      return `${Math.max(1.5, px)}px dotted ${b.color}`
    case 'dashed':
    case 'wave':
      return `${Math.max(1, px)}px dashed ${b.color}`
    default:
      return `${px}px solid ${b.color}`
  }
}
