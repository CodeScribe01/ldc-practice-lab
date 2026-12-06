/** Office-style dialogs: Font, Paragraph, Find and Replace, Header/Footer, Page Borders, Page Setup, Table Properties. */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import type { EditorState } from '@tiptap/pm/state'
import type { Align, BorderStyle, WordSettings } from '../efficiency/contract.ts'
import { cx } from '../../ui/primitives.tsx'
import {
  alignAction,
  fontColorAction,
  fontFamilyAction,
  fontSizeAction,
  headerFooterAction,
  marginsAction,
  orientationAction,
  pageBorderAction,
  pageSizeAction,
  paragraphAction,
  setToggleAction,
  strikeAction,
  tableAlignAction,
  cellVAlignAction,
  underlineAction,
  type WordAction,
} from './actions.ts'
import { colorName, FONT_FAMILIES } from './colors.ts'
import { ColorPalette, Popover, UnitSpin } from './controls.tsx'
import { keepFocus } from './dom.ts'
import type { SelectionFormat } from './format.ts'
import { HindiInput, HindiToggle } from './HindiInput.tsx'
import { Caret } from './icons.tsx'
import { pageBorderCss } from './pageStyle.ts'
import { cssFontFamily, underlineCss, type VAlign } from './schema.ts'
import { FONT_SIZES, PAGE_SIZES, clampFontSize, cmToPt, formatNumber, ptToCm } from './units.ts'

// ------------------------------------------------------------------------------------------ Base dialog

export function Dialog({
  title,
  onClose,
  onOk,
  children,
  footer,
  width,
}: {
  title: string
  onClose: () => void
  /** Default action (OK button and Enter in a field). */
  onOk?: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const okRef = useRef(onOk)
  useEffect(() => {
    okRef.current = onOk
  })
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[data-autofocus], .wd-dlg-body input:not([type=checkbox]):not([type=color]), .wd-dlg-body select, .wd-dlg-foot .is-default')
    el?.focus()
  }, [])
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    } else if (e.key === 'Enter' && !e.defaultPrevented) {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'SELECT') {
        e.preventDefault()
        // Let spin boxes / fields commit their value first.
        setTimeout(() => okRef.current?.(), 0)
      }
    }
  }
  return (
    <div className="wd-overlay">
      <div ref={ref} className="wd-dlg" role="dialog" aria-modal="true" aria-label={title} style={{ width }} onKeyDown={onKeyDown}>
        <div className="wd-dlg-title">
          <span>{title}</span>
          <button type="button" aria-label="Close" title="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="wd-dlg-body">{children}</div>
        <div className="wd-dlg-foot">
          {footer ?? (
            <>
              <button type="button" className="wd-dbtn is-default" onClick={onOk}>
                OK
              </button>
              <button type="button" className="wd-dbtn" onClick={onClose}>
                Cancel
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Section({ children }: { children: ReactNode }) {
  return <div className="wd-sec">{children}</div>
}

/** Tracks the values of a form and which fields the user changed. */
function useForm<T extends object>(initial: T) {
  const [values, setValues] = useState(initial)
  const [touched, setTouched] = useState<Set<keyof T>>(() => new Set())
  const set = <K extends keyof T>(k: K, v: T[K]) => {
    setValues((s) => ({ ...s, [k]: v }))
    setTouched((t) => new Set(t).add(k))
  }
  return { values, set, touched }
}

function ColorButton({ value, onPick, none, label }: { value: string | null; onPick: (c: string | null) => void; none: string; label: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const open = anchor !== null
  return (
    <>
      <button
        type="button"
        className="wd-in"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 130 }}
        aria-label={label}
        aria-expanded={open}
        onMouseDown={keepFocus}
        onClick={(e) => {
          const el = e.currentTarget
          setAnchor((a) => (a ? null : el))
        }}
      >
        <span style={{ width: 28, height: 12, border: '1px solid #999', background: value ?? (none === 'Automatic' ? '#000' : '#fff') }} />
        <span style={{ flex: 1, textAlign: 'left' }}>{value ? colorName(value) : none}</span>
        <Caret />
      </button>
      {open && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)}>
          <ColorPalette
            value={value}
            none={none}
            onPick={(c) => {
              setAnchor(null)
              onPick(c)
            }}
          />
        </Popover>
      )}
    </>
  )
}

function ListPick<T extends string | number>({ items, value, onPick, render, label, style }: { items: T[]; value: T | null; onPick: (v: T) => void; render?: (v: T) => ReactNode; label: string; style?: CSSProperties }) {
  return (
    <div className="wd-list" role="listbox" aria-label={label} style={style}>
      {items.map((it) => (
        <button key={String(it)} type="button" role="option" aria-selected={it === value} className={cx(it === value && 'is-on')} onClick={() => onPick(it)}>
          {render ? render(it) : it}
        </button>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ Font

const UNDERLINE_CHOICES: Array<{ v: string; label: string }> = [
  { v: 'none', label: '(none)' },
  { v: 'words', label: 'Words only' },
  { v: 'single', label: 'Single' },
  { v: 'double', label: 'Double' },
  { v: 'thick', label: 'Thick' },
  { v: 'dotted', label: 'Dotted' },
  { v: 'dash', label: 'Dashed' },
  { v: 'wave', label: 'Wave' },
]

type FontStyle = 'Regular' | 'Italic' | 'Bold' | 'Bold Italic'
const FONT_STYLES: FontStyle[] = ['Regular', 'Italic', 'Bold', 'Bold Italic']

export function FontDialog({ state, fmt, onClose, onApply }: { state: EditorState; fmt: SelectionFormat; onClose: () => void; onApply: (a: WordAction[]) => void }) {
  const initialStyle: FontStyle = fmt.bold && fmt.italic ? 'Bold Italic' : fmt.bold ? 'Bold' : fmt.italic ? 'Italic' : 'Regular'
  const { values: v, set, touched } = useForm({
    family: fmt.fontFamily ?? '',
    style: initialStyle,
    size: fmt.fontSize === null ? '' : formatNumber(fmt.fontSize),
    color: fmt.color,
    underline: fmt.underline && fmt.underline !== 'mixed' ? fmt.underline : 'none',
    strike: fmt.strike === 'single',
    dstrike: fmt.strike === 'double',
    superscript: fmt.superscript,
    subscript: fmt.subscript,
    shadow: fmt.shadow,
  })
  const ok = () => {
    const acts: WordAction[] = []
    if (touched.has('family') && v.family.trim()) acts.push(fontFamilyAction(v.family.trim()))
    if (touched.has('style')) {
      const b = v.style.includes('Bold')
      const i = v.style.includes('Italic')
      if (b !== fmt.bold || touched.has('style')) acts.push(setToggleAction('bold', b))
      if (i !== fmt.italic || touched.has('style')) acts.push(setToggleAction('italic', i))
    }
    if (touched.has('size')) {
      const n = clampFontSize(Number(v.size))
      if (n !== null) acts.push(fontSizeAction(state, n))
    }
    if (touched.has('color')) acts.push(fontColorAction(v.color))
    if (touched.has('underline')) acts.push(underlineAction(v.underline === 'none' ? null : v.underline))
    if (touched.has('strike') || touched.has('dstrike')) acts.push(strikeAction(v.dstrike ? 'double' : v.strike ? 'single' : null))
    if (touched.has('superscript') || touched.has('subscript')) {
      if (v.superscript) acts.push(setToggleAction('superscript', true))
      else if (v.subscript) acts.push(setToggleAction('subscript', true))
      else {
        if (touched.has('superscript')) acts.push(setToggleAction('superscript', false))
        if (touched.has('subscript')) acts.push(setToggleAction('subscript', false))
      }
    }
    if (touched.has('shadow')) acts.push(setToggleAction('shadow', v.shadow))
    onApply(acts)
  }
  const size = clampFontSize(Number(v.size))
  const preview: CSSProperties = {
    fontFamily: cssFontFamily(v.family || 'Mangal'),
    fontSize: `${Math.min(size ?? 12, 28)}pt`,
    fontWeight: v.style.includes('Bold') ? 700 : 400,
    fontStyle: v.style.includes('Italic') ? 'italic' : 'normal',
    color: v.color ?? '#000',
    textShadow: v.shadow ? '0.06em 0.06em 0.08em rgba(0,0,0,0.5)' : undefined,
    verticalAlign: v.superscript ? 'super' : v.subscript ? 'sub' : undefined,
  }
  const lines: string[] = []
  if (v.underline !== 'none') lines.push('underline')
  if (v.strike || v.dstrike) lines.push('line-through')
  const deco = v.underline !== 'none' ? underlineCss(v.underline) : ''
  return (
    <Dialog title="Font" onClose={onClose} onOk={ok} width={470}>
      <div className="wd-dtabs" role="tablist">
        <button type="button" className="is-on" role="tab" aria-selected="true">
          Font
        </button>
        <button type="button" role="tab" disabled>
          Advanced
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1.1fr 0.7fr', gap: 10 }}>
        <div>
          <label htmlFor="wd-font-name">Font:</label>
          <input id="wd-font-name" className="wd-in" style={{ width: '100%' }} value={v.family} onChange={(e) => set('family', e.target.value)} />
          <ListPick label="Font list" items={FONT_FAMILIES} value={v.family} onPick={(f) => set('family', f)} render={(f) => <span style={{ fontFamily: cssFontFamily(f) }}>{f}</span>} />
        </div>
        <div>
          <label htmlFor="wd-font-style">Font style:</label>
          <input id="wd-font-style" className="wd-in" style={{ width: '100%' }} value={v.style} readOnly />
          <ListPick label="Font style list" items={FONT_STYLES} value={v.style} onPick={(s) => set('style', s)} />
        </div>
        <div>
          <label htmlFor="wd-font-size">Size:</label>
          <input id="wd-font-size" className="wd-in" style={{ width: '100%' }} value={v.size} onChange={(e) => set('size', e.target.value)} />
          <ListPick label="Size list" items={FONT_SIZES.map(String)} value={v.size} onPick={(s) => set('size', s)} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 16, marginTop: 10 }}>
        <div>
          <div>Font color:</div>
          <ColorButton label="Font color" value={v.color} none="Automatic" onPick={(c) => set('color', c)} />
        </div>
        <div>
          <label htmlFor="wd-ul">Underline style:</label>
          <div>
            <select id="wd-ul" className="wd-sel" style={{ minWidth: 130 }} value={v.underline} onChange={(e) => set('underline', e.target.value)}>
              {UNDERLINE_CHOICES.map((u) => (
                <option key={u.v} value={u.v}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
      <Section>Effects</Section>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
        <label className="wd-check">
          <input type="checkbox" checked={v.strike} onChange={(e) => (set('strike', e.target.checked), e.target.checked && set('dstrike', false))} /> Strikethrough
        </label>
        <label className="wd-check">
          <input type="checkbox" checked={v.shadow} onChange={(e) => set('shadow', e.target.checked)} /> Shadow
        </label>
        <label className="wd-check">
          <input type="checkbox" checked={v.dstrike} onChange={(e) => (set('dstrike', e.target.checked), e.target.checked && set('strike', false))} /> Double strikethrough
        </label>
        <span />
        <label className="wd-check">
          <input type="checkbox" checked={v.superscript} onChange={(e) => (set('superscript', e.target.checked), e.target.checked && set('subscript', false))} /> Superscript
        </label>
        <span />
        <label className="wd-check">
          <input type="checkbox" checked={v.subscript} onChange={(e) => (set('subscript', e.target.checked), e.target.checked && set('superscript', false))} /> Subscript
        </label>
      </div>
      <Section>Preview</Section>
      <div className="wd-preview" aria-label="Preview">
        <span style={{ ...preview, textDecorationLine: lines.join(' ') || undefined }}>
          <span style={Object.fromEntries(deco.split(';').filter(Boolean).map((d) => d.split(':')).map(([k, val]) => [k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), val]))}>
            {v.dstrike ? <span style={{ textDecoration: 'line-through double' }}>हिन्दी AaBbCc</span> : 'हिन्दी AaBbCc'}
          </span>
        </span>
      </div>
    </Dialog>
  )
}

// ------------------------------------------------------------------------------------------ Paragraph

type Special = 'none' | 'first' | 'hanging'
type Spacing = 'single' | 'onehalf' | 'double' | 'multiple'

function spacingKind(v: number): Spacing {
  if (Math.abs(v - 1) < 1e-6) return 'single'
  if (Math.abs(v - 1.5) < 1e-6) return 'onehalf'
  if (Math.abs(v - 2) < 1e-6) return 'double'
  return 'multiple'
}

export function ParagraphDialog({ fmt, onClose, onApply }: { fmt: SelectionFormat; onClose: () => void; onApply: (a: WordAction[]) => void }) {
  const p = fmt.para
  const { values: v, set, touched } = useForm({
    align: (fmt.align ?? p.align) as Align,
    left: ptToCm(p.indentLeft),
    right: ptToCm(p.indentRight),
    special: (p.firstLine > 0 ? 'first' : p.firstLine < 0 ? 'hanging' : 'none') as Special,
    by: ptToCm(Math.abs(p.firstLine)),
    before: p.spaceBefore,
    after: p.spaceAfter,
    spacing: spacingKind(p.lineSpacing),
    at: p.lineSpacing,
  })
  const ok = () => {
    const acts: WordAction[] = []
    if (touched.has('align')) acts.push(alignAction(v.align))
    if (touched.has('left')) acts.push(paragraphAction('indentLeft', cmToPt(v.left)))
    if (touched.has('right')) acts.push(paragraphAction('indentRight', cmToPt(v.right)))
    if (touched.has('special') || touched.has('by')) {
      const by = cmToPt(v.by)
      acts.push(paragraphAction('firstLine', v.special === 'first' ? by : v.special === 'hanging' ? -by : 0))
    }
    if (touched.has('before')) acts.push(paragraphAction('spaceBefore', v.before))
    if (touched.has('after')) acts.push(paragraphAction('spaceAfter', v.after))
    if (touched.has('spacing') || touched.has('at')) {
      const ls = v.spacing === 'single' ? 1 : v.spacing === 'onehalf' ? 1.5 : v.spacing === 'double' ? 2 : v.at
      acts.push(paragraphAction('lineSpacing', ls))
    }
    onApply(acts)
  }
  return (
    <Dialog title="Paragraph" onClose={onClose} onOk={ok} width={440}>
      <div className="wd-dtabs" role="tablist">
        <button type="button" className="is-on" role="tab" aria-selected="true">
          Indents and Spacing
        </button>
        <button type="button" role="tab" disabled>
          Line and Page Breaks
        </button>
      </div>
      <Section>General</Section>
      <div className="wd-form-row">
        <label htmlFor="wd-p-align">Alignment:</label>
        <select id="wd-p-align" className="wd-sel" value={v.align} onChange={(e) => set('align', e.target.value as Align)}>
          <option value="left">Left</option>
          <option value="center">Centered</option>
          <option value="right">Right</option>
          <option value="justify">Justified</option>
        </select>
      </div>
      <Section>Indentation</Section>
      <div className="wd-grid2">
        <span>Left:</span>
        <UnitSpin label="Left indent" unit="cm" step={0.1} min={-10} max={50} value={v.left} onCommit={(n) => set('left', n)} />
        <span>Special:</span>
        <span>By:</span>
        <span>Right:</span>
        <UnitSpin label="Right indent" unit="cm" step={0.1} min={-10} max={50} value={v.right} onCommit={(n) => set('right', n)} />
        <select aria-label="Special indent" className="wd-sel" value={v.special} onChange={(e) => (set('special', e.target.value as Special), e.target.value !== 'none' && v.by === 0 && set('by', 1.27))}>
          <option value="none">(none)</option>
          <option value="first">First line</option>
          <option value="hanging">Hanging</option>
        </select>
        <UnitSpin label="Special indent by" unit="cm" step={0.1} min={0} max={50} value={v.special === 'none' ? null : v.by} disabled={v.special === 'none'} onCommit={(n) => set('by', n)} />
      </div>
      <Section>Spacing</Section>
      <div className="wd-grid2">
        <span>Before:</span>
        <UnitSpin label="Spacing before" unit="pt" step={6} min={0} max={1584} value={v.before} onCommit={(n) => set('before', n)} />
        <span>Line spacing:</span>
        <span>At:</span>
        <span>After:</span>
        <UnitSpin label="Spacing after" unit="pt" step={6} min={0} max={1584} value={v.after} onCommit={(n) => set('after', n)} />
        <select
          aria-label="Line spacing"
          className="wd-sel"
          value={v.spacing}
          onChange={(e) => {
            const k = e.target.value as Spacing
            set('spacing', k)
            set('at', k === 'single' ? 1 : k === 'onehalf' ? 1.5 : k === 'double' ? 2 : v.at === 1 ? 1.15 : v.at)
          }}
        >
          <option value="single">Single</option>
          <option value="onehalf">1.5 lines</option>
          <option value="double">Double</option>
          <option value="multiple">Multiple</option>
        </select>
        <UnitSpin label="Line spacing at" unit="none" step={0.5} min={0.06} max={132} value={v.spacing === 'multiple' ? v.at : null} disabled={v.spacing !== 'multiple'} onCommit={(n) => set('at', n)} />
      </div>
      <p className="wd-hint" style={{ marginTop: 10 }}>
        Indentation in centimetres (1.27 cm = 0.5 inch); spacing in points.
      </p>
    </Dialog>
  )
}

// ------------------------------------------------------------------------------------------ Find and Replace

export interface FindReplaceApi {
  findNext: (find: string, matchCase: boolean) => boolean
  replace: (find: string, replace: string, matchCase: boolean) => 'replaced' | 'found' | 'none'
  replaceAll: (find: string, replace: string, matchCase: boolean) => number
}

export function FindReplaceDialog({ initialTab, hindiDefault, initialFind, api, onClose }: { initialTab: 'find' | 'replace'; hindiDefault: boolean; initialFind: string; api: FindReplaceApi; onClose: () => void }) {
  const [tab, setTab] = useState(initialTab)
  const [find, setFind] = useState(initialFind)
  const [rep, setRep] = useState('')
  const [hindi, setHindi] = useState(hindiDefault)
  const [matchCase, setMatchCase] = useState(false)
  const [msg, setMsg] = useState('')
  const findNext = () => {
    if (!find) return
    setMsg(api.findNext(find, matchCase) ? '' : `We couldn't find "${find}". The search item was not found.`)
  }
  const replaceOne = () => {
    if (!find) return
    const r = api.replace(find, rep, matchCase)
    setMsg(r === 'none' ? `We couldn't find "${find}". The search item was not found.` : '')
  }
  const replaceAll = () => {
    if (!find) return
    const n = api.replaceAll(find, rep, matchCase)
    setMsg(n > 0 ? `All done. We made ${n} replacement${n === 1 ? '' : 's'}.` : `We couldn't find "${find}". No replacements were made.`)
  }
  return (
    <Dialog
      title="Find and Replace"
      onClose={onClose}
      onOk={tab === 'find' ? findNext : findNext}
      width={470}
      footer={
        <>
          <span className="wd-grow" />
          {tab === 'replace' && (
            <>
              <button type="button" className="wd-dbtn" onClick={replaceOne}>
                Replace
              </button>
              <button type="button" className="wd-dbtn" onClick={replaceAll}>
                Replace All
              </button>
            </>
          )}
          <button type="button" className="wd-dbtn is-default" onClick={findNext}>
            Find Next
          </button>
          <button type="button" className="wd-dbtn" onClick={onClose}>
            Cancel
          </button>
        </>
      }
    >
      <div className="wd-dtabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'find'} className={cx(tab === 'find' && 'is-on')} onClick={() => setTab('find')}>
          Find
        </button>
        <button type="button" role="tab" aria-selected={tab === 'replace'} className={cx(tab === 'replace' && 'is-on')} onClick={() => setTab('replace')}>
          Replace
        </button>
        <button type="button" role="tab" disabled>
          Go To
        </button>
      </div>
      <div className="wd-form-row">
        <label htmlFor="wd-find">Find what:</label>
        <HindiInput id="wd-find" label="Find what" value={find} onChange={(s) => (setFind(s), setMsg(''))} hindi={hindi} width={250} autoFocus />
      </div>
      {tab === 'replace' && (
        <div className="wd-form-row">
          <label htmlFor="wd-replace">Replace with:</label>
          <HindiInput id="wd-replace" label="Replace with" value={rep} onChange={(s) => (setRep(s), setMsg(''))} hindi={hindi} width={250} />
        </div>
      )}
      <div className="wd-form-row" style={{ justifyContent: 'space-between' }}>
        <HindiToggle on={hindi} onChange={setHindi} />
        <label className="wd-check">
          <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> Match case
        </label>
      </div>
      {hindi && <p className="wd-hint">Type with DevLys 010 keys (e.g. &quot;fgUnh&quot; → हिन्दी). Backspace removes the last key.</p>}
      <div className="wd-msg" role="status" aria-live="polite">
        {msg}
      </div>
    </Dialog>
  )
}

// ------------------------------------------------------------------------------------------ Header / Footer

export function HeaderFooterDialog({ which, settings, onClose, onApply }: { which: 'header' | 'footer'; settings: WordSettings; onClose: () => void; onApply: (a: WordAction[]) => void }) {
  const cur = settings[which]
  const [text, setText] = useState(cur.text)
  const [align, setAlign] = useState<Align>(cur.align)
  const [hindi, setHindi] = useState(false)
  const name = which === 'header' ? 'Header' : 'Footer'
  const ok = () => {
    if (text === cur.text && align === cur.align) return onClose()
    onApply([headerFooterAction(which, text, text ? align : align)])
  }
  return (
    <Dialog
      title={`Edit ${name}`}
      onClose={onClose}
      onOk={ok}
      width={430}
      footer={
        <>
          <button type="button" className="wd-dbtn" disabled={!cur.text} onClick={() => onApply([headerFooterAction(which, '', 'left')])}>
            Remove {name}
          </button>
          <span className="wd-grow" />
          <button type="button" className="wd-dbtn is-default" onClick={ok}>
            OK
          </button>
          <button type="button" className="wd-dbtn" onClick={onClose}>
            Cancel
          </button>
        </>
      }
    >
      <div className="wd-form-row">
        <label htmlFor="wd-hf-text">{name} text:</label>
        <HindiInput id="wd-hf-text" label={`${name} text`} value={text} onChange={setText} hindi={hindi} width={250} autoFocus />
      </div>
      <div className="wd-form-row">
        <span style={{ minWidth: 82 }}>Alignment:</span>
        {(['left', 'center', 'right'] as const).map((a) => (
          <label key={a} className="wd-check">
            <input type="radio" name="wd-hf-align" checked={align === a} onChange={() => setAlign(a)} /> {a === 'left' ? 'Left' : a === 'center' ? 'Center' : 'Right'}
          </label>
        ))}
      </div>
      <div className="wd-form-row">
        <HindiToggle on={hindi} onChange={setHindi} />
      </div>
      <p className="wd-hint">The {which} appears at the {which === 'header' ? 'top' : 'bottom'} of every page.</p>
    </Dialog>
  )
}

// ------------------------------------------------------------------------------------------ Page Borders

const PAGE_BORDER_STYLES: Array<{ v: BorderStyle; css: string }> = [
  { v: 'single', css: '1px solid' },
  { v: 'dotted', css: '2px dotted' },
  { v: 'dashed', css: '2px dashed' },
  { v: 'double', css: '3px double' },
  { v: 'triple', css: '5px double' },
  { v: 'thick', css: '3px solid' },
  { v: 'wave', css: '2px dashed' },
]

const BORDER_WIDTHS = [0.25, 0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6]

function widthLabel(w: number) {
  const whole = Math.floor(w)
  const frac = w - whole
  const f = frac === 0.25 ? '¼' : frac === 0.5 ? '½' : frac === 0.75 ? '¾' : ''
  return `${whole || f ? (whole ? whole : '') : '0'}${f} pt`
}

export function PageBordersDialog({ settings, onClose, onApply }: { settings: WordSettings; onClose: () => void; onApply: (a: WordAction[]) => void }) {
  const cur = settings.page.border ?? null
  const [box, setBox] = useState(!!cur)
  const [style, setStyle] = useState<BorderStyle>(cur?.style ?? 'single')
  const [color, setColor] = useState<string | null>(cur?.color ?? null)
  const [width, setWidth] = useState(cur?.width ?? 0.5)
  const ok = () => {
    const next = box ? { style, color: color ?? '#000000', width } : null
    if (JSON.stringify(next) === JSON.stringify(cur)) return onClose()
    onApply([pageBorderAction(next)])
  }
  return (
    <Dialog title="Borders and Shading" onClose={onClose} onOk={ok} width={520}>
      <div className="wd-dtabs" role="tablist">
        <button type="button" role="tab" disabled>
          Borders
        </button>
        <button type="button" role="tab" className="is-on" aria-selected="true">
          Page Border
        </button>
        <button type="button" role="tab" disabled>
          Shading
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr 120px', gap: 12 }}>
        <div>
          <div style={{ marginBottom: 4 }}>Setting:</div>
          <div className="wd-setting">
            <button type="button" className={cx(!box && 'is-on')} aria-pressed={!box} onClick={() => setBox(false)}>
              <span className="wd-mini-page" style={{ border: '1px solid #bbb' }} /> None
            </button>
            <button type="button" className={cx(box && 'is-on')} aria-pressed={box} onClick={() => setBox(true)}>
              <span className="wd-mini-page" style={{ border: '1px solid #bbb', outline: '2px solid #444', outlineOffset: -5 }} /> Box
            </button>
          </div>
        </div>
        <div>
          <div style={{ marginBottom: 4 }}>Style:</div>
          <div className="wd-list" role="listbox" aria-label="Border style" style={{ height: 120 }}>
            {PAGE_BORDER_STYLES.map((s) => (
              <button
                key={s.v}
                type="button"
                role="option"
                aria-selected={style === s.v}
                aria-label={s.v}
                title={s.v}
                className={cx(style === s.v && 'is-on')}
                style={{ padding: '5px 6px' }}
                onClick={() => {
                  setStyle(s.v)
                  setBox(true)
                }}
              >
                {s.v === 'wave' ? (
                  <svg width="100%" height="8" viewBox="0 0 120 8" preserveAspectRatio="none" aria-hidden="true">
                    <path d="M0 4 Q5 0 10 4 T20 4 T30 4 T40 4 T50 4 T60 4 T70 4 T80 4 T90 4 T100 4 T110 4 T120 4" fill="none" stroke="currentColor" />
                  </svg>
                ) : (
                  <span style={{ display: 'block', borderTop: s.css, height: 0, marginTop: 3, marginBottom: 3 }} />
                )}
              </button>
            ))}
          </div>
          <div style={{ marginTop: 8 }}>Color:</div>
          <ColorButton label="Border color" value={color} none="Automatic" onPick={(c) => (setColor(c), setBox(true))} />
          <div style={{ marginTop: 8 }}>
            <label htmlFor="wd-pb-width">Width:</label>
          </div>
          <select id="wd-pb-width" className="wd-sel" value={width} onChange={(e) => (setWidth(Number(e.target.value)), setBox(true))}>
            {BORDER_WIDTHS.map((w) => (
              <option key={w} value={w}>
                {widthLabel(w)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <div style={{ marginBottom: 4 }}>Preview</div>
          <div style={{ width: 90, height: 116, background: '#fff', border: '1px solid #ccc', padding: 8, boxShadow: '1px 1px 3px rgba(0,0,0,.15)' }}>
            <div style={{ height: '100%', border: box ? pageBorderCss({ style, color: color ?? '#000000', width }) : '1px dashed #ddd' }} />
          </div>
          <div className="wd-hint" style={{ marginTop: 6 }}>
            Apply to: Whole document
          </div>
        </div>
      </div>
    </Dialog>
  )
}

// ------------------------------------------------------------------------------------------ Page Setup

export function PageSetupDialog({ settings, initialTab, onClose, onApply }: { settings: WordSettings; initialTab: 'margins' | 'paper'; onClose: () => void; onApply: (a: WordAction[]) => void }) {
  const m = settings.page.margins
  const [tab, setTab] = useState(initialTab)
  const { values: v, set, touched } = useForm({
    top: ptToCm(m.top),
    bottom: ptToCm(m.bottom),
    left: ptToCm(m.left),
    right: ptToCm(m.right),
    orientation: settings.page.orientation,
    size: settings.page.size,
  })
  const ok = () => {
    const acts: WordAction[] = []
    if (['top', 'bottom', 'left', 'right'].some((k) => touched.has(k as 'top'))) {
      acts.push(marginsAction({ top: cmToPt(v.top), bottom: cmToPt(v.bottom), left: cmToPt(v.left), right: cmToPt(v.right) }))
    }
    if (touched.has('orientation') && v.orientation !== settings.page.orientation) acts.push(orientationAction(v.orientation))
    if (touched.has('size') && v.size !== settings.page.size) acts.push(pageSizeAction(v.size))
    onApply(acts)
  }
  return (
    <Dialog title="Page Setup" onClose={onClose} onOk={ok} width={420}>
      <div className="wd-dtabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'margins'} className={cx(tab === 'margins' && 'is-on')} onClick={() => setTab('margins')}>
          Margins
        </button>
        <button type="button" role="tab" aria-selected={tab === 'paper'} className={cx(tab === 'paper' && 'is-on')} onClick={() => setTab('paper')}>
          Paper
        </button>
        <button type="button" role="tab" disabled>
          Layout
        </button>
      </div>
      {tab === 'margins' ? (
        <>
          <Section>Margins</Section>
          <div className="wd-grid2">
            <span>Top:</span>
            <UnitSpin label="Top margin" unit="cm" step={0.1} min={0} max={55} value={v.top} onCommit={(n) => set('top', n)} />
            <span>Bottom:</span>
            <UnitSpin label="Bottom margin" unit="cm" step={0.1} min={0} max={55} value={v.bottom} onCommit={(n) => set('bottom', n)} />
            <span>Left:</span>
            <UnitSpin label="Left margin" unit="cm" step={0.1} min={0} max={55} value={v.left} onCommit={(n) => set('left', n)} />
            <span>Right:</span>
            <UnitSpin label="Right margin" unit="cm" step={0.1} min={0} max={55} value={v.right} onCommit={(n) => set('right', n)} />
          </div>
          <Section>Orientation</Section>
          <div className="wd-setting" style={{ flexDirection: 'row' }}>
            {(['portrait', 'landscape'] as const).map((o) => (
              <button key={o} type="button" className={cx(v.orientation === o && 'is-on')} aria-pressed={v.orientation === o} onClick={() => set('orientation', o)}>
                <span className="wd-mini-page" style={{ border: '1px solid #888', width: o === 'portrait' ? 24 : 34, height: o === 'portrait' ? 32 : 24 }} />
                {o === 'portrait' ? 'Portrait' : 'Landscape'}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <Section>Paper size</Section>
          <select aria-label="Paper size" className="wd-sel" style={{ width: 220 }} value={v.size} onChange={(e) => set('size', e.target.value)}>
            {Object.entries(PAGE_SIZES).map(([k, s]) => (
              <option key={k} value={k}>
                {k} ({s.label})
              </option>
            ))}
          </select>
        </>
      )}
      <p className="wd-hint" style={{ marginTop: 10 }}>
        Apply to: Whole document
      </p>
    </Dialog>
  )
}

// ------------------------------------------------------------------------------------------ Table Properties

export function TablePropertiesDialog({ fmt, onClose, onApply }: { fmt: SelectionFormat; onClose: () => void; onApply: (a: WordAction[]) => void }) {
  const [tab, setTab] = useState<'table' | 'cell'>('table')
  const { values: v, set, touched } = useForm({ align: fmt.table?.align ?? 'left', vAlign: (fmt.cell?.vAlign ?? 'top') as VAlign })
  const ok = () => {
    const acts: WordAction[] = []
    if (touched.has('align') && v.align !== fmt.table?.align) acts.push(tableAlignAction(v.align))
    if (touched.has('vAlign')) acts.push(cellVAlignAction(v.vAlign))
    onApply(acts)
  }
  const opt = (on: boolean, label: string, onClick: () => void, pic: ReactNode) => (
    <button type="button" className={cx(on && 'is-on')} aria-pressed={on} onClick={onClick} style={{ flexDirection: 'column', minWidth: 70 }}>
      {pic}
      {label}
    </button>
  )
  const tablePic = (a: 'left' | 'center' | 'right') => (
    <span style={{ display: 'flex', justifyContent: a === 'left' ? 'flex-start' : a === 'center' ? 'center' : 'flex-end', width: 44, padding: 3, border: '1px solid #bbb', background: '#fff' }}>
      <span style={{ width: 22, height: 16, border: '1px solid #2b579a', backgroundImage: 'linear-gradient(#2b579a 1px, transparent 1px), linear-gradient(90deg, #2b579a 1px, transparent 1px)', backgroundSize: '7px 5px' }} />
    </span>
  )
  const cellPic = (a: VAlign) => (
    <span style={{ display: 'flex', alignItems: a === 'top' ? 'flex-start' : a === 'center' ? 'center' : 'flex-end', width: 30, height: 30, padding: 3, border: '1px solid #888', background: '#fff' }}>
      <span style={{ width: '100%', height: 6, borderTop: '2px solid #2b579a', borderBottom: '2px solid #2b579a' }} />
    </span>
  )
  return (
    <Dialog title="Table Properties" onClose={onClose} onOk={ok} width={420}>
      <div className="wd-dtabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'table'} className={cx(tab === 'table' && 'is-on')} onClick={() => setTab('table')}>
          Table
        </button>
        <button type="button" role="tab" disabled>
          Row
        </button>
        <button type="button" role="tab" disabled>
          Column
        </button>
        <button type="button" role="tab" aria-selected={tab === 'cell'} className={cx(tab === 'cell' && 'is-on')} onClick={() => setTab('cell')}>
          Cell
        </button>
      </div>
      {tab === 'table' ? (
        <>
          <Section>Alignment</Section>
          <div className="wd-setting" style={{ flexDirection: 'row' }}>
            {(['left', 'center', 'right'] as const).map((a) => opt(v.align === a, a === 'left' ? 'Left' : a === 'center' ? 'Center' : 'Right', () => set('align', a), tablePic(a)))}
          </div>
        </>
      ) : (
        <>
          <Section>Vertical alignment</Section>
          <div className="wd-setting" style={{ flexDirection: 'row' }}>
            {(['top', 'center', 'bottom'] as const).map((a) => opt(v.vAlign === a, a === 'top' ? 'Top' : a === 'center' ? 'Center' : 'Bottom', () => set('vAlign', a), cellPic(a)))}
          </div>
          <p className="wd-hint" style={{ marginTop: 8 }}>
            Applies to the selected cells.
          </p>
        </>
      )}
    </Dialog>
  )
}

// ------------------------------------------------------------------------------------------ Word Count

export function WordCountDialog({ stats, onClose }: { stats: { words: number; chars: number; charsNoSpaces: number; paragraphs: number }; onClose: () => void }) {
  return (
    <Dialog
      title="Word Count"
      onClose={onClose}
      onOk={onClose}
      width={300}
      footer={
        <button type="button" className="wd-dbtn is-default" onClick={onClose}>
          Close
        </button>
      }
    >
      <Section>Statistics</Section>
      <table style={{ width: '100%' }}>
        <tbody>
          {[
            ['Pages', 1],
            ['Words', stats.words],
            ['Characters (no spaces)', stats.charsNoSpaces],
            ['Characters (with spaces)', stats.chars],
            ['Paragraphs', stats.paragraphs],
          ].map(([k, n]) => (
            <tr key={k}>
              <td style={{ padding: '2px 0' }}>{k}</td>
              <td style={{ textAlign: 'right' }}>{n}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  )
}
