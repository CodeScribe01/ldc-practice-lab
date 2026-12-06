/**
 * Contract between the efficiency-test pages and the Word / Excel simulators.
 * The state objects are stored as-is on the server and evaluated by
 * backend/src/LdcApp.Core/Efficiency/{Word/WordDocument.cs, Excel/WorkbookModel.cs}; keep the shapes identical.
 */

// ------------------------------------------------------------------------------------------ Word

export type Align = 'left' | 'center' | 'right' | 'justify'
export type LineStyle = 'single' | 'double' | 'thick' | 'dotted' | 'dash' | 'wave' | 'words'
export type BorderStyle = 'single' | 'double' | 'dotted' | 'dashed' | 'thick' | 'triple' | 'wave' | 'none'

/** Units: points (1 cm = 28.3465 pt, 1 inch = 72 pt). */
export interface WordSettings {
  page: {
    size: 'A4' | 'Letter' | 'Legal' | 'A5' | string
    orientation: 'portrait' | 'landscape'
    margins: { top: number; bottom: number; left: number; right: number }
    color?: string | null
    border?: { style: BorderStyle; color: string; width: number } | null
  }
  header: { text: string; align: Align }
  footer: { text: string; align: Align }
  pageNumber?: { position: 'header' | 'footer'; align: 'left' | 'center' | 'right' } | null
  defaults: { fontSize: number; fontFamily: string }
}

/** ProseMirror JSON (see WordDocument.Parse for the node/mark/attribute names the evaluator reads). */
export interface PmNode {
  type: string
  attrs?: Record<string, unknown>
  content?: PmNode[]
  text?: string
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
}

export interface WordState {
  settings: WordSettings
  doc: PmNode
}

// ------------------------------------------------------------------------------------------ Excel

export type BorderLine = 'thin' | 'medium' | 'thick' | 'double' | 'dotted' | 'dashed'

export interface CellStyle {
  bold?: boolean
  italic?: boolean
  underline?: 'none' | 'single' | 'double' | 'singleAccounting' | 'doubleAccounting'
  strike?: boolean
  fontSize?: number
  fontColor?: string
  fontFamily?: string
  fill?: string
  sub?: boolean
  sup?: boolean
  hAlign?: 'general' | 'left' | 'center' | 'right' | 'justify'
  vAlign?: 'top' | 'center' | 'bottom'
  indent?: number
  numFmt?: string
  wrap?: boolean
  borders?: { top?: BorderLine; bottom?: BorderLine; left?: BorderLine; right?: BorderLine }
}

/** A cell holds either a constant `v` or a formula `f` (with leading "="), plus an optional style `s`. */
export interface SheetCell {
  v?: number | string | boolean | null
  f?: string
  s?: CellStyle
}

export interface SheetState {
  name: string
  /** Keyed by A1 address without $ ("B3"). */
  cells: Record<string, SheetCell>
  /** Column letter -> width in characters (Excel default 8.43). */
  colWidths: Record<string, number>
  /** 1-based row number (as string key) -> height in points (default 15). */
  rowHeights: Record<string, number>
  showGridlines: boolean
  zoom: number
  page: {
    orientation: 'portrait' | 'landscape'
    size: string
    /** Inches, as in Excel's Page Setup. */
    margins: { top: number; bottom: number; left: number; right: number; header: number; footer: number }
    /** "&[Page]" inserts the page number. */
    header: { left: string; center: string; right: string }
    footer: { left: string; center: string; right: string }
  }
}

export interface WorkbookState {
  sheets: SheetState[]
}

// ------------------------------------------------------------------------------------------ Simulator props

/** One user action, for analytics (time to first action per skill). `t` = seconds since the simulator mounted. */
export interface SimulatorEvent {
  t: number
  skill: string
  action: string
}

export interface SimulatorProps<S> {
  initialState: S
  /** Called after every change with the full new state (the page debounces saving). */
  onChange: (state: S) => void
  onEvent?: (e: SimulatorEvent) => void
  readOnly?: boolean
  /** Text shown in the title bar, e.g. the remaining time. */
  titleBarExtra?: React.ReactNode
  /** Height of the simulator area (CSS), default 70vh. */
  height?: string
}

// ------------------------------------------------------------------------------------------ Official restrictions

/**
 * RSSB directions (efficiency test): all keys work except Cut, Copy, Paste, right mouse click, Select All and the
 * function keys; Ctrl+Z (undo) may be used. Returns a short reason when the key event must be blocked.
 */
export function blockedEfficiencyKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): string | null {
  const ctrl = e.ctrlKey || e.metaKey
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (/^F([1-9]|1[0-2])$/.test(e.key)) return 'Function keys are disabled in the efficiency test.'
  if (ctrl && (k === 'x' || k === 'c' || k === 'v')) return 'Cut, Copy and Paste are disabled in the efficiency test.'
  if (ctrl && k === 'a') return 'Select All is disabled in the efficiency test.'
  if (ctrl && e.key === 'Insert') return 'Copy is disabled in the efficiency test.'
  if (e.shiftKey && (e.key === 'Insert' || e.key === 'Delete') && !ctrl) return 'Cut and Paste are disabled in the efficiency test.'
  if (e.key === 'ContextMenu') return 'The right-click menu is disabled in the efficiency test.'
  return null
}
