/** Ribbon building blocks: buttons, split buttons, popovers, menus, colour palettes, spin boxes. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../ui/primitives.tsx'
import { HIGHLIGHT_COLORS, STANDARD_COLORS, THEME_GRID } from './colors.ts'
import { Caret, Icon } from './icons.tsx'
import { keepFocus, requestDocumentFocus } from './dom.ts'
import { formatNumber, parseMeasure, type MeasureUnit } from './units.ts'

// ------------------------------------------------------------------------------------------ Popover

export function Popover({ anchor, onClose, children, className }: { anchor: HTMLElement | null; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !anchor) return
    const a = anchor.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    let left = a.left
    let top = a.bottom + 1
    if (left + r.width > window.innerWidth - 4) left = Math.max(4, window.innerWidth - 4 - r.width)
    if (top + r.height > window.innerHeight - 4 && a.top - r.height > 4) top = a.top - r.height - 1
    setPos({ left, top })
  }, [anchor])
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || anchor?.contains(t)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    const onScroll = (e: Event) => {
      if (ref.current?.contains(e.target as Node)) return
      onClose()
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [anchor, onClose])
  return (
    <div ref={ref} className={cx('wd-pop', className)} style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }} onMouseDown={keepFocus} role="menu">
      {children}
    </div>
  )
}

/** Open state of a popover, remembered as the element it is anchored to. */
function useAnchor() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const close = useCallback(() => setAnchor(null), [])
  const toggle = useCallback((el: HTMLElement | null) => setAnchor((a) => (a ? null : el)), [])
  return { anchor, open: anchor !== null, toggle, close }
}

// ------------------------------------------------------------------------------------------ Buttons

interface BtnProps {
  title: string
  onClick?: () => void
  disabled?: boolean
  on?: boolean
  children: ReactNode
  className?: string
  label?: string
}

/** Small ribbon button (icon or glyph, optional text label). */
export function RBtn({ title, onClick, disabled, on, children, className, label }: BtnProps) {
  return (
    <button
      type="button"
      className={cx('wd-btn', on && 'is-on', className)}
      title={title}
      aria-label={title}
      aria-pressed={on === undefined ? undefined : on}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
    >
      {children}
      {label && <span>{label}</span>}
    </button>
  )
}

/** Large ribbon button (32px icon + label). */
export function RBig({ title, onClick, disabled, on, icon, label }: { title?: string; onClick?: () => void; disabled?: boolean; on?: boolean; icon: string; label: ReactNode }) {
  return (
    <button type="button" className={cx('wd-big', on && 'is-on')} title={title} disabled={disabled} onMouseDown={keepFocus} onClick={onClick}>
      <Icon name={icon} size={32} />
      <span>{label}</span>
    </button>
  )
}

/** Button that opens a popover (small or big). `children` renders the popover content. */
export function RDrop({
  title,
  big,
  icon,
  label,
  content,
  disabled,
  children,
  caret = true,
}: {
  title: string
  big?: boolean
  icon?: string
  label?: ReactNode
  content?: ReactNode
  disabled?: boolean
  caret?: boolean
  children: (close: () => void) => ReactNode
}) {
  const { anchor, open, toggle, close } = useAnchor()
  return (
    <>
      <button
        type="button"
        className={cx(big ? 'wd-big' : 'wd-btn', open && 'is-open')}
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={keepFocus}
        onClick={(e) => toggle(e.currentTarget)}
      >
        {icon && <Icon name={icon} size={big ? 32 : 16} />}
        {content}
        {big ? (
          <span>
            {label} {caret && <Caret />}
          </span>
        ) : (
          <>
            {label && <span>{label}</span>}
            {caret && <Caret />}
          </>
        )}
      </button>
      {open && (
        <Popover anchor={anchor} onClose={close}>
          {children(close)}
        </Popover>
      )}
    </>
  )
}

/** Split button: main action + arrow opening a popover. */
export function RSplit({
  title,
  arrowTitle,
  onClick,
  on,
  disabled,
  children,
  menu,
}: {
  title: string
  arrowTitle: string
  onClick: () => void
  on?: boolean
  disabled?: boolean
  children: ReactNode
  menu: (close: () => void) => ReactNode
}) {
  const { anchor, open, toggle, close } = useAnchor()
  return (
    <span className={cx('wd-split', disabled && 'is-disabled')}>
      <button
        type="button"
        className={cx('wd-btn', on && 'is-on')}
        title={title}
        aria-label={title}
        aria-pressed={on === undefined ? undefined : on}
        disabled={disabled}
        onMouseDown={keepFocus}
        onClick={onClick}
      >
        {children}
      </button>
      <button
        type="button"
        className={cx('wd-btn wd-arrow', open && 'is-open')}
        title={arrowTitle}
        aria-label={arrowTitle}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={keepFocus}
        onClick={(e) => toggle(e.currentTarget.parentElement)}
      >
        <Caret />
      </button>
      {open && (
        <Popover anchor={anchor} onClose={close}>
          {menu(close)}
        </Popover>
      )}
    </span>
  )
}

export function RGroup({ label, children, onLaunch, launchTitle }: { label: string; children: ReactNode; onLaunch?: () => void; launchTitle?: string }) {
  return (
    <div className="wd-group" role="group" aria-label={label}>
      <div className="wd-group-body">{children}</div>
      <div className="wd-group-label">
        {label}
        {onLaunch && (
          <button type="button" className="wd-launcher" title={launchTitle ?? `${label} Settings`} aria-label={launchTitle ?? `${label} Settings`} onMouseDown={keepFocus} onClick={onLaunch}>
            <Icon name="launcher" size={10} />
          </button>
        )}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------ Menus

export function MenuItem({
  onClick,
  children,
  disabled,
  checked,
  icon,
  title,
}: {
  onClick?: () => void
  children: ReactNode
  disabled?: boolean
  checked?: boolean
  icon?: ReactNode
  title?: string
}) {
  return (
    <button type="button" role="menuitem" className={cx('wd-mi', checked && 'is-on')} disabled={disabled} title={title} onMouseDown={keepFocus} onClick={onClick}>
      <span className="wd-mi-check">{checked ? '✓' : icon}</span>
      {children}
    </button>
  )
}

export function MenuHead({ children }: { children: ReactNode }) {
  return <div className="wd-mi-head">{children}</div>
}

export function MenuSep() {
  return <div className="wd-mi-sep" />
}

/** Menu item with a fly-out submenu (opens on hover or click). */
export function SubMenu({ label, icon, children }: { label: ReactNode; icon?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div style={{ position: 'relative' }} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open} className={cx('wd-mi wd-mi-sub', open && 'is-open')} onMouseDown={keepFocus} onClick={() => setOpen((o) => !o)}>
        <span className="wd-mi-check">{icon}</span>
        {label}
      </button>
      {open && <div className="wd-pop wd-submenu">{children}</div>}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ Colour palettes

export function ColorPalette({
  value,
  onPick,
  none,
  more = true,
}: {
  value?: string | null
  onPick: (hex: string | null) => void
  /** Label of the "no colour" entry ("Automatic" / "No Color"); omitted = no such entry. */
  none?: string
  more?: boolean
}) {
  const [custom, setCustom] = useState(value ?? '#000000')
  const sel = value?.toUpperCase()
  return (
    <div className="wd-pal">
      {none && none === 'Automatic' && (
        <button type="button" className="wd-pal-btn" onClick={() => onPick(null)}>
          <span className="wd-sw" style={{ background: '#000' }} /> Automatic
        </button>
      )}
      <div className="wd-pal-title">Theme Colors</div>
      {THEME_GRID.map((row, i) => (
        <div key={i} className={cx('wd-pal-grid', i === 0 && 'is-first')}>
          {row.map((c) => (
            <button key={c.hex + c.name} type="button" className={cx('wd-sw', sel === c.hex && 'is-on')} style={{ background: c.hex }} title={c.name} aria-label={c.name} onClick={() => onPick(c.hex)} />
          ))}
        </div>
      ))}
      <div className="wd-pal-title" style={{ marginTop: 6 }}>
        Standard Colors
      </div>
      <div className="wd-pal-grid">
        {STANDARD_COLORS.map((c) => (
          <button key={c.hex} type="button" className={cx('wd-sw', sel === c.hex && 'is-on')} style={{ background: c.hex }} title={c.name} aria-label={c.name} onClick={() => onPick(c.hex)} />
        ))}
      </div>
      {none && none !== 'Automatic' && (
        <button type="button" className="wd-pal-btn" onClick={() => onPick(null)}>
          <span className="wd-sw" style={{ background: '#fff' }} /> {none}
        </button>
      )}
      {more && (
        <label className="wd-pal-custom" title="More Colors">
          <input type="color" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Custom colour" />
          <button type="button" className="wd-pal-btn" style={{ margin: 0 }} onClick={() => onPick(custom.toUpperCase())}>
            More Colors…
          </button>
        </label>
      )}
    </div>
  )
}

export function HighlightPalette({ value, onPick }: { value?: string | null; onPick: (hex: string | null) => void }) {
  const sel = value?.toUpperCase()
  return (
    <div className="wd-pal">
      <div className="wd-pal-grid is-highlight" style={{ marginTop: 4 }}>
        {HIGHLIGHT_COLORS.map((c) => (
          <button key={c.hex} type="button" className={cx('wd-sw', sel === c.hex && 'is-on')} style={{ background: c.hex }} title={c.name} aria-label={c.name} onClick={() => onPick(c.hex)} />
        ))}
      </div>
      <button type="button" className="wd-pal-btn" onClick={() => onPick(null)}>
        <span className="wd-sw" style={{ background: '#fff' }} /> No Color
      </button>
    </div>
  )
}

// ------------------------------------------------------------------------------------------ Inputs

/** Word-style spin box ("1.27 cm", "6 pt"): type a value or use the arrows. */
export function UnitSpin({
  value,
  unit,
  step,
  min = -Infinity,
  max = Infinity,
  onCommit,
  label,
  disabled,
  width,
}: {
  value: number | null
  unit: MeasureUnit
  step: number
  min?: number
  max?: number
  onCommit: (v: number) => void
  label: string
  disabled?: boolean
  width?: number
}) {
  const shown = value === null ? '' : unit === 'none' ? formatNumber(value) : `${formatNumber(value)} ${unit}`
  const [text, setText] = useState<string | null>(null)
  const clamp = (n: number) => Math.min(max, Math.max(min, n))
  const commit = () => {
    if (text === null) return
    const n = parseMeasure(text, unit)
    setText(null)
    if (n !== null && (value === null || Math.abs(clamp(n) - value) > 1e-9)) onCommit(clamp(n))
  }
  const bump = (dir: 1 | -1) => {
    const base = value ?? 0
    const next = clamp(Math.round((base + dir * step) / step) * step)
    onCommit(Math.round(next * 100) / 100)
  }
  return (
    <span className="wd-spin">
      <input
        aria-label={label}
        title={label}
        disabled={disabled}
        style={width ? { width } : undefined}
        value={text ?? shown}
        onFocus={(e) => {
          setText(shown)
          e.currentTarget.select()
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            // Not prevented: inside a dialog, Enter also means OK.
            commit()
            requestDocumentFocus(e.currentTarget)
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            setText(null)
            bump(e.key === 'ArrowUp' ? 1 : -1)
          } else if (e.key === 'Escape') {
            setText(null)
          }
        }}
      />
      <span className="wd-spin-btns">
        <button type="button" tabIndex={-1} aria-label={`${label} up`} disabled={disabled} onMouseDown={keepFocus} onClick={() => bump(1)}>
          ▲
        </button>
        <button type="button" tabIndex={-1} aria-label={`${label} down`} disabled={disabled} onMouseDown={keepFocus} onClick={() => bump(-1)}>
          ▼
        </button>
      </span>
    </span>
  )
}

/** Editable combo box with a drop-down list (font name, font size). */
export function Combo({
  value,
  options,
  onCommit,
  label,
  width,
  disabled,
  renderOption,
}: {
  value: string
  options: string[]
  onCommit: (v: string) => void
  label: string
  width: number
  disabled?: boolean
  renderOption?: (o: string) => ReactNode
}) {
  const [text, setText] = useState<string | null>(null)
  const { anchor, open, toggle, close } = useAnchor()
  const commit = () => {
    if (text === null) return
    const t = text.trim()
    setText(null)
    if (t && t !== value) onCommit(t)
  }
  return (
    <span className="wd-combo" style={{ width }}>
      <input
        aria-label={label}
        title={label}
        disabled={disabled}
        value={text ?? value}
        style={{ width: width - 17 }}
        onFocus={(e) => {
          setText(value)
          e.currentTarget.select()
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
            requestDocumentFocus(e.currentTarget)
          } else if (e.key === 'Escape') setText(null)
        }}
      />
      <button type="button" aria-label={`${label} list`} title={label} disabled={disabled} onMouseDown={keepFocus} onClick={(e) => toggle(e.currentTarget.parentElement)}>
        <Caret />
      </button>
      {open && (
        <Popover anchor={anchor} onClose={close}>
          <div className="wd-menu" style={{ maxHeight: 300, overflowY: 'auto', minWidth: width }}>
            {options.map((o) => (
              <MenuItem
                key={o}
                checked={o === value}
                onClick={() => {
                  close()
                  setText(null)
                  if (o !== value) onCommit(o)
                }}
              >
                {renderOption ? renderOption(o) : o}
              </MenuItem>
            ))}
          </div>
        </Popover>
      )}
    </span>
  )
}
