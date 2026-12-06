/** Window chrome around the grid: formula bar with Name Box, sheet tab bar and status bar. */
import { useEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import { cx } from '../../ui/primitives.tsx'
import { EXCEL_GREEN } from './actions.ts'
import { IconCaret, IconCheck, IconCross, IconNormalView, IconPage } from './icons.tsx'
import { MAX_ZOOM, MIN_ZOOM } from './model.ts'

// ------------------------------------------------------------------------------------------ formula bar

export function FormulaBar(props: {
  nameBox: string
  onNameBox: (text: string) => boolean
  text: string
  editing: boolean
  readOnly: boolean
  inputRef: Ref<HTMLInputElement>
  onFocus: () => void
  onChange: (text: string) => void
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onCancel: () => void
  onEnter: () => void
  onInsertFunction: () => void
}) {
  const [nameText, setNameText] = useState<string | null>(null)
  return (
    <div className="flex h-[26px] shrink-0 items-center gap-1 border-b border-[#d4d4d4] bg-white px-1">
      <span className="flex h-[21px] items-center border border-[#c6c6c6]">
        <input
          aria-label="Name Box"
          title="Name Box: type a cell reference (e.g. B3 or A1:E1) and press Enter"
          className="h-full w-[92px] px-1 text-[12px] outline-none"
          value={nameText ?? props.nameBox}
          onFocus={(e) => {
            setNameText(props.nameBox)
            e.currentTarget.select()
          }}
          onChange={(e) => setNameText(e.target.value)}
          onBlur={() => setNameText(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (props.onNameBox(nameText ?? '')) setNameText(null)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setNameText(null)
              props.onNameBox('')
            }
          }}
        />
        <span className="flex h-full w-3.5 items-center justify-center border-l border-[#e1e1e1]">
          <IconCaret />
        </span>
      </span>
      <span className="mx-1 h-4 w-px bg-[#d4d4d4]" />
      <button type="button" title="Cancel" aria-label="Cancel entry" disabled={!props.editing} onMouseDown={(e) => e.preventDefault()} onClick={props.onCancel} className="flex h-[21px] w-6 items-center justify-center disabled:opacity-30 enabled:hover:bg-[#e3f1e8]">
        <IconCross color={props.editing ? '#c00000' : '#666'} />
      </button>
      <button type="button" title="Enter" aria-label="Confirm entry" disabled={!props.editing} onMouseDown={(e) => e.preventDefault()} onClick={props.onEnter} className="flex h-[21px] w-6 items-center justify-center disabled:opacity-30 enabled:hover:bg-[#e3f1e8]">
        <IconCheck color={props.editing ? EXCEL_GREEN : '#666'} />
      </button>
      <button type="button" title="Insert Function" aria-label="Insert Function" disabled={props.readOnly} onMouseDown={(e) => e.preventDefault()} onClick={props.onInsertFunction} className="flex h-[21px] w-7 items-center justify-center font-serif text-[13px] text-[#444] italic enabled:hover:bg-[#e3f1e8] disabled:opacity-40">
        fx
      </button>
      <input
        ref={props.inputRef}
        aria-label="Formula Bar"
        data-testid="excel-formula-bar"
        spellCheck={false}
        autoComplete="off"
        readOnly={props.readOnly}
        className="h-[21px] min-w-0 flex-1 border border-[#c6c6c6] px-1.5 font-[Calibri,Carlito,'Segoe_UI',sans-serif] text-[13px] outline-none focus:border-[#9fcbb0]"
        value={props.text}
        onFocus={props.onFocus}
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={props.onKeyDown}
      />
    </div>
  )
}

// ------------------------------------------------------------------------------------------ sheet tabs

function RenameInput({ initial, onRename, onCancel }: { initial: string; onRename: (name: string, fromBlur: boolean) => boolean; onCancel: () => void }) {
  const [text, setText] = useState(initial)
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  return (
    <input
      ref={ref}
      aria-label="Sheet name"
      className="w-28 border-x border-b-2 border-[#d4d4d4] border-b-[#217346] bg-white px-2 text-[12px] font-semibold text-[#217346] outline-none"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (done.current) return
        done.current = true
        onRename(text, true)
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          e.preventDefault()
          // Committing moves the focus to the grid (blur) before onRename returns: mark done first.
          done.current = true
          done.current = onRename(text, false)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          done.current = true
          onCancel()
        }
      }}
    />
  )
}

export function SheetTabs(props: { names: string[]; active: number; renaming: boolean; readOnly: boolean; onSelect: (i: number) => void; onStartRename: () => void; onRename: (name: string, fromBlur: boolean) => boolean; onCancelRename: () => void; onBlocked: (msg: string) => void }) {
  return (
    <div className="flex h-[24px] shrink-0 items-stretch border-t border-[#d4d4d4] bg-[#f0f0f0] text-[12px]">
      <div className="flex items-center gap-1 px-2 text-[#999]">
        <button type="button" aria-label="Previous sheet" disabled className="px-0.5">
          <IconCaret dir="left" />
        </button>
        <button type="button" aria-label="Next sheet" disabled className="px-0.5">
          <IconCaret dir="right" />
        </button>
      </div>
      <div role="tablist" aria-label="Sheets" className="flex items-stretch">
        {props.names.map((name, i) =>
          props.renaming && i === props.active ? (
            <RenameInput key={`rename-${i}`} initial={name} onRename={props.onRename} onCancel={props.onCancelRename} />
          ) : (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === props.active}
              title="Double-click to rename"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => props.onSelect(i)}
              onDoubleClick={() => !props.readOnly && props.onStartRename()}
              className={cx('min-w-[64px] border-r border-[#d4d4d4] px-3', i === props.active ? 'border-b-2 border-b-[#217346] bg-white font-semibold text-[#217346] shadow-[0_-1px_0_#d4d4d4_inset]' : 'text-[#444] hover:bg-[#e3f1e8]')}
            >
              {name}
            </button>
          ),
        )}
      </div>
      <button type="button" title="New sheet — not needed in this test" aria-label="New sheet" onMouseDown={(e) => e.preventDefault()} onClick={() => props.onBlocked('Inserting sheets is not needed in this test.')} className="mx-1 my-0.5 flex w-6 items-center justify-center rounded-full text-[16px] leading-none text-[#888] hover:bg-[#e3f1e8] hover:text-[#217346]">
        ⊕
      </button>
      <div className="flex-1" />
    </div>
  )
}

// ------------------------------------------------------------------------------------------ status bar

/** Excel's zoom slider: 10-100% on the left half, 100-400% on the right half. */
function zoomToSlider(z: number): number {
  return z <= 100 ? ((z - MIN_ZOOM) / (100 - MIN_ZOOM)) * 50 : 50 + ((z - 100) / (MAX_ZOOM - 100)) * 50
}
function sliderToZoom(p: number): number {
  return Math.round(p <= 50 ? MIN_ZOOM + (p / 50) * (100 - MIN_ZOOM) : 100 + ((p - 50) / 50) * (MAX_ZOOM - 100))
}

export function StatusBar(props: { mode: string; stats: { average: number | null; count: number; sum: number | null } | null; zoom: number; readOnly: boolean; onZoom: (z: number, live: boolean) => void; onZoomDialog: () => void; format: (n: number) => string }) {
  const { stats } = props
  const step = (dir: 1 | -1) => {
    const z = dir > 0 ? Math.floor(props.zoom / 10) * 10 + 10 : Math.ceil(props.zoom / 10) * 10 - 10
    props.onZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z)), false)
  }
  return (
    <div className="flex h-[22px] shrink-0 items-center gap-3 bg-[#217346] px-2 text-[11.5px] text-white" role="status" aria-label="Status bar">
      <span className="w-14">{props.mode}</span>
      <span className="flex-1" />
      {stats && (
        <span className="flex gap-4 whitespace-nowrap">
          {stats.average !== null && <span>AVERAGE: {props.format(stats.average)}</span>}
          <span>COUNT: {stats.count}</span>
          {stats.sum !== null && <span>SUM: {props.format(stats.sum)}</span>}
        </span>
      )}
      <span className="flex items-center gap-0.5 opacity-90">
        <span title="Normal" className="rounded-sm bg-white/25 p-[1px]">
          <IconNormalView size={16} />
        </span>
        <span title="Page Layout (not used)" className="p-[1px] opacity-60">
          <IconPage kind="pageLayout" size={16} />
        </span>
      </span>
      <span className="flex items-center gap-1">
        <button type="button" aria-label="Zoom Out" disabled={props.readOnly} onMouseDown={(e) => e.preventDefault()} onClick={() => step(-1)} className="w-4 text-[14px] leading-none hover:text-[#d5f0de] disabled:opacity-50">
          −
        </button>
        <input
          type="range"
          aria-label="Zoom"
          min={0}
          max={100}
          step={0.5}
          disabled={props.readOnly}
          value={zoomToSlider(props.zoom)}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => props.onZoom(sliderToZoom(Number(e.target.value)), true)}
          onMouseUp={() => props.onZoom(props.zoom, false)}
          onKeyUp={() => props.onZoom(props.zoom, false)}
          onTouchEnd={() => props.onZoom(props.zoom, false)}
          className="h-1 w-[100px] cursor-pointer accent-white"
        />
        <button type="button" aria-label="Zoom In" disabled={props.readOnly} onMouseDown={(e) => e.preventDefault()} onClick={() => step(1)} className="w-4 text-[14px] leading-none hover:text-[#d5f0de] disabled:opacity-50">
          +
        </button>
        <button type="button" title="Zoom level — click to open the Zoom dialog" aria-label="Zoom level" disabled={props.readOnly} onMouseDown={(e) => e.preventDefault()} onClick={props.onZoomDialog} className="w-10 text-right hover:underline">
          {props.zoom}%
        </button>
      </span>
    </div>
  )
}
