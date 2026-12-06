/**
 * ProseMirror schema of the Word simulator. Node, mark and attribute names are read by the C# evaluator
 * (backend/src/LdcApp.Core/Efficiency/Word/WordDocument.cs) — do not rename them.
 */
import { Schema, type DOMOutputSpec, type Mark, type Node as PMNode } from '@tiptap/pm/model'
import type { Align, LineStyle, WordSettings } from '../efficiency/contract.ts'

export type TableBorderStyle = 'single' | 'double' | 'dotted' | 'dashed' | 'thick' | 'none'
export type BorderScope = 'all' | 'outside' | 'inside' | 'none'
export type VAlign = 'top' | 'center' | 'bottom'
export type StrikeStyle = 'single' | 'double'

export interface ParaAttrs {
  blockId: string | null
  align: Align
  indentLeft: number
  indentRight: number
  firstLine: number
  lineSpacing: number
  spaceBefore: number
  spaceAfter: number
  shading: string | null
}

export interface TableAttrs {
  blockId: string | null
  align: 'left' | 'center' | 'right'
  borderStyle: TableBorderStyle
  borderScope: BorderScope
  borderColor: string
}

export interface CellAttrs {
  colspan: number
  rowspan: number
  colwidth: number[] | null
  background: string | null
  vAlign: VAlign
}

export interface TextStyleAttrs {
  fontSize: number | null
  color: string | null
  fontFamily: string | null
}

export const PARA_DEFAULTS: ParaAttrs = {
  blockId: null,
  align: 'left',
  indentLeft: 0,
  indentRight: 0,
  firstLine: 0,
  lineSpacing: 1,
  spaceBefore: 0,
  spaceAfter: 0,
  shading: null,
}

export const TABLE_DEFAULTS: TableAttrs = {
  blockId: null,
  align: 'left',
  borderStyle: 'single',
  borderScope: 'all',
  borderColor: '#000000',
}

export const CELL_DEFAULTS: CellAttrs = { colspan: 1, rowspan: 1, colwidth: null, background: null, vAlign: 'top' }

export const UNDERLINE_STYLES: LineStyle[] = ['single', 'double', 'thick', 'dotted', 'dash', 'wave', 'words']

export type MarkName = 'textStyle' | 'highlight' | 'bold' | 'italic' | 'underline' | 'strike' | 'subscript' | 'superscript' | 'shadow'

// ------------------------------------------------------------------------------------------ CSS helpers

const GENERIC_FALLBACK: Record<string, string> = {
  'times new roman': 'serif',
  kokila: 'serif',
  mangal: 'sans-serif',
  'nirmala ui': 'sans-serif',
  arial: 'sans-serif',
  calibri: 'sans-serif',
}

/** CSS font-family list for a Word font name (with Devanagari-capable fallbacks). */
export function cssFontFamily(name: string): string {
  const generic = GENERIC_FALLBACK[name.toLowerCase()] ?? 'sans-serif'
  return `"${name.replace(/"/g, '')}", "Nirmala UI", "Mangal", ${generic}`
}

export function paragraphStyle(a: ParaAttrs): string {
  const hang = a.firstLine < 0 ? -a.firstLine : 0
  const parts = [
    `text-align:${a.align}`,
    `margin:${a.spaceBefore}pt ${a.indentRight}pt ${a.spaceAfter}pt ${a.indentLeft + hang}pt`,
    `text-indent:${a.firstLine}pt`,
    `line-height:${round3(a.lineSpacing * 1.4)}`,
  ]
  if (a.shading) parts.push(`background-color:${a.shading}`)
  return parts.join(';')
}

function round3(n: number) {
  return Math.round(n * 1000) / 1000
}

export function underlineCss(style: string): string {
  switch (style) {
    case 'double':
      return 'text-decoration-line:underline;text-decoration-style:double'
    case 'thick':
      return 'text-decoration-line:underline;text-decoration-style:solid;text-decoration-thickness:0.14em'
    case 'dotted':
      return 'text-decoration-line:underline;text-decoration-style:dotted'
    case 'dash':
      return 'text-decoration-line:underline;text-decoration-style:dashed'
    case 'wave':
      return 'text-decoration-line:underline;text-decoration-style:wavy'
    default:
      return 'text-decoration-line:underline;text-decoration-style:solid'
  }
}

function num(v: string | null): number | null {
  if (v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

// ------------------------------------------------------------------------------------------ Schema

const paraAttrSpec = {
  blockId: { default: null },
  align: { default: 'left' },
  indentLeft: { default: 0 },
  indentRight: { default: 0 },
  firstLine: { default: 0 },
  lineSpacing: { default: 1 },
  spaceBefore: { default: 0 },
  spaceAfter: { default: 0 },
  shading: { default: null },
}

const cellAttrSpec = {
  colspan: { default: 1 },
  rowspan: { default: 1 },
  colwidth: { default: null },
  background: { default: null },
  vAlign: { default: 'top' },
}

function cellToDOM(tag: 'td' | 'th') {
  return (node: PMNode): DOMOutputSpec => {
    const a = node.attrs as CellAttrs
    const style = [`vertical-align:${a.vAlign === 'center' ? 'middle' : a.vAlign}`]
    const attrs: Record<string, string> = { 'data-valign': a.vAlign }
    if (a.background) {
      style.push(`background-color:${a.background}`)
      attrs['data-background'] = a.background
    }
    attrs.style = style.join(';')
    if (a.colspan !== 1) attrs.colspan = String(a.colspan)
    if (a.rowspan !== 1) attrs.rowspan = String(a.rowspan)
    if (a.colwidth) attrs['data-colwidth'] = a.colwidth.join(',')
    return [tag, attrs, 0]
  }
}

function cellParseDOM(tag: 'td' | 'th') {
  return [
    {
      tag,
      getAttrs: (dom: HTMLElement) => ({
        colspan: Number(dom.getAttribute('colspan') || 1),
        rowspan: Number(dom.getAttribute('rowspan') || 1),
        colwidth: dom.getAttribute('data-colwidth') ? dom.getAttribute('data-colwidth')!.split(',').map(Number) : null,
        background: dom.getAttribute('data-background'),
        vAlign: (dom.getAttribute('data-valign') as VAlign) || 'top',
      }),
    },
  ]
}

const TABLE_CSS_BORDER: Record<string, string> = {
  single: '1px solid',
  double: '3px double',
  dotted: '1.5px dotted',
  dashed: '1px dashed',
  thick: '2.5px solid',
}

export const wordSchema = new Schema({
  nodes: {
    doc: {
      content: '(paragraph | table)+',
      // The page settings live on the document node so that undo/redo covers them too.
      attrs: { settings: { default: null } },
    },
    paragraph: {
      content: 'inline*',
      group: 'block',
      attrs: paraAttrSpec,
      parseDOM: [
        {
          tag: 'p',
          getAttrs: (dom: HTMLElement) => ({
            blockId: dom.getAttribute('data-block-id'),
            align: (dom.style.textAlign as Align) || 'left',
          }),
        },
      ],
      toDOM(node): DOMOutputSpec {
        const a = node.attrs as ParaAttrs
        const attrs: Record<string, string> = { style: paragraphStyle(a) }
        if (a.blockId) attrs['data-block-id'] = a.blockId
        return ['p', attrs, 0]
      },
    },
    text: { group: 'inline' },
    hardBreak: {
      inline: true,
      group: 'inline',
      selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM: () => ['br'],
    },
    table: {
      content: 'tableRow+',
      tableRole: 'table',
      isolating: true,
      group: 'block',
      attrs: {
        blockId: { default: null },
        align: { default: 'left' },
        borderStyle: { default: 'single' },
        borderScope: { default: 'all' },
        borderColor: { default: '#000000' },
      },
      parseDOM: [{ tag: 'table' }],
      toDOM(node): DOMOutputSpec {
        const a = node.attrs as TableAttrs
        const scope = a.borderStyle === 'none' ? 'none' : a.borderScope
        const line = TABLE_CSS_BORDER[a.borderStyle] ?? TABLE_CSS_BORDER.single
        const margin = a.align === 'center' ? 'margin-left:auto;margin-right:auto' : a.align === 'right' ? 'margin-left:auto;margin-right:0' : 'margin-left:0;margin-right:auto'
        const attrs: Record<string, string> = {
          class: 'wd-table',
          'data-scope': scope,
          'data-border-style': a.borderStyle,
          style: `${margin};--wd-b:${line} ${a.borderColor}`,
        }
        if (a.blockId) attrs['data-block-id'] = a.blockId
        return ['table', attrs, ['tbody', 0]]
      },
    },
    tableRow: {
      content: '(tableCell | tableHeader)*',
      tableRole: 'row',
      parseDOM: [{ tag: 'tr' }],
      toDOM: () => ['tr', 0],
    },
    tableCell: {
      content: 'paragraph+',
      tableRole: 'cell',
      isolating: true,
      attrs: cellAttrSpec,
      parseDOM: cellParseDOM('td'),
      toDOM: cellToDOM('td'),
    },
    tableHeader: {
      content: 'paragraph+',
      tableRole: 'header_cell',
      isolating: true,
      attrs: cellAttrSpec,
      parseDOM: cellParseDOM('th'),
      toDOM: cellToDOM('th'),
    },
  },
  // Order = nesting order in the DOM (outermost first) and the order of `marks` in the JSON.
  marks: {
    textStyle: {
      attrs: { fontSize: { default: null }, color: { default: null }, fontFamily: { default: null } },
      parseDOM: [
        {
          tag: 'span[data-text-style]',
          getAttrs: (dom: HTMLElement) => ({
            fontSize: num(dom.getAttribute('data-font-size')),
            color: dom.getAttribute('data-color'),
            fontFamily: dom.getAttribute('data-font-family'),
          }),
        },
      ],
      toDOM(mark: Mark): DOMOutputSpec {
        const a = mark.attrs as TextStyleAttrs
        const style: string[] = []
        const attrs: Record<string, string> = { 'data-text-style': '' }
        if (a.fontSize !== null) {
          style.push(`font-size:${a.fontSize}pt`)
          attrs['data-font-size'] = String(a.fontSize)
        }
        if (a.color) {
          style.push(`color:${a.color}`)
          attrs['data-color'] = a.color
        }
        if (a.fontFamily) {
          style.push(`font-family:${cssFontFamily(a.fontFamily)}`)
          attrs['data-font-family'] = a.fontFamily
        }
        attrs.style = style.join(';')
        return ['span', attrs, 0]
      },
    },
    highlight: {
      attrs: { color: { default: '#FFFF00' } },
      parseDOM: [{ tag: 'mark', getAttrs: (dom: HTMLElement) => ({ color: dom.getAttribute('data-color') || '#FFFF00' }) }],
      toDOM: (mark: Mark): DOMOutputSpec => ['mark', { 'data-color': mark.attrs.color, style: `background-color:${mark.attrs.color};color:inherit` }, 0],
    },
    bold: {
      parseDOM: [{ tag: 'strong' }, { tag: 'b' }],
      toDOM: (): DOMOutputSpec => ['strong', 0],
    },
    italic: {
      parseDOM: [{ tag: 'em' }, { tag: 'i' }],
      toDOM: (): DOMOutputSpec => ['em', 0],
    },
    underline: {
      attrs: { style: { default: 'single' } },
      parseDOM: [{ tag: 'span[data-underline]', getAttrs: (dom: HTMLElement) => ({ style: dom.getAttribute('data-underline') || 'single' }) }],
      toDOM: (mark: Mark): DOMOutputSpec => ['span', { 'data-underline': mark.attrs.style, style: underlineCss(mark.attrs.style as string) }, 0],
    },
    strike: {
      attrs: { style: { default: 'single' } },
      parseDOM: [{ tag: 'span[data-strike]', getAttrs: (dom: HTMLElement) => ({ style: dom.getAttribute('data-strike') || 'single' }) }],
      toDOM: (mark: Mark): DOMOutputSpec => [
        'span',
        { 'data-strike': mark.attrs.style, style: `text-decoration-line:line-through;text-decoration-style:${mark.attrs.style === 'double' ? 'double' : 'solid'}` },
        0,
      ],
    },
    subscript: {
      excludes: 'subscript superscript',
      parseDOM: [{ tag: 'sub' }],
      toDOM: (): DOMOutputSpec => ['sub', 0],
    },
    superscript: {
      excludes: 'subscript superscript',
      parseDOM: [{ tag: 'sup' }],
      toDOM: (): DOMOutputSpec => ['sup', 0],
    },
    shadow: {
      parseDOM: [{ tag: 'span[data-shadow]' }],
      toDOM: (): DOMOutputSpec => ['span', { 'data-shadow': '', style: 'text-shadow:0.06em 0.06em 0.08em rgba(0,0,0,0.5)' }, 0],
    },
  },
})

export function getSettings(doc: PMNode): WordSettings {
  return doc.attrs.settings as WordSettings
}
