/** Colour palettes in the style of Office 2013 (theme grid, standard colours, highlight colours) and font list. */

export interface NamedColor {
  hex: string
  name: string
}

const THEME_BASE: NamedColor[] = [
  { hex: '#FFFFFF', name: 'White, Background 1' },
  { hex: '#000000', name: 'Black, Text 1' },
  { hex: '#E7E6E6', name: 'Light Gray, Background 2' },
  { hex: '#44546A', name: 'Blue-Gray, Text 2' },
  { hex: '#5B9BD5', name: 'Blue, Accent 1' },
  { hex: '#ED7D31', name: 'Orange, Accent 2' },
  { hex: '#A5A5A5', name: 'Gray, Accent 3' },
  { hex: '#FFC000', name: 'Gold, Accent 4' },
  { hex: '#4472C4', name: 'Blue, Accent 5' },
  { hex: '#70AD47', name: 'Green, Accent 6' },
]

function channels(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

function toHex(c: [number, number, number]): string {
  return '#' + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('').toUpperCase()
}

function lighter(hex: string, t: number): string {
  return toHex(channels(hex).map((c) => c + (255 - c) * t) as [number, number, number])
}

function darker(hex: string, t: number): string {
  return toHex(channels(hex).map((c) => c * (1 - t)) as [number, number, number])
}

/** 10 columns x 6 rows (base colour, then tints/shades), as in the Office colour gallery. */
export const THEME_GRID: NamedColor[][] = (() => {
  const rows: NamedColor[][] = [THEME_BASE]
  const variants: Array<(c: NamedColor, i: number) => NamedColor> = [0, 1, 2, 3, 4].map((k) => (c: NamedColor, i: number) => {
    if (i === 0) {
      const t = [0.05, 0.15, 0.25, 0.35, 0.5][k]
      return { hex: darker(c.hex, t), name: `${c.name}, Darker ${Math.round(t * 100)}%` }
    }
    if (i === 1) {
      const t = [0.5, 0.35, 0.25, 0.15, 0.05][k]
      return { hex: lighter(c.hex, t), name: `${c.name}, Lighter ${Math.round(t * 100)}%` }
    }
    if (k < 3) {
      const t = [0.8, 0.6, 0.4][k]
      return { hex: lighter(c.hex, t), name: `${c.name}, Lighter ${Math.round(t * 100)}%` }
    }
    const t = [0.25, 0.5][k - 3]
    return { hex: darker(c.hex, t), name: `${c.name}, Darker ${Math.round(t * 100)}%` }
  })
  for (const v of variants) rows.push(THEME_BASE.map(v))
  return rows
})()

export const STANDARD_COLORS: NamedColor[] = [
  { hex: '#C00000', name: 'Dark Red' },
  { hex: '#FF0000', name: 'Red' },
  { hex: '#FFC000', name: 'Orange' },
  { hex: '#FFFF00', name: 'Yellow' },
  { hex: '#92D050', name: 'Light Green' },
  { hex: '#00B050', name: 'Green' },
  { hex: '#00B0F0', name: 'Light Blue' },
  { hex: '#0070C0', name: 'Blue' },
  { hex: '#002060', name: 'Dark Blue' },
  { hex: '#7030A0', name: 'Purple' },
]

export const HIGHLIGHT_COLORS: NamedColor[] = [
  { hex: '#FFFF00', name: 'Yellow' },
  { hex: '#00FF00', name: 'Bright Green' },
  { hex: '#00FFFF', name: 'Turquoise' },
  { hex: '#FF00FF', name: 'Pink' },
  { hex: '#0000FF', name: 'Blue' },
  { hex: '#FF0000', name: 'Red' },
  { hex: '#000080', name: 'Dark Blue' },
  { hex: '#008080', name: 'Teal' },
  { hex: '#008000', name: 'Green' },
  { hex: '#800080', name: 'Violet' },
  { hex: '#800000', name: 'Dark Red' },
  { hex: '#808000', name: 'Dark Yellow' },
  { hex: '#808080', name: 'Gray-50%' },
  { hex: '#C0C0C0', name: 'Gray-25%' },
  { hex: '#000000', name: 'Black' },
]

export function colorName(hex: string | null | undefined): string {
  if (!hex) return 'Automatic'
  const all = [...STANDARD_COLORS, ...HIGHLIGHT_COLORS, ...THEME_GRID.flat()]
  return all.find((c) => c.hex === hex.toUpperCase())?.name ?? hex.toUpperCase()
}

export const FONT_FAMILIES = ['Mangal', 'Kokila', 'Nirmala UI', 'Arial', 'Calibri', 'Times New Roman']
