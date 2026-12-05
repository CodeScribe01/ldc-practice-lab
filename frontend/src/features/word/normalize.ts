/**
 * Normalisation of stored Word-simulator state: fills missing attributes with defaults, converts colours to
 * #RRGGBB, keeps every blockId exactly as it was. Pure functions (no DOM, no editor).
 */
import type { Align, BorderStyle, LineStyle, PmNode, WordSettings, WordState } from '../efficiency/contract.ts'
import { CELL_DEFAULTS, PARA_DEFAULTS, TABLE_DEFAULTS, UNDERLINE_STYLES, type BorderScope, type TableBorderStyle, type VAlign } from './schema.ts'

export const DEFAULT_SETTINGS: WordSettings = {
  page: {
    size: 'A4',
    orientation: 'portrait',
    margins: { top: 72, bottom: 72, left: 72, right: 72 },
    color: null,
    border: null,
  },
  header: { text: '', align: 'left' },
  footer: { text: '', align: 'left' },
  pageNumber: null,
  defaults: { fontSize: 12, fontFamily: 'Mangal' },
}

type Obj = Record<string, unknown>

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function toNum(v: unknown, def: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return def
}

function toNumOrNull(v: unknown): number | null {
  const n = toNum(v, Number.NaN)
  return Number.isFinite(n) ? n : null
}

function pick<T extends string>(v: unknown, allowed: readonly T[], def: T, aliases: Record<string, T> = {}): T {
  if (typeof v !== 'string') return def
  const s = v.trim()
  if ((allowed as readonly string[]).includes(s)) return s as T
  const lower = s.toLowerCase()
  if ((allowed as readonly string[]).includes(lower)) return lower as T
  return aliases[lower] ?? def
}

// ------------------------------------------------------------------------------------------ Colours

const NAMED: Record<string, string> = {
  black: '#000000',
  white: '#FFFFFF',
  red: '#FF0000',
  green: '#008000',
  blue: '#0000FF',
  yellow: '#FFFF00',
  orange: '#FFA500',
  purple: '#800080',
  gray: '#808080',
  grey: '#808080',
}

/** Any CSS-ish colour ("#abc", "#aabbcc", "rgb(1, 2, 3)", "red") -> "#RRGGBB"; null when absent or invalid. */
export function normalizeColor(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  if (!s || s === 'none' || s === 'transparent' || s === 'auto' || s === 'automatic') return null
  let m = /^#?([0-9a-f]{6})$/.exec(s)
  if (m) return `#${m[1].toUpperCase()}`
  m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s)
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toUpperCase()
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s)
  if (m) {
    if (m[4] !== undefined && Number(m[4]) === 0) return null
    const hex = [m[1], m[2], m[3]].map((x) => Math.max(0, Math.min(255, Number(x))).toString(16).padStart(2, '0')).join('')
    return `#${hex.toUpperCase()}`
  }
  return NAMED[s] ?? null
}

// ------------------------------------------------------------------------------------------ Settings

const ALIGNS: Align[] = ['left', 'center', 'right', 'justify']
const ALIGN_ALIASES: Record<string, Align> = { centre: 'center', both: 'justify', justified: 'justify', start: 'left', end: 'right' }
const PAGE_BORDER_STYLES: BorderStyle[] = ['single', 'double', 'thick', 'dotted', 'dashed', 'triple', 'wave', 'none']

function normalizeHeaderFooter(v: unknown): { text: string; align: Align } {
  const o = isObj(v) ? v : {}
  return { text: typeof o.text === 'string' ? o.text : '', align: pick(o.align, ALIGNS, 'left', ALIGN_ALIASES) }
}

export function normalizeSettings(v: unknown): WordSettings {
  const s = isObj(v) ? v : {}
  const page = isObj(s.page) ? s.page : {}
  const margins = isObj(page.margins) ? page.margins : {}
  const border = isObj(page.border) ? page.border : null
  const defaults = isObj(s.defaults) ? s.defaults : {}
  const pn = isObj(s.pageNumber) ? s.pageNumber : null
  const d = DEFAULT_SETTINGS
  const borderStyle = border ? pick(border.style, PAGE_BORDER_STYLES, 'single') : null
  return {
    page: {
      size: typeof page.size === 'string' && page.size ? page.size : d.page.size,
      orientation: pick(page.orientation, ['portrait', 'landscape'] as const, 'portrait'),
      margins: {
        top: toNum(margins.top, 72),
        bottom: toNum(margins.bottom, 72),
        left: toNum(margins.left, 72),
        right: toNum(margins.right, 72),
      },
      color: normalizeColor(page.color),
      border:
        border && borderStyle && borderStyle !== 'none'
          ? { style: borderStyle, color: normalizeColor(border.color) ?? '#000000', width: toNum(border.width, 0.5) }
          : null,
    },
    header: normalizeHeaderFooter(s.header),
    footer: normalizeHeaderFooter(s.footer),
    pageNumber: pn
      ? {
          position: pick(pn.position, ['header', 'footer'] as const, 'footer'),
          align: pick(pn.align, ['left', 'center', 'right'] as const, 'center', { centre: 'center' }),
        }
      : null,
    defaults: {
      fontSize: toNum(defaults.fontSize, 12),
      fontFamily: typeof defaults.fontFamily === 'string' && defaults.fontFamily ? defaults.fontFamily : 'Mangal',
    },
  }
}

// ------------------------------------------------------------------------------------------ Marks

const STRIKE_STYLES = ['single', 'double'] as const

type PmMark = { type: string; attrs?: Record<string, unknown> }

function normalizeMark(m: unknown): PmMark | null {
  if (!isObj(m) || typeof m.type !== 'string') return null
  const a = isObj(m.attrs) ? m.attrs : {}
  switch (m.type) {
    case 'bold':
    case 'strong':
      return { type: 'bold' }
    case 'italic':
    case 'em':
      return { type: 'italic' }
    case 'subscript':
    case 'superscript':
    case 'shadow':
      return { type: m.type }
    case 'underline':
      return { type: 'underline', attrs: { style: pick<LineStyle>(a.style, UNDERLINE_STYLES, 'single', { dashed: 'dash', wavy: 'wave', solid: 'single' }) } }
    case 'strike':
      return { type: 'strike', attrs: { style: pick(a.style, STRIKE_STYLES, 'single') } }
    case 'highlight':
      return { type: 'highlight', attrs: { color: normalizeColor(a.color) ?? '#FFFF00' } }
    case 'textStyle': {
      const fontSize = toNumOrNull(a.fontSize)
      const color = normalizeColor(a.color)
      const fontFamily = typeof a.fontFamily === 'string' && a.fontFamily.trim() ? a.fontFamily.trim() : null
      if (fontSize === null && color === null && fontFamily === null) return null
      return { type: 'textStyle', attrs: { fontSize: fontSize !== null && fontSize > 0 ? fontSize : null, color, fontFamily } }
    }
    default:
      return null
  }
}

function normalizeMarks(marks: unknown): PmMark[] | undefined {
  if (!Array.isArray(marks)) return undefined
  const out: PmMark[] = []
  let hasSub = false
  for (const raw of marks) {
    const m = normalizeMark(raw)
    if (!m || out.some((x) => x.type === m.type)) continue
    // Subscript and superscript are mutually exclusive: the first one wins.
    if (m.type === 'subscript' || m.type === 'superscript') {
      if (hasSub) continue
      hasSub = true
    }
    out.push(m)
  }
  return out.length ? out : undefined
}

// ------------------------------------------------------------------------------------------ Nodes

function textOf(node: unknown): string {
  if (!isObj(node)) return ''
  if (typeof node.text === 'string') return node.text
  return Array.isArray(node.content) ? node.content.map(textOf).join('') : ''
}

function normalizeInline(nodes: unknown): PmNode[] {
  const out: PmNode[] = []
  if (!Array.isArray(nodes)) return out
  for (const n of nodes) {
    if (!isObj(n)) continue
    if (n.type === 'text') {
      if (typeof n.text !== 'string' || n.text === '') continue
      const marks = normalizeMarks(n.marks)
      out.push(marks ? { type: 'text', text: n.text, marks } : { type: 'text', text: n.text })
    } else if (n.type === 'hardBreak') {
      out.push({ type: 'hardBreak' })
    } else {
      // Unknown inline content: keep its text.
      const t = textOf(n)
      if (t) out.push({ type: 'text', text: t })
    }
  }
  return out
}

function blockIdOf(attrs: Obj): string | null {
  return typeof attrs.blockId === 'string' ? attrs.blockId : null
}

export function normalizeParagraph(node: unknown): PmNode {
  const o = isObj(node) ? node : {}
  const a = isObj(o.attrs) ? o.attrs : {}
  const P = PARA_DEFAULTS
  const lineSpacing = toNum(a.lineSpacing, P.lineSpacing)
  const attrs = {
    blockId: blockIdOf(a),
    align: pick(a.align ?? a.textAlign, ALIGNS, 'left', ALIGN_ALIASES),
    indentLeft: toNum(a.indentLeft, 0),
    indentRight: toNum(a.indentRight, 0),
    firstLine: toNum(a.firstLine, 0),
    lineSpacing: lineSpacing > 0 ? lineSpacing : 1,
    spaceBefore: Math.max(0, toNum(a.spaceBefore, 0)),
    spaceAfter: Math.max(0, toNum(a.spaceAfter, 0)),
    shading: normalizeColor(a.shading),
  }
  const content = o.type === 'paragraph' || o.type === 'heading' ? normalizeInline(o.content) : textOf(o) ? [{ type: 'text', text: textOf(o) }] : []
  return content.length ? { type: 'paragraph', attrs, content } : { type: 'paragraph', attrs }
}

function normalizeCell(node: unknown): PmNode {
  const o = isObj(node) ? node : {}
  const a = isObj(o.attrs) ? o.attrs : {}
  const colwidth = Array.isArray(a.colwidth) && a.colwidth.every((x) => typeof x === 'number') ? (a.colwidth as number[]) : null
  const attrs = {
    colspan: Math.max(1, Math.round(toNum(a.colspan, 1))),
    rowspan: Math.max(1, Math.round(toNum(a.rowspan, 1))),
    colwidth,
    background: normalizeColor(a.background),
    vAlign: pick<VAlign>(a.vAlign, ['top', 'center', 'bottom'], CELL_DEFAULTS.vAlign, { middle: 'center', centre: 'center' }),
  }
  const blocks = Array.isArray(o.content) ? o.content : []
  const content = blocks.filter(isObj).map((b) => normalizeParagraph(b))
  return { type: o.type === 'tableHeader' ? 'tableHeader' : 'tableCell', attrs, content: content.length ? content : [normalizeParagraph({ type: 'paragraph' })] }
}

export function normalizeTable(node: unknown): PmNode {
  const o = isObj(node) ? node : {}
  const a = isObj(o.attrs) ? o.attrs : {}
  const attrs = {
    blockId: blockIdOf(a),
    align: pick(a.align, ['left', 'center', 'right'] as const, TABLE_DEFAULTS.align, { centre: 'center', justify: 'left' }),
    borderStyle: pick<TableBorderStyle>(a.borderStyle, ['single', 'double', 'dotted', 'dashed', 'thick', 'none'], TABLE_DEFAULTS.borderStyle),
    borderScope: pick<BorderScope>(a.borderScope, ['all', 'outside', 'inside', 'none'], TABLE_DEFAULTS.borderScope),
    borderColor: normalizeColor(a.borderColor) ?? TABLE_DEFAULTS.borderColor,
  }
  const rows = (Array.isArray(o.content) ? o.content : [])
    .filter(isObj)
    .map((r) => ({ type: 'tableRow', content: (Array.isArray(r.content) ? r.content : []).filter(isObj).map(normalizeCell) }))
    .filter((r) => r.content.length > 0)
  if (rows.length === 0) rows.push({ type: 'tableRow', content: [normalizeCell({})] })
  return { type: 'table', attrs, content: rows }
}

export function normalizeDocJson(doc: unknown): PmNode {
  const o = isObj(doc) ? doc : {}
  const content: PmNode[] = []
  for (const n of Array.isArray(o.content) ? o.content : []) {
    if (!isObj(n)) continue
    content.push(n.type === 'table' ? normalizeTable(n) : normalizeParagraph(n))
  }
  if (content.length === 0) content.push(normalizeParagraph({ type: 'paragraph' }))
  return { type: 'doc', content }
}

/** Fills defaults for a stored `{settings, doc}` (tolerates missing parts). */
export function normalizeWordState(state: unknown): WordState {
  const s = isObj(state) ? state : {}
  return { settings: normalizeSettings(s.settings), doc: normalizeDocJson(s.doc) }
}
