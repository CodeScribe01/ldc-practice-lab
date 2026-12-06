/**
 * Port of backend/src/LdcApp.Core/Efficiency/Word/WordDocument.cs: the structured representation of the
 * Word-simulator state `{ settings, doc: <ProseMirror JSON> }` (see features/efficiency/contract.ts WordState).
 * Units: points for sizes, indents, spacing and margins.
 */
import { asArray, asObject, prop, tryParseDouble, type JsonObject } from '../dotnet.ts'

export interface PageSettings {
  size: string
  orientation: string
  marginTop: number
  marginBottom: number
  marginLeft: number
  marginRight: number
  color: string | null
  borderStyle: string | null
  borderColor: string | null
  borderWidth: number | null
}

export interface HeaderFooter {
  text: string
  align: string
}

export interface PageNumberSettings {
  position: string
  align: string
}

export interface RunProps {
  bold: boolean
  italic: boolean
  underline: string
  strike: string
  subscript: boolean
  superscript: boolean
  shadow: boolean
  highlight: string | null
  fontSize: number | null
  color: string | null
  fontFamily: string | null
}

export interface TextRun {
  text: string
  props: RunProps
}

export interface ParaProps {
  align: string
  indentLeft: number
  indentRight: number
  firstLine: number
  lineSpacing: number
  spaceBefore: number
  spaceAfter: number
  shading: string | null
}

export interface ParagraphBlock {
  type: 'paragraph'
  blockId: string | null
  props: ParaProps
  runs: TextRun[]
}

export interface TableCellData {
  background: string | null
  vAlign: string
  paragraphs: ParagraphBlock[]
}

export interface TableProps {
  align: string
  borderStyle: string
  borderScope: string
  borderColor: string
}

export interface TableBlock {
  type: 'table'
  blockId: string | null
  props: TableProps
  rows: TableCellData[][]
}

export type WordBlock = ParagraphBlock | TableBlock

export interface WordDocument {
  page: PageSettings
  header: HeaderFooter
  footer: HeaderFooter
  pageNumber: PageNumberSettings | null
  defaultFontSize: number
  defaultFontFamily: string
  blocks: WordBlock[]
}

const defaultRunProps = (): RunProps => ({
  bold: false,
  italic: false,
  underline: 'none',
  strike: 'none',
  subscript: false,
  superscript: false,
  shadow: false,
  highlight: null,
  fontSize: null,
  color: null,
  fontFamily: null,
})

/** ParagraphBlock.Text */
export function paragraphText(p: ParagraphBlock): string {
  let s = ''
  for (const run of p.runs) s += run.text
  return s
}

/** ParagraphBlock.CharProps(): character-level formatting, one entry per UTF-16 code unit of the text. */
export function charProps(p: ParagraphBlock): RunProps[] {
  const list: RunProps[] = []
  for (const run of p.runs) {
    for (let i = 0; i < run.text.length; i++) list.push(run.props)
  }
  return list
}

/** TableCellData.Text */
export function cellText(c: TableCellData): string {
  return c.paragraphs.map(paragraphText).join('\n')
}

/** WordDocument.Str: a JSON string property, else null. */
export function str(obj: JsonObject | null, key: string): string | null {
  const v = prop(obj, key)
  return typeof v === 'string' ? v : null
}

/** WordDocument.Num: a JSON number, or a string that parses as a double (invariant culture), else null. */
export function num(obj: JsonObject | null, key: string): number | null {
  const v = prop(obj, key)
  if (typeof v === 'number') return v
  if (typeof v === 'string') return tryParseDouble(v)
  return null
}

/** `root["key"]` on a JsonNode: throws like C# when the node is not an object. */
function index(node: unknown, key: string): unknown {
  if (node === null || node === undefined) return undefined
  if (asObject(node)) return prop(node as JsonObject, key)
  throw new Error(`The node must be of type 'JsonObject'.`)
}

export function parseWordDocument(root: unknown): WordDocument {
  if (root === null || root === undefined) throw new Error('Empty document JSON.')
  const settings = asObject(index(root, 'settings')) ?? {}
  const page = asObject(prop(settings, 'page')) ?? {}
  const margins = asObject(prop(page, 'margins')) ?? {}
  const border = asObject(prop(page, 'border'))
  const defaults = asObject(prop(settings, 'defaults')) ?? {}
  const pn = asObject(prop(settings, 'pageNumber'))

  const doc: WordDocument = {
    page: {
      size: str(page, 'size') ?? 'A4',
      orientation: str(page, 'orientation') ?? 'portrait',
      marginTop: num(margins, 'top') ?? 72,
      marginBottom: num(margins, 'bottom') ?? 72,
      marginLeft: num(margins, 'left') ?? 72,
      marginRight: num(margins, 'right') ?? 72,
      color: str(page, 'color'),
      borderStyle: border === null ? null : (str(border, 'style') ?? 'single'),
      borderColor: border === null ? null : (str(border, 'color') ?? '#000000'),
      borderWidth: border === null ? null : (num(border, 'width') ?? 0.5),
    },
    header: parseHeaderFooter(asObject(prop(settings, 'header'))),
    footer: parseHeaderFooter(asObject(prop(settings, 'footer'))),
    pageNumber: pn ? { position: str(pn, 'position') ?? 'footer', align: str(pn, 'align') ?? 'center' } : null,
    defaultFontSize: num(defaults, 'fontSize') ?? 12,
    defaultFontFamily: str(defaults, 'fontFamily') ?? 'Mangal',
    blocks: [],
  }

  const docNode = index(root, 'doc')
  const content = asArray(docNode === null || docNode === undefined ? undefined : index(docNode, 'content')) ?? []
  let autoId = 0
  for (const node of content) {
    const obj = asObject(node)
    if (!obj) continue
    const type = str(obj, 'type')
    if (type === 'paragraph') {
      doc.blocks.push(parseParagraph(obj))
    } else if (type === 'table') {
      doc.blocks.push(parseTable(obj))
    } else {
      doc.blocks.push({
        type: 'paragraph',
        blockId: `__unknown${autoId++}`,
        props: defaultParaProps(),
        runs: [{ text: str(obj, 'type') ?? '?', props: defaultRunProps() }],
      })
    }
  }
  return doc
}

const defaultParaProps = (): ParaProps => ({
  align: 'left',
  indentLeft: 0,
  indentRight: 0,
  firstLine: 0,
  lineSpacing: 1,
  spaceBefore: 0,
  spaceAfter: 0,
  shading: null,
})

function parseHeaderFooter(obj: JsonObject | null): HeaderFooter {
  return obj === null ? { text: '', align: 'left' } : { text: str(obj, 'text') ?? '', align: str(obj, 'align') ?? 'left' }
}

function parseParagraph(obj: JsonObject): ParagraphBlock {
  const attrs = asObject(prop(obj, 'attrs')) ?? {}
  const paragraph: ParagraphBlock = {
    type: 'paragraph',
    blockId: str(attrs, 'blockId'),
    props: {
      align: str(attrs, 'align') ?? str(attrs, 'textAlign') ?? 'left',
      indentLeft: num(attrs, 'indentLeft') ?? 0,
      indentRight: num(attrs, 'indentRight') ?? 0,
      firstLine: num(attrs, 'firstLine') ?? 0,
      lineSpacing: num(attrs, 'lineSpacing') ?? 1,
      spaceBefore: num(attrs, 'spaceBefore') ?? 0,
      spaceAfter: num(attrs, 'spaceAfter') ?? 0,
      shading: str(attrs, 'shading'),
    },
    runs: [],
  }
  for (const child of asArray(prop(obj, 'content')) ?? []) {
    const c = asObject(child)
    if (!c) continue
    const type = str(c, 'type')
    if (type === 'text') {
      paragraph.runs.push({ text: (str(c, 'text') ?? '').replaceAll(' ', ' '), props: parseMarks(asArray(prop(c, 'marks'))) })
    } else if (type === 'hardBreak') {
      paragraph.runs.push({ text: '\n', props: defaultRunProps() })
    }
  }
  return paragraph
}

function parseTable(obj: JsonObject): TableBlock {
  const attrs = asObject(prop(obj, 'attrs')) ?? {}
  const table: TableBlock = {
    type: 'table',
    blockId: str(attrs, 'blockId'),
    props: {
      align: str(attrs, 'align') ?? 'left',
      borderStyle: str(attrs, 'borderStyle') ?? 'single',
      borderScope: str(attrs, 'borderScope') ?? 'all',
      borderColor: str(attrs, 'borderColor') ?? '#000000',
    },
    rows: [],
  }
  for (const rowNode of asArray(prop(obj, 'content')) ?? []) {
    const row = asObject(rowNode)
    if (!row) continue
    const cells: TableCellData[] = []
    for (const cellNode of asArray(prop(row, 'content')) ?? []) {
      const cell = asObject(cellNode)
      if (!cell) continue
      const cattrs = asObject(prop(cell, 'attrs')) ?? {}
      const data: TableCellData = {
        background: str(cattrs, 'background'),
        vAlign: str(cattrs, 'vAlign') ?? 'top',
        paragraphs: [],
      }
      for (const pNode of asArray(prop(cell, 'content')) ?? []) {
        const p = asObject(pNode)
        if (p && str(p, 'type') === 'paragraph') data.paragraphs.push(parseParagraph(p))
      }
      cells.push(data)
    }
    table.rows.push(cells)
  }
  return table
}

function parseMarks(marks: unknown[] | null): RunProps {
  let props = defaultRunProps()
  if (marks === null) return props
  for (const m of marks) {
    const mark = asObject(m)
    if (!mark) continue
    const attrs = asObject(prop(mark, 'attrs')) ?? {}
    switch (str(mark, 'type')) {
      case 'bold':
        props = { ...props, bold: true }
        break
      case 'italic':
        props = { ...props, italic: true }
        break
      case 'underline':
        props = { ...props, underline: str(attrs, 'style') ?? 'single' }
        break
      case 'strike':
        props = { ...props, strike: str(attrs, 'style') ?? 'single' }
        break
      case 'subscript':
        props = { ...props, subscript: true }
        break
      case 'superscript':
        props = { ...props, superscript: true }
        break
      case 'shadow':
        props = { ...props, shadow: true }
        break
      case 'highlight':
        props = { ...props, highlight: str(attrs, 'color') ?? '#FFFF00' }
        break
      case 'textStyle':
        props = {
          ...props,
          fontSize: num(attrs, 'fontSize') ?? props.fontSize,
          color: str(attrs, 'color') ?? props.color,
          fontFamily: str(attrs, 'fontFamily') ?? props.fontFamily,
        }
        break
    }
  }
  return props
}
