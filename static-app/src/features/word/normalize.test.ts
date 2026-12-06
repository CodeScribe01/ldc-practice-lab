import { describe, expect, it } from 'vitest'
import raw from '../../../../content/papers/rssb-2026-official-sample-word-hi.json?raw'
import type { PmNode, WordState } from '../efficiency/contract.ts'
import { createEditorState, getWordState } from './editorState.ts'
import { normalizeColor, normalizeWordState } from './normalize.ts'

const doc = (JSON.parse(raw) as { document: WordState }).document

function blocks(d: PmNode) {
  return (d.content ?? []).map((n) => ({ type: n.type, blockId: n.attrs?.blockId ?? null }))
}

function text(n: PmNode): string {
  if (typeof n.text === 'string') return n.text
  return (n.content ?? []).map(text).join(n.type === 'tableCell' || n.type === 'tableRow' ? '|' : '')
}

function tableShape(d: PmNode) {
  const t = (d.content ?? []).find((n) => n.type === 'table')!
  return (t.content ?? []).map((row) => (row.content ?? []).map((cell) => (cell.content ?? []).map(text).join('\n')))
}

describe('round trip of the official sample document', () => {
  const out = getWordState(createEditorState(doc))

  it('keeps block ids, block order and text', () => {
    expect(blocks(out.doc)).toEqual(blocks(doc.doc))
    expect(blocks(out.doc).map((b) => b.blockId)).toEqual(['h1', 'p1', 'p2', 'p3', 'p4', 't1'])
    const paragraphs = (d: PmNode) => (d.content ?? []).filter((n) => n.type === 'paragraph').map(text)
    expect(paragraphs(out.doc)).toEqual(paragraphs(doc.doc))
  })

  it('keeps the table structure and cell text', () => {
    expect(tableShape(out.doc)).toEqual(tableShape(doc.doc))
    expect(tableShape(out.doc)).toHaveLength(5)
    expect(tableShape(out.doc)[0]).toHaveLength(4)
  })

  it('normalises default attributes', () => {
    const p1 = out.doc.content![1]
    expect(p1.attrs).toEqual({
      blockId: 'p1',
      align: 'justify',
      indentLeft: 0,
      indentRight: 0,
      firstLine: 0,
      lineSpacing: 1,
      spaceBefore: 0,
      spaceAfter: 0,
      shading: null,
    })
    const table = out.doc.content![5]
    expect(table.attrs).toEqual({ blockId: 't1', align: 'left', borderStyle: 'single', borderScope: 'all', borderColor: '#000000' })
    const cell = table.content![0].content![0]
    expect(cell.type).toBe('tableCell')
    expect(cell.attrs).toMatchObject({ background: null, vAlign: 'top', colspan: 1, rowspan: 1 })
    expect(cell.content![0].attrs).toMatchObject({ blockId: null, align: 'left' })
    expect(out.settings).toEqual({
      page: { size: 'A4', orientation: 'portrait', margins: { top: 72, bottom: 72, left: 72, right: 72 }, color: null, border: null },
      header: { text: '', align: 'left' },
      footer: { text: '', align: 'left' },
      pageNumber: null,
      defaults: { fontSize: 12, fontFamily: 'Mangal' },
    })
  })

  it('has only paragraph and table at the top level and no settings inside doc', () => {
    expect(out.doc.type).toBe('doc')
    expect(out.doc.attrs).toBeUndefined()
    expect(new Set(out.doc.content!.map((n) => n.type))).toEqual(new Set(['paragraph', 'table']))
  })

  it('is stable when loaded again', () => {
    const again = getWordState(createEditorState(out))
    expect(again).toEqual(out)
  })
})

describe('normalizeWordState', () => {
  it('fills missing settings and attributes, keeps blockIds and converts colours', () => {
    const n = normalizeWordState({
      doc: {
        type: 'doc',
        content: [
          { type: 'paragraph', attrs: { blockId: 'x1', textAlign: 'center', indentLeft: '28.35' }, content: [{ type: 'text', text: 'a', marks: [{ type: 'textStyle', attrs: { color: 'rgb(255, 0, 0)' } }, { type: 'highlight', attrs: { color: '#ff0' } }] }] },
          { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { background: '#92d050', vAlign: 'middle' }, content: [{ type: 'paragraph' }] }] }] },
        ],
      },
    })
    expect(n.settings.page.size).toBe('A4')
    expect(n.settings.defaults).toEqual({ fontSize: 12, fontFamily: 'Mangal' })
    const p = n.doc.content![0]
    expect(p.attrs).toMatchObject({ blockId: 'x1', align: 'center', indentLeft: 28.35 })
    expect(p.content![0].marks).toEqual([
      { type: 'textStyle', attrs: { fontSize: null, color: '#FF0000', fontFamily: null } },
      { type: 'highlight', attrs: { color: '#FFFF00' } },
    ])
    const cell = n.doc.content![1].content![0].content![0]
    expect(cell.attrs).toMatchObject({ background: '#92D050', vAlign: 'center' })
    expect(n.doc.content![1].attrs).toMatchObject({ blockId: null, borderStyle: 'single', borderScope: 'all', borderColor: '#000000' })
  })

  it('tolerates an empty state', () => {
    const n = normalizeWordState({})
    expect(n.doc.content).toHaveLength(1)
    expect(() => createEditorState(n)).not.toThrow()
  })

  it('keeps only one of subscript / superscript', () => {
    const n = normalizeWordState({ doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'superscript' }, { type: 'subscript' }] }] }] } })
    expect(n.doc.content![0].content![0].marks).toEqual([{ type: 'superscript' }])
  })

  it('normalises colours', () => {
    expect(normalizeColor('#c00000')).toBe('#C00000')
    expect(normalizeColor('rgb(0, 112, 192)')).toBe('#0070C0')
    expect(normalizeColor('#abc')).toBe('#AABBCC')
    expect(normalizeColor('transparent')).toBeNull()
    expect(normalizeColor('nonsense')).toBeNull()
  })
})
