/** Dialogs of the Excel simulator: Format Cells, Page Setup (incl. header/footer), sizes, zoom, functions, messages. */
import { useRef, useState, type ReactNode } from 'react'
import type { BorderLine, CellStyle, SheetState } from '../efficiency/contract.ts'
import type { CellValue } from '../../engines/formula/index.ts'
import { cx } from '../../ui/primitives.tsx'
import {
  FONT_FAMILIES,
  FUNCTION_INFO,
  PAPER_SIZES,
  STANDARD_COLORS,
  THEME_GRID,
  type FormatCellsResult,
  type FormatCellsTab,
  type PageSetupResult,
  type PageSetupTab,
} from './actions.ts'
import { FONT_SIZES, HF_CODES, type BorderEdges, type HFPart, type HFSection } from './commands.ts'
import { IconFontColor, IconPage } from './icons.tsx'
import { ColorPalette, DlgButton, DlgTabs, DropButton, ExcelDialog, Fieldset, dlgInput } from './parts.tsx'
import { buildNumFmt, deepEqual, fontStack, formatCellValue, parseNumFmt, PAGE_NUMBER_TOKEN } from './model.ts'

// ------------------------------------------------------------------------------------------ Format Cells

type Category = 'General' | 'Number' | 'Currency' | 'Percentage' | 'Text' | 'Custom'

function categoryOf(numFmt: string | undefined): Category {
  if (!numFmt || numFmt === 'General') return 'General'
  if (numFmt === '@') return 'Text'
  const p = parseNumFmt(numFmt)
  if (!p) return 'Custom'
  if (p.percent) return 'Percentage'
  if (p.prefix) return 'Currency'
  return 'Number'
}

const STYLE_KEYS = ['bold', 'italic', 'underline', 'strike', 'fontSize', 'fontColor', 'fontFamily', 'fill', 'sub', 'sup', 'hAlign', 'vAlign', 'indent', 'numFmt', 'wrap'] as const
const STYLE_DEFAULTS: Partial<Record<(typeof STYLE_KEYS)[number], unknown>> = { bold: false, italic: false, underline: 'none', strike: false, fontSize: 11, fontFamily: 'Calibri', sub: false, sup: false, hAlign: 'general', vAlign: 'bottom', indent: 0, numFmt: 'General', wrap: false }
const norm = (k: (typeof STYLE_KEYS)[number], v: unknown) => (v === undefined || v === null ? (STYLE_DEFAULTS[k] ?? null) : v)

const LINE_STYLES: Array<{ value: BorderLine; label: string; css: string }> = [
  { value: 'thin', label: 'Thin', css: '1px solid #000' },
  { value: 'dotted', label: 'Dotted', css: '1px dotted #000' },
  { value: 'dashed', label: 'Dashed', css: '1px dashed #000' },
  { value: 'medium', label: 'Medium', css: '2px solid #000' },
  { value: 'thick', label: 'Thick', css: '3px solid #000' },
  { value: 'double', label: 'Double', css: '3px double #000' },
]
const LINE_CSS = Object.fromEntries(LINE_STYLES.map((l) => [l.value, l.css])) as Record<BorderLine, string>

type Edge = keyof BorderEdges

function Swatches({ value, onPick }: { value: string | undefined; onPick: (hex: string) => void }) {
  return (
    <div>
      <div className="grid w-fit grid-cols-10 gap-[3px]">
        {[...THEME_GRID.flat(), ...STANDARD_COLORS].map((c, i) => (
          <button key={i} type="button" title={c.name} aria-label={c.name} onClick={() => onPick(c.hex)} className={cx('h-[15px] w-[15px] border', value === c.hex ? 'border-[#e48f1f] outline outline-[#e48f1f]' : 'border-[#d0d0d0]')} style={{ background: c.hex }} />
        ))}
      </div>
    </div>
  )
}

export function FormatCellsDialog({ style, sample, initialTab, multi, onOk, onCancel }: { style: CellStyle; sample: CellValue; initialTab: FormatCellsTab; multi: boolean; onOk: (r: FormatCellsResult) => void; onCancel: () => void }) {
  const [tab, setTab] = useState<FormatCellsTab>(initialTab)
  const [d, setD] = useState<CellStyle>({ ...style })
  const [edges, setEdges] = useState<BorderEdges>({})
  const [line, setLine] = useState<BorderLine>('thin')
  const set = (patch: Partial<CellStyle>) => setD((x) => ({ ...x, ...patch }))
  const category = categoryOf(d.numFmt)
  const fmt = parseNumFmt(d.numFmt)

  const ok = () => {
    const patch: Partial<CellStyle> = {}
    for (const k of STYLE_KEYS) {
      if (!deepEqual(norm(k, style[k]), norm(k, d[k]))) (patch as Record<string, unknown>)[k] = d[k]
    }
    onOk({ patch, borders: Object.keys(edges).length > 0 ? edges : null })
  }

  const setCategory = (c: Category) => {
    const formats: Record<Category, string> = { General: 'General', Number: '0.00', Currency: '₹#,##0.00', Percentage: '0.00%', Text: '@', Custom: d.numFmt ?? 'General' }
    set({ numFmt: formats[c] })
  }
  const setPlaces = (places: number) => {
    if (!fmt) return
    set({ numFmt: buildNumFmt({ ...fmt, places: Math.max(0, Math.min(10, Math.round(places) || 0)) }) })
  }

  const initialEdge = (e: Edge): BorderLine | null => {
    if (e === 'insideH' || e === 'insideV') return null
    return style.borders?.[e] ?? null
  }
  const shown = (e: Edge): BorderLine | null => (edges[e] !== undefined ? (edges[e] ?? null) : initialEdge(e))
  const toggleEdge = (e: Edge) => setEdges((x) => ({ ...x, [e]: shown(e) === line ? null : line }))
  const preset = (p: 'none' | 'outline' | 'inside') => {
    if (p === 'none') setEdges({ top: null, bottom: null, left: null, right: null, insideH: null, insideV: null })
    else if (p === 'outline') setEdges((x) => ({ ...x, top: line, bottom: line, left: line, right: line }))
    else setEdges((x) => ({ ...x, insideH: line, insideV: line }))
  }
  const edgeBtn = (e: Edge, label: string, glyph: ReactNode) => (
    <button type="button" title={label} aria-label={label} aria-pressed={Boolean(shown(e))} onClick={() => toggleEdge(e)} className={cx('flex h-6 w-6 items-center justify-center border text-[10px]', shown(e) ? 'border-[#217346] bg-[#cfe6d8]' : 'border-[#bbb] bg-white hover:bg-[#e3f1e8]')}>
      {glyph}
    </button>
  )

  const underline = d.underline ?? 'none'
  const fontStyle = d.bold && d.italic ? 'Bold Italic' : d.bold ? 'Bold' : d.italic ? 'Italic' : 'Regular'

  return (
    <ExcelDialog title="Format Cells" onOk={ok} onCancel={onCancel} width={560}>
      <DlgTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'number', label: 'Number' },
          { value: 'alignment', label: 'Alignment' },
          { value: 'font', label: 'Font' },
          { value: 'border', label: 'Border' },
          { value: 'fill', label: 'Fill' },
        ]}
      />
      <div className="min-h-[290px]">
        {tab === 'number' && (
          <div className="flex gap-3">
            <div>
              <div className="mb-1">Category:</div>
              <div role="listbox" aria-label="Category" className="h-[220px] w-[130px] overflow-auto border border-[#ababab]">
                {(['General', 'Number', 'Currency', 'Percentage', 'Text', 'Custom'] as Category[]).map((c) => (
                  <div key={c} role="option" aria-selected={category === c} onClick={() => setCategory(c)} className={cx('cursor-default px-1.5 py-[1px]', category === c ? 'bg-[#217346] text-white' : 'hover:bg-[#e3f1e8]')}>
                    {c}
                  </div>
                ))}
              </div>
            </div>
            <div className="flex-1">
              <Fieldset legend="Sample">
                <div className="h-5 truncate">{formatCellValue(sample, d.numFmt)}</div>
              </Fieldset>
              {fmt && (
                <label className="mb-2 flex items-center gap-2">
                  Decimal places:
                  <input type="number" min={0} max={10} className={cx(dlgInput, 'w-16')} value={fmt.places} onChange={(e) => setPlaces(Number(e.target.value))} />
                </label>
              )}
              {category === 'Number' && fmt && (
                <label className="mb-2 flex items-center gap-2">
                  <input type="checkbox" checked={fmt.group} onChange={(e) => set({ numFmt: buildNumFmt({ ...fmt, group: e.target.checked }) })} />
                  Use 1000 Separator (,)
                </label>
              )}
              {category === 'Currency' && fmt && (
                <label className="mb-2 flex items-center gap-2">
                  Symbol:
                  <select className={dlgInput} value={fmt.prefix} onChange={(e) => set({ numFmt: buildNumFmt({ ...fmt, prefix: e.target.value }) })}>
                    <option value="₹">₹ English (India)</option>
                    <option value="$">$ English (United States)</option>
                  </select>
                </label>
              )}
              {category === 'Custom' && (
                <label className="mb-2 flex flex-col gap-1">
                  Type:
                  <input className={dlgInput} value={d.numFmt ?? 'General'} onChange={(e) => set({ numFmt: e.target.value || 'General' })} />
                </label>
              )}
              <p className="text-[11.5px] text-[#555]">
                {category === 'General' && 'General format cells have no specific number format.'}
                {category === 'Number' && 'Number is used for general display of numbers.'}
                {category === 'Currency' && 'Currency formats are used for general monetary values.'}
                {category === 'Percentage' && 'Percentage formats multiply the cell value by 100 and display the result with a percent symbol.'}
                {category === 'Text' && 'Text format cells are treated as text even when a number is in the cell.'}
                {category === 'Custom' && 'Type the number format code.'}
              </p>
            </div>
          </div>
        )}

        {tab === 'alignment' && (
          <div>
            <Fieldset legend="Text alignment">
              <div className="flex flex-wrap items-end gap-4">
                <label className="flex flex-col gap-1">
                  Horizontal:
                  <select
                    className={cx(dlgInput, 'w-40')}
                    value={d.hAlign ?? 'general'}
                    onChange={(e) => {
                      const hAlign = e.target.value as NonNullable<CellStyle['hAlign']>
                      set({ hAlign, indent: hAlign === 'left' || hAlign === 'right' ? d.indent : undefined })
                    }}
                  >
                    <option value="general">General</option>
                    <option value="left">Left (Indent)</option>
                    <option value="center">Center</option>
                    <option value="right">Right (Indent)</option>
                    <option value="justify">Justify</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  Indent:
                  <input
                    type="number"
                    min={0}
                    max={15}
                    className={cx(dlgInput, 'w-16')}
                    value={d.indent ?? 0}
                    onChange={(e) => {
                      const indent = Math.max(0, Math.min(15, Math.round(Number(e.target.value)) || 0))
                      const h = d.hAlign ?? 'general'
                      set({ indent: indent || undefined, hAlign: indent > 0 && h !== 'left' && h !== 'right' ? 'left' : h })
                    }}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  Vertical:
                  <select className={cx(dlgInput, 'w-32')} value={d.vAlign ?? 'bottom'} onChange={(e) => set({ vAlign: e.target.value as NonNullable<CellStyle['vAlign']> })}>
                    <option value="top">Top</option>
                    <option value="center">Center</option>
                    <option value="bottom">Bottom</option>
                  </select>
                </label>
              </div>
            </Fieldset>
            <Fieldset legend="Text control">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={Boolean(d.wrap)} onChange={(e) => set({ wrap: e.target.checked })} />
                Wrap text
              </label>
              <label className="flex items-center gap-2 text-[#999]">
                <input type="checkbox" disabled />
                Shrink to fit
              </label>
              <label className="flex items-center gap-2 text-[#999]" title="Merging is not used in this test">
                <input type="checkbox" disabled />
                Merge cells
              </label>
            </Fieldset>
          </div>
        )}

        {tab === 'font' && (
          <div>
            <div className="flex gap-3">
              <label className="flex flex-1 flex-col gap-1">
                Font:
                <select size={6} aria-label="Font" className="border border-[#ababab] text-[12px]" value={d.fontFamily ?? 'Calibri'} onChange={(e) => set({ fontFamily: e.target.value })}>
                  {FONT_FAMILIES.map((f) => (
                    <option key={f} value={f} style={{ fontFamily: fontStack(f) }}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex w-28 flex-col gap-1">
                Font style:
                <select
                  size={6}
                  aria-label="Font style"
                  className="border border-[#ababab] text-[12px]"
                  value={fontStyle}
                  onChange={(e) => set({ bold: e.target.value.includes('Bold') || undefined, italic: e.target.value.includes('Italic') || undefined })}
                >
                  {['Regular', 'Italic', 'Bold', 'Bold Italic'].map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
              <label className="flex w-20 flex-col gap-1">
                Size:
                <select size={6} aria-label="Size" className="border border-[#ababab] text-[12px]" value={String(d.fontSize ?? 11)} onChange={(e) => set({ fontSize: Number(e.target.value) })}>
                  {[...new Set([...FONT_SIZES, d.fontSize ?? 11])].sort((a, b) => a - b).map((n) => (
                    <option key={n} value={String(n)}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-2 flex items-end gap-4">
              <label className="flex flex-col gap-1">
                Underline:
                <select aria-label="Underline" className={cx(dlgInput, 'w-40')} value={underline} onChange={(e) => set({ underline: e.target.value as NonNullable<CellStyle['underline']> })}>
                  <option value="none">None</option>
                  <option value="single">Single</option>
                  <option value="double">Double</option>
                  <option value="singleAccounting">Single Accounting</option>
                  <option value="doubleAccounting">Double Accounting</option>
                </select>
              </label>
              <div className="flex flex-col gap-1">
                Color:
                <DropButton title="Font color" ariaLabel="Font color" icon={<IconFontColor color={d.fontColor ?? '#000000'} />} label={d.fontColor ?? 'Automatic'} className="border !border-[#ababab]" menu={(close) => <ColorPalette autoLabel="Automatic" onPick={(hex) => { set({ fontColor: hex }); close() }} />} />
              </div>
            </div>
            <div className="mt-2 flex gap-3">
              <Fieldset legend="Effects" className="w-44">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={Boolean(d.strike)} onChange={(e) => set({ strike: e.target.checked })} />
                  Strikethrough
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={Boolean(d.sup)} onChange={(e) => set({ sup: e.target.checked, sub: e.target.checked ? false : d.sub })} />
                  Superscript
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={Boolean(d.sub)} onChange={(e) => set({ sub: e.target.checked, sup: e.target.checked ? false : d.sup })} />
                  Subscript
                </label>
              </Fieldset>
              <Fieldset legend="Preview" className="flex-1">
                <div className="flex h-[60px] items-center justify-center bg-white">
                  <span
                    style={{
                      fontFamily: fontStack(d.fontFamily),
                      fontSize: Math.min(28, ((d.fontSize ?? 11) * 4) / 3),
                      fontWeight: d.bold ? 700 : 400,
                      fontStyle: d.italic ? 'italic' : 'normal',
                      color: d.fontColor ?? '#000',
                      textDecorationLine: [underline !== 'none' ? 'underline' : '', d.strike ? 'line-through' : ''].join(' ').trim() || undefined,
                      textDecorationStyle: underline.startsWith('double') ? 'double' : undefined,
                      verticalAlign: d.sup ? 'super' : d.sub ? 'sub' : undefined,
                    }}
                  >
                    AaBbCcYyZz
                  </span>
                </div>
              </Fieldset>
            </div>
          </div>
        )}

        {tab === 'border' && (
          <div className="flex gap-4">
            <Fieldset legend="Line" className="w-40">
              <div className="mb-1">Style:</div>
              <div role="listbox" aria-label="Line style" className="border border-[#ababab] p-1">
                {LINE_STYLES.map((l) => (
                  <div key={l.value} role="option" aria-selected={line === l.value} title={l.label} onClick={() => setLine(l.value)} className={cx('flex h-5 cursor-default items-center px-1', line === l.value && 'outline outline-[#217346]')}>
                    <div className="w-full" style={{ borderTop: l.css }} />
                  </div>
                ))}
              </div>
              <div className="mt-2 mb-1">Color:</div>
              <select disabled className={cx(dlgInput, 'w-full')} title="Borders are drawn in the automatic colour">
                <option>Automatic</option>
              </select>
            </Fieldset>
            <div className="flex-1">
              <Fieldset legend="Presets">
                <div className="flex gap-5">
                  {(
                    [
                      ['none', 'None'],
                      ['outline', 'Outline'],
                      ['inside', 'Inside'],
                    ] as const
                  ).map(([p, label]) => (
                    <button key={p} type="button" onClick={() => preset(p)} disabled={p === 'inside' && !multi} className="flex flex-col items-center gap-1 disabled:opacity-40">
                      <span className="flex h-9 w-9 items-center justify-center border border-[#bbb] bg-white hover:bg-[#e3f1e8]">
                        <span className="h-6 w-6" style={{ border: p === 'outline' ? '2px solid #333' : '1px dotted #bbb', background: p === 'inside' ? 'linear-gradient(#333,#333) center/100% 2px no-repeat, linear-gradient(#333,#333) center/2px 100% no-repeat' : undefined }} />
                      </span>
                      {label}
                    </button>
                  ))}
                </div>
              </Fieldset>
              <Fieldset legend="Border">
                <div className="flex gap-2">
                  <div className="flex flex-col justify-between gap-1">
                    {edgeBtn('top', 'Top border', '▔')}
                    {edgeBtn('insideH', 'Inside horizontal border', '─')}
                    {edgeBtn('bottom', 'Bottom border', '▁')}
                  </div>
                  <div className="relative h-[100px] flex-1 bg-white" aria-label="Border preview">
                    <div className="absolute inset-3 border border-dotted border-[#ccc]" />
                    {(['top', 'bottom', 'left', 'right'] as const).map((e) => {
                      const l = shown(e)
                      if (!l) return null
                      const pos = e === 'top' ? { top: 12, left: 12, right: 12 } : e === 'bottom' ? { bottom: 12, left: 12, right: 12 } : e === 'left' ? { left: 12, top: 12, bottom: 12 } : { right: 12, top: 12, bottom: 12 }
                      return <div key={e} className="absolute" style={{ ...pos, [e === 'top' || e === 'bottom' ? 'borderTop' : 'borderLeft']: LINE_CSS[l] }} />
                    })}
                    {shown('insideH') && multi && <div className="absolute right-3 left-3" style={{ top: '50%', borderTop: LINE_CSS[shown('insideH') as BorderLine] }} />}
                    {shown('insideV') && multi && <div className="absolute top-3 bottom-3" style={{ left: '50%', borderLeft: LINE_CSS[shown('insideV') as BorderLine] }} />}
                    <span className="absolute inset-0 flex items-center justify-center text-[11px] text-[#999]">Text</span>
                  </div>
                </div>
                <div className="mt-1 flex justify-center gap-6 pl-8">
                  {edgeBtn('left', 'Left border', '▏')}
                  {edgeBtn('insideV', 'Inside vertical border', '│')}
                  {edgeBtn('right', 'Right border', '▕')}
                </div>
              </Fieldset>
              <p className="text-[11px] text-[#555]">Click a preset, the preview buttons or the edge buttons to apply borders.</p>
            </div>
          </div>
        )}

        {tab === 'fill' && (
          <div className="flex gap-4">
            <div>
              <div className="mb-1">Background Color:</div>
              <button type="button" onClick={() => set({ fill: undefined })} className={cx('mb-2 w-full border px-2 py-1 text-left', !d.fill ? 'border-[#217346] bg-[#e3f1e8]' : 'border-[#bbb] bg-white')}>
                No Color
              </button>
              <Swatches value={d.fill} onPick={(hex) => set({ fill: hex })} />
            </div>
            <Fieldset legend="Sample" className="h-20 flex-1">
              <div className="h-12 border border-[#ccc]" style={{ background: d.fill ?? '#fff' }} />
            </Fieldset>
          </div>
        )}
      </div>
    </ExcelDialog>
  )
}

// ------------------------------------------------------------------------------------------ Page Setup

const HF_PRESETS = [
  { label: '(none)', value: '' },
  { label: 'Page 1', value: `Page ${PAGE_NUMBER_TOKEN}` },
  { label: 'Page 1 of ?', value: `Page ${PAGE_NUMBER_TOKEN} of &[Pages]` },
  { label: 'Sheet1', value: '&[Tab]' },
]

export function PageSetupDialog({ sheet, initialTab, onOk, onCancel }: { sheet: SheetState; initialTab: PageSetupTab; onOk: (r: PageSetupResult) => void; onCancel: () => void }) {
  const [tab, setTab] = useState<PageSetupTab>(initialTab)
  const [orientation, setOrientation] = useState(sheet.page.orientation)
  const [size, setSize] = useState(sheet.page.size)
  const [margins, setMargins] = useState(() => Object.fromEntries(Object.entries(sheet.page.margins).map(([k, v]) => [k, String(v)])) as Record<keyof SheetState['page']['margins'], string>)
  const [texts, setTexts] = useState<PageSetupResult['texts']>({ header: { ...sheet.page.header }, footer: { ...sheet.page.footer } })
  const lastField = useRef<{ part: HFPart; section: HFSection; el: HTMLInputElement } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const ok = () => {
    const m = {} as PageSetupResult['margins']
    for (const [k, v] of Object.entries(margins) as [keyof PageSetupResult['margins'], string][]) {
      const n = Number(v)
      if (v.trim() === '' || !Number.isFinite(n) || n < 0 || n > 20) {
        setTab('margins')
        setError(`The ${k} margin must be a number between 0 and 20 inches.`)
        return
      }
      m[k] = n
    }
    onOk({ orientation, size, margins: m, texts })
  }

  const insertCode = (code: string) => {
    const f = lastField.current ?? { part: 'header' as const, section: 'center' as const, el: null as unknown as HTMLInputElement }
    const current = texts[f.part][f.section]
    const at = f.el?.selectionStart ?? current.length
    const end = f.el?.selectionEnd ?? at
    const next = current.slice(0, at) + code + current.slice(end)
    setTexts((t) => ({ ...t, [f.part]: { ...t[f.part], [f.section]: next } }))
    requestAnimationFrame(() => {
      if (f.el) {
        f.el.focus()
        f.el.setSelectionRange(at + code.length, at + code.length)
      }
    })
  }

  const marginField = (k: keyof SheetState['page']['margins'], label: string) => (
    <label className="flex flex-col items-center gap-1">
      {label}
      <input type="number" step={0.25} min={0} aria-label={`${label} margin`} className={cx(dlgInput, 'w-20 text-right')} value={margins[k]} onChange={(e) => setMargins((m) => ({ ...m, [k]: e.target.value }))} />
    </label>
  )

  const hfBlock = (part: HFPart) => (
    <Fieldset legend={part === 'header' ? 'Header' : 'Footer'}>
      <label className="mb-1 flex items-center gap-2">
        Preset:
        <select
          aria-label={`${part} preset`}
          className={cx(dlgInput, 'w-48')}
          value=""
          onChange={(e) => {
            const v = e.target.value
            if (v === '__none') setTexts((t) => ({ ...t, [part]: { left: '', center: '', right: '' } }))
            else setTexts((t) => ({ ...t, [part]: { left: '', center: v, right: '' } }))
          }}
        >
          <option value="" disabled>
            Choose a built-in {part}…
          </option>
          {HF_PRESETS.map((p) => (
            <option key={p.label} value={p.value || '__none'}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-3 gap-2">
        {(['left', 'center', 'right'] as const).map((section) => (
          <label key={section} className="flex flex-col gap-1">
            {section === 'left' ? 'Left section:' : section === 'center' ? 'Center section:' : 'Right section:'}
            <input
              aria-label={`${part} ${section} section`}
              className={dlgInput}
              value={texts[part][section]}
              onFocus={(e) => (lastField.current = { part, section, el: e.currentTarget })}
              onSelect={(e) => (lastField.current = { part, section, el: e.currentTarget })}
              onChange={(e) => {
                const v = e.target.value
                setTexts((t) => ({ ...t, [part]: { ...t[part], [section]: v } }))
              }}
            />
          </label>
        ))}
      </div>
    </Fieldset>
  )

  return (
    <ExcelDialog title="Page Setup" onOk={ok} onCancel={onCancel} width={540}>
      <DlgTabs
        value={tab}
        onChange={(t) => {
          setTab(t)
          setError(null)
        }}
        items={[
          { value: 'page', label: 'Page' },
          { value: 'margins', label: 'Margins' },
          { value: 'headerFooter', label: 'Header/Footer' },
        ]}
      />
      <div className="min-h-[260px]">
        {tab === 'page' && (
          <div>
            <Fieldset legend="Orientation">
              <div className="flex gap-8">
                {(['portrait', 'landscape'] as const).map((o) => (
                  <label key={o} className="flex items-center gap-2">
                    <IconPage kind={o} size={28} />
                    <input type="radio" name="orientation" checked={orientation === o} onChange={() => setOrientation(o)} />
                    {o === 'portrait' ? 'Portrait' : 'Landscape'}
                  </label>
                ))}
              </div>
            </Fieldset>
            <label className="flex items-center gap-2">
              Paper size:
              <select className={cx(dlgInput, 'w-56')} value={size} onChange={(e) => setSize(e.target.value)}>
                {PAPER_SIZES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label} ({p.detail})
                  </option>
                ))}
                {!PAPER_SIZES.some((p) => p.value === size) && <option value={size}>{size}</option>}
              </select>
            </label>
          </div>
        )}
        {tab === 'margins' && (
          <div className="flex flex-col items-center gap-3 pt-2">
            <div className="flex gap-10">
              {marginField('top', 'Top:')}
              {marginField('header', 'Header:')}
            </div>
            <div className="flex items-center gap-6">
              {marginField('left', 'Left:')}
              <div className="flex h-[110px] w-[84px] items-center justify-center border border-[#999] bg-white">
                <div className="h-[80px] w-[56px] border border-dashed border-[#5b9bd5]" />
              </div>
              {marginField('right', 'Right:')}
            </div>
            <div className="flex gap-10">
              {marginField('bottom', 'Bottom:')}
              {marginField('footer', 'Footer:')}
            </div>
            <p className="text-[11px] text-[#555]">All margins are in inches.</p>
          </div>
        )}
        {tab === 'headerFooter' && (
          <div>
            {hfBlock('header')}
            {hfBlock('footer')}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11.5px] text-[#555]">Insert into the selected section:</span>
              {HF_CODES.map((c) => (
                <DlgButton key={c.code} onClick={() => insertCode(c.code)}>
                  {c.label}
                </DlgButton>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-[#555]">
              The page number appears as <code>{PAGE_NUMBER_TOKEN}</code>.
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-2 text-[12px] text-[#c00000]">
            {error}
          </p>
        )}
      </div>
    </ExcelDialog>
  )
}

// ------------------------------------------------------------------------------------------ small dialogs

export function SizeDialog({ title, label, initial, max, onOk, onCancel }: { title: string; label: string; initial: number; max: number; onOk: (n: number) => void; onCancel: () => void }) {
  const [text, setText] = useState(String(initial))
  const [error, setError] = useState<string | null>(null)
  const ok = () => {
    const n = Number(text)
    if (text.trim() === '' || !Number.isFinite(n) || n < 0 || n > max) {
      setError(`${label.replace(':', '')} must be between 0 and ${max}.`)
      return
    }
    onOk(n)
  }
  return (
    <ExcelDialog title={title} onOk={ok} onCancel={onCancel} width={260}>
      <label className="flex items-center gap-2 py-2">
        {label}
        <input type="text" inputMode="decimal" aria-label={label.replace(':', '')} className={cx(dlgInput, 'w-24')} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {error && (
        <p role="alert" className="text-[11.5px] text-[#c00000]">
          {error}
        </p>
      )}
    </ExcelDialog>
  )
}

export function ZoomDialog({ zoom, onOk, onCancel }: { zoom: number; onOk: (z: number) => void; onCancel: () => void }) {
  const presets = [200, 100, 75, 50, 25]
  const [choice, setChoice] = useState<number | 'custom'>(presets.includes(zoom) ? zoom : 'custom')
  const [custom, setCustom] = useState(String(zoom))
  const [error, setError] = useState<string | null>(null)
  const ok = () => {
    const z = choice === 'custom' ? Number(custom) : choice
    if (!Number.isFinite(z) || z < 10 || z > 400) {
      setError('Enter a number between 10 and 400.')
      return
    }
    onOk(Math.round(z))
  }
  return (
    <ExcelDialog title="Zoom" onOk={ok} onCancel={onCancel} width={230}>
      <Fieldset legend="Magnification">
        {presets.map((p) => (
          <label key={p} className="flex items-center gap-2 py-[1px]">
            <input type="radio" name="zoom" checked={choice === p} onChange={() => setChoice(p)} />
            {p}%
          </label>
        ))}
        <label className="flex items-center gap-2 py-[1px] text-[#999]">
          <input type="radio" name="zoom" disabled />
          Fit selection
        </label>
        <label className="flex items-center gap-2 py-[1px]">
          <input type="radio" name="zoom" checked={choice === 'custom'} onChange={() => setChoice('custom')} />
          Custom:
          <input
            aria-label="Custom zoom"
            className={cx(dlgInput, 'w-14')}
            value={custom}
            onFocus={() => setChoice('custom')}
            onChange={(e) => {
              setChoice('custom')
              setCustom(e.target.value)
            }}
          />
          %
        </label>
      </Fieldset>
      {error && (
        <p role="alert" className="text-[11.5px] text-[#c00000]">
          {error}
        </p>
      )}
    </ExcelDialog>
  )
}

export function InsertFunctionDialog({ onOk, onCancel }: { onOk: (name: string) => void; onCancel: () => void }) {
  const [category, setCategory] = useState('Most Recently Used')
  const [query, setQuery] = useState('')
  const recent = ['SUM', 'AVERAGE', 'MAX', 'MIN', 'ROUND', 'UPPER', 'LOWER', 'PROPER', 'IF', 'COUNT']
  const list = FUNCTION_INFO.filter((f) => {
    if (query.trim()) return f.name.includes(query.trim().toUpperCase()) || f.text.toLowerCase().includes(query.trim().toLowerCase())
    if (category === 'Most Recently Used') return recent.includes(f.name)
    return category === 'All' || f.category === category
  }).sort((a, b) => (category === 'Most Recently Used' && !query ? recent.indexOf(a.name) - recent.indexOf(b.name) : a.name.localeCompare(b.name)))
  const [selected, setSelected] = useState('SUM')
  const info = FUNCTION_INFO.find((f) => f.name === selected)
  return (
    <ExcelDialog title="Insert Function" onOk={() => onOk(selected)} onCancel={onCancel} width={440}>
      <label className="mb-2 flex flex-col gap-1">
        Search for a function:
        <input className={dlgInput} placeholder="Type a short description or a name" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <label className="mb-2 flex items-center gap-2">
        Or select a category:
        <select className={cx(dlgInput, 'w-48')} value={category} onChange={(e) => setCategory(e.target.value)}>
          {['Most Recently Used', 'All', 'Math & Trig', 'Statistical', 'Text', 'Logical'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <div className="mb-1">Select a function:</div>
      <div role="listbox" aria-label="Functions" className="h-[150px] overflow-auto border border-[#ababab]">
        {list.map((f) => (
          <div key={f.name} role="option" aria-selected={selected === f.name} onClick={() => setSelected(f.name)} onDoubleClick={() => onOk(f.name)} className={cx('cursor-default px-1.5 py-[1px]', selected === f.name ? 'bg-[#217346] text-white' : 'hover:bg-[#e3f1e8]')}>
            {f.name}
          </div>
        ))}
      </div>
      {info && (
        <div className="mt-2 min-h-[44px]">
          <div className="font-semibold">{info.syntax}</div>
          <div className="text-[#444]">{info.text}</div>
        </div>
      )}
    </ExcelDialog>
  )
}

export function MessageBox({ title = 'Excel', text, detail, onClose }: { title?: string; text: string; detail?: string; onClose: () => void }) {
  return (
    <ExcelDialog title={title} onOk={onClose} onCancel={onClose} width={400} noCancel>
      <div className="flex gap-3 py-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#c00000] text-[18px] font-bold text-white" aria-hidden="true">
          !
        </span>
        <div>
          <p className="text-[13px]">{text}</p>
          {detail && <p className="mt-2 text-[11.5px] whitespace-pre-line text-[#444]">{detail}</p>}
        </div>
      </div>
    </ExcelDialog>
  )
}
