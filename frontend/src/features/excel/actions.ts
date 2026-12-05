/** Commands sent from the ribbon / dialogs to the simulator, plus UI constants shared by the view files. */
import type { CellStyle } from '../efficiency/contract.ts'
import type { BorderEdges, BorderPreset, HFPart, HFSection, Margins } from './commands.ts'

export type HAlign = NonNullable<CellStyle['hAlign']>
export type VAlign = NonNullable<CellStyle['vAlign']>

export type FormatCellsTab = 'number' | 'alignment' | 'font' | 'border' | 'fill'
export type PageSetupTab = 'page' | 'margins' | 'headerFooter'

export type DialogState =
  | { kind: 'formatCells'; tab: FormatCellsTab }
  | { kind: 'colWidth' }
  | { kind: 'rowHeight' }
  | { kind: 'pageSetup'; tab: PageSetupTab }
  | { kind: 'zoom' }
  | { kind: 'insertFunction' }
  | { kind: 'message'; title?: string; text: string; detail?: string; after?: 'editor' | 'grid' }

export type RibbonTab = 'home' | 'insert' | 'pageLayout' | 'formulas' | 'data' | 'review' | 'view'

export type AutoSumFn = 'SUM' | 'AVERAGE' | 'COUNT' | 'MAX' | 'MIN'

export type Command =
  | { type: 'toggle'; prop: 'bold' | 'italic' | 'strike' }
  | { type: 'underline'; kind: 'single' | 'double' }
  | { type: 'fontFamily'; value: string }
  | { type: 'fontSize'; value: number }
  | { type: 'growFont'; dir: 1 | -1 }
  | { type: 'fontColor'; value: string | undefined }
  | { type: 'fill'; value: string | undefined }
  | { type: 'border'; preset: BorderPreset }
  | { type: 'hAlign'; value: 'left' | 'center' | 'right' }
  | { type: 'vAlign'; value: VAlign }
  | { type: 'indent'; dir: 1 | -1 }
  | { type: 'wrap' }
  | { type: 'numFmt'; value: string }
  | { type: 'decimals'; dir: 1 | -1 }
  | { type: 'dialog'; dialog: DialogState }
  | { type: 'autoSum'; fn: AutoSumFn }
  | { type: 'insertFunction'; name: string }
  | { type: 'clear'; what: 'all' | 'formats' | 'contents' }
  | { type: 'fillDir'; dir: 'down' | 'right' }
  | { type: 'autoFitCols' }
  | { type: 'autoFitRows' }
  | { type: 'renameSheet' }
  | { type: 'gridlines'; value: boolean }
  | { type: 'zoom'; value: number; live?: boolean }
  | { type: 'orientation'; value: 'portrait' | 'landscape' }
  | { type: 'paperSize'; value: string }
  | { type: 'margins'; preset: 'normal' | 'wide' | 'narrow' }
  | { type: 'showFormulas' }
  | { type: 'formulaBar' }
  | { type: 'headings' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'blocked'; message: string }

/** Result of the Format Cells dialog: only what the user changed. */
export interface FormatCellsResult {
  patch: Partial<CellStyle>
  borders: BorderEdges | null
}

/** Result of the Page Setup dialog. */
export interface PageSetupResult {
  orientation: 'portrait' | 'landscape'
  size: string
  margins: Margins
  texts: Record<HFPart, Record<HFSection, string>>
}

export const FONT_FAMILIES = ['Calibri', 'Arial', 'Times New Roman', 'Cambria', 'Mangal'] as const

export const PAPER_SIZES = [
  { value: 'A4', label: 'A4', detail: '8.27" x 11.69"' },
  { value: 'Letter', label: 'Letter', detail: '8.5" x 11"' },
  { value: 'Legal', label: 'Legal', detail: '8.5" x 14"' },
] as const

export const NUMBER_FORMATS = [
  { label: 'General', value: 'General', hint: 'No specific format' },
  { label: 'Number', value: '0.00', hint: 'Two decimal places' },
  { label: 'Currency', value: '₹#,##0.00', hint: 'Rupee symbol, separators' },
  { label: 'Comma Style', value: '#,##0.00', hint: 'Thousands separator' },
  { label: 'Percentage', value: '0.00%', hint: 'Multiplies by 100' },
  { label: 'Text', value: '@', hint: 'Shown exactly as entered' },
] as const

/** Function list of the Insert Function dialog and the FORMULAS library menus. */
export const FUNCTION_INFO: ReadonlyArray<{ name: string; category: 'Math & Trig' | 'Statistical' | 'Text' | 'Logical'; syntax: string; text: string }> = [
  { name: 'SUM', category: 'Math & Trig', syntax: 'SUM(number1,[number2],...)', text: 'Adds all the numbers in a range of cells.' },
  { name: 'AVERAGE', category: 'Statistical', syntax: 'AVERAGE(number1,[number2],...)', text: 'Returns the average (arithmetic mean) of its arguments.' },
  { name: 'MAX', category: 'Statistical', syntax: 'MAX(number1,[number2],...)', text: 'Returns the largest value in a set of values.' },
  { name: 'MIN', category: 'Statistical', syntax: 'MIN(number1,[number2],...)', text: 'Returns the smallest value in a set of values.' },
  { name: 'COUNT', category: 'Statistical', syntax: 'COUNT(value1,[value2],...)', text: 'Counts the number of cells in a range that contain numbers.' },
  { name: 'COUNTA', category: 'Statistical', syntax: 'COUNTA(value1,[value2],...)', text: 'Counts the number of cells in a range that are not empty.' },
  { name: 'ROUND', category: 'Math & Trig', syntax: 'ROUND(number,num_digits)', text: 'Rounds a number to a specified number of digits.' },
  { name: 'PRODUCT', category: 'Math & Trig', syntax: 'PRODUCT(number1,[number2],...)', text: 'Multiplies all the numbers given as arguments.' },
  { name: 'ABS', category: 'Math & Trig', syntax: 'ABS(number)', text: 'Returns the absolute value of a number.' },
  { name: 'INT', category: 'Math & Trig', syntax: 'INT(number)', text: 'Rounds a number down to the nearest integer.' },
  { name: 'MOD', category: 'Math & Trig', syntax: 'MOD(number,divisor)', text: 'Returns the remainder after a number is divided by a divisor.' },
  { name: 'SQRT', category: 'Math & Trig', syntax: 'SQRT(number)', text: 'Returns a positive square root.' },
  { name: 'UPPER', category: 'Text', syntax: 'UPPER(text)', text: 'Converts text to uppercase.' },
  { name: 'LOWER', category: 'Text', syntax: 'LOWER(text)', text: 'Converts all letters in a text string to lowercase.' },
  { name: 'PROPER', category: 'Text', syntax: 'PROPER(text)', text: 'Capitalises the first letter in each word of a text value.' },
  { name: 'LEN', category: 'Text', syntax: 'LEN(text)', text: 'Returns the number of characters in a text string.' },
  { name: 'TRIM', category: 'Text', syntax: 'TRIM(text)', text: 'Removes extra spaces from text.' },
  { name: 'CONCATENATE', category: 'Text', syntax: 'CONCATENATE(text1,[text2],...)', text: 'Joins several text strings into one text string.' },
  { name: 'IF', category: 'Logical', syntax: 'IF(logical_test,[value_if_true],[value_if_false])', text: 'Checks whether a condition is met, and returns one value if TRUE, and another value if FALSE.' },
  { name: 'AND', category: 'Logical', syntax: 'AND(logical1,[logical2],...)', text: 'Checks whether all arguments are TRUE.' },
  { name: 'OR', category: 'Logical', syntax: 'OR(logical1,[logical2],...)', text: 'Checks whether any of the arguments are TRUE.' },
  { name: 'NOT', category: 'Logical', syntax: 'NOT(logical)', text: 'Changes FALSE to TRUE, or TRUE to FALSE.' },
]

// ------------------------------------------------------------------------------------------ colours

export interface PaletteColor {
  hex: string
  name: string
}

const THEME: PaletteColor[] = [
  { hex: '#FFFFFF', name: 'White, Background 1' },
  { hex: '#000000', name: 'Black, Text 1' },
  { hex: '#E7E6E6', name: 'Tan, Background 2' },
  { hex: '#44546A', name: 'Dark Blue, Text 2' },
  { hex: '#5B9BD5', name: 'Blue, Accent 1' },
  { hex: '#ED7D31', name: 'Orange, Accent 2' },
  { hex: '#A5A5A5', name: 'Gray, Accent 3' },
  { hex: '#FFC000', name: 'Gold, Accent 4' },
  { hex: '#4472C4', name: 'Blue, Accent 5' },
  { hex: '#70AD47', name: 'Green, Accent 6' },
]

export const STANDARD_COLORS: PaletteColor[] = [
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

const hex2 = (n: number): string => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0').toUpperCase()

function shade(hex: string, amount: number): string {
  const v = parseInt(hex.slice(1), 16)
  const rgb = [(v >> 16) & 255, (v >> 8) & 255, v & 255]
  return '#' + rgb.map((c) => hex2(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount))).join('')
}

/** Theme colours with Office-style tint/shade rows (6 rows x 10 columns). */
export const THEME_GRID: PaletteColor[][] = (() => {
  const rows: PaletteColor[][] = [THEME]
  const variants = (i: number): Array<[number, string]> => {
    if (i === 0) return [[-0.05, 'Darker 5%'], [-0.15, 'Darker 15%'], [-0.25, 'Darker 25%'], [-0.35, 'Darker 35%'], [-0.5, 'Darker 50%']]
    if (i === 1) return [[0.5, 'Lighter 50%'], [0.35, 'Lighter 35%'], [0.25, 'Lighter 25%'], [0.15, 'Lighter 15%'], [0.05, 'Lighter 5%']]
    if (i === 2) return [[-0.1, 'Darker 10%'], [-0.25, 'Darker 25%'], [-0.5, 'Darker 50%'], [-0.75, 'Darker 75%'], [-0.9, 'Darker 90%']]
    return [[0.8, 'Lighter 80%'], [0.6, 'Lighter 60%'], [0.4, 'Lighter 40%'], [-0.25, 'Darker 25%'], [-0.5, 'Darker 50%']]
  }
  for (let r = 0; r < 5; r++) {
    rows.push(THEME.map((c, i) => {
      const [amount, label] = variants(i)[r]
      return { hex: shade(c.hex, amount), name: `${c.name}, ${label}` }
    }))
  }
  return rows
})()

/** Normalises user colours (#abc, #aabbcc, rgb names from <input type=color>) to #RRGGBB. */
export function toHexColor(input: string): string | undefined {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim())
  if (!m) return undefined
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  return '#' + h.toUpperCase()
}

export const EXCEL_GREEN = '#217346'
