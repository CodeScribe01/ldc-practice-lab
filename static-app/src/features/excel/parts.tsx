/** Excel-styled building blocks: ribbon buttons, drop-down menus, colour palette and dialog frame. */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { cx } from '../../ui/primitives.tsx'
import { STANDARD_COLORS, THEME_GRID, toHexColor } from './actions.ts'
import { IconCaret, IconLauncher } from './icons.tsx'

/** Ribbon controls keep the keyboard focus in the grid / cell editor. */
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

export function RibbonGroup({ label, children, onLauncher, launcherTitle, disabled }: { label: string; children: ReactNode; onLauncher?: () => void; launcherTitle?: string; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex h-full shrink-0 flex-col border-r border-[#dadada] px-1.5">
      <div className="flex flex-1 items-start gap-0.5 pt-1">{children}</div>
      <div className="relative flex h-[17px] items-center justify-center px-3 text-[11px] whitespace-nowrap text-[#666]">
        {label}
        {onLauncher && (
          <button
            type="button"
            title={launcherTitle ?? `${label} settings`}
            aria-label={launcherTitle ?? `${label} settings`}
            disabled={disabled}
            onMouseDown={keepFocus}
            onClick={onLauncher}
            className="absolute right-0 bottom-0.5 flex h-3.5 w-3.5 items-center justify-center hover:bg-[#cde6d6] disabled:opacity-40"
          >
            <IconLauncher />
          </button>
        )}
      </div>
    </div>
  )
}

interface BtnProps {
  icon?: ReactNode
  label?: ReactNode
  title?: string
  onClick?: () => void
  disabled?: boolean
  active?: boolean
  caret?: boolean
  className?: string
  ariaLabel?: string
}

const btnBase = 'inline-flex items-center rounded-[2px] border border-transparent text-[12px] text-[#262626] disabled:cursor-default disabled:opacity-40'
const btnHover = 'enabled:hover:border-[#c5e0cf] enabled:hover:bg-[#e3f1e8]'
const btnActive = 'border-[#9fcbb0] bg-[#cfe6d8]'

export function BigButton({ icon, label, title, onClick, disabled, active, caret, className, ariaLabel }: BtnProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={ariaLabel}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
      className={cx(btnBase, btnHover, active && btnActive, 'h-[66px] min-w-[44px] flex-col justify-start gap-0.5 px-1 pt-1 leading-[13px]', className)}
    >
      <span className="flex h-8 items-center">{icon}</span>
      <span className="text-center text-[11.5px]">{label}</span>
      {caret && <IconCaret />}
    </button>
  )
}

export function SmallButton({ icon, label, title, onClick, disabled, active, caret, className, ariaLabel }: BtnProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={ariaLabel ?? (typeof label === 'string' ? undefined : title)}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
      className={cx(btnBase, btnHover, active && btnActive, 'h-[22px] gap-1 px-1', className)}
    >
      {icon}
      {label && <span className="whitespace-nowrap">{label}</span>}
      {caret && <IconCaret />}
    </button>
  )
}

/** Closes a popover when the pointer goes down outside `ref`. */
function useOutside(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [ref, open, close])
}

/**
 * A button that opens a popover. With `onMain`, it is a split button: the main part runs `onMain`, the arrow
 * opens the menu (as Excel's Borders / Fill Color / Font Color buttons).
 */
export function DropButton({
  icon,
  label,
  title,
  disabled,
  big,
  onMain,
  menu,
  className,
  menuClassName,
  ariaLabel,
}: {
  icon?: ReactNode
  label?: ReactNode
  title: string
  disabled?: boolean
  big?: boolean
  onMain?: () => void
  menu: (close: () => void) => ReactNode
  className?: string
  menuClassName?: string
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const ref = useRef<HTMLDivElement>(null)
  const close = () => setOpen(false)
  useOutside(ref, open, close)
  // Menus are fixed-positioned so the horizontally scrolling ribbon does not clip them.
  const toggle = () => {
    if (!open && ref.current) {
      const r = ref.current.getBoundingClientRect()
      const maxLeft = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth - 250 : r.left
      setPos({ left: Math.max(0, Math.min(r.left, maxLeft)), top: r.bottom + 2 })
    }
    setOpen((o) => !o)
  }
  return (
    <div ref={ref} className="relative inline-flex">
      {onMain ? (
        <span className={cx('inline-flex rounded-[2px] border border-transparent', !disabled && 'hover:border-[#c5e0cf]')}>
          <button type="button" title={title} aria-label={ariaLabel ?? title} disabled={disabled} onMouseDown={keepFocus} onClick={onMain} className={cx(btnBase, btnHover, 'h-[20px] px-1')}>
            {icon}
            {label && <span className="ml-1 whitespace-nowrap">{label}</span>}
          </button>
          <button type="button" title={`${title} options`} aria-label={`${ariaLabel ?? title} options`} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onMouseDown={keepFocus} onClick={toggle} className={cx(btnBase, btnHover, 'h-[20px] px-0.5')}>
            <IconCaret />
          </button>
        </span>
      ) : big ? (
        <button type="button" title={title} aria-label={ariaLabel} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onMouseDown={keepFocus} onClick={toggle} className={cx(btnBase, btnHover, open && btnActive, 'h-[66px] min-w-[44px] flex-col justify-start gap-0.5 px-1 pt-1 leading-[13px]', className)}>
          <span className="flex h-8 items-center">{icon}</span>
          <span className="text-center text-[11.5px]">{label}</span>
          <IconCaret />
        </button>
      ) : (
        <button type="button" title={title} aria-label={ariaLabel} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onMouseDown={keepFocus} onClick={toggle} className={cx(btnBase, btnHover, open && btnActive, 'h-[22px] gap-1 px-1', className)}>
          {icon}
          {label && <span className="whitespace-nowrap">{label}</span>}
          <IconCaret />
        </button>
      )}
      {open && (
        <div role="menu" style={{ left: pos.left, top: pos.top }} className={cx('fixed z-[60] max-h-[70vh] min-w-[180px] overflow-y-auto border border-[#c6c6c6] bg-white py-1 text-[12px] text-[#262626] shadow-[2px_3px_6px_rgba(0,0,0,0.2)]', menuClassName)}>
          {menu(close)}
        </div>
      )}
    </div>
  )
}

export function MenuItem({ icon, label, onClick, disabled, checked, hint, title }: { icon?: ReactNode; label: ReactNode; onClick: () => void; disabled?: boolean; checked?: boolean; hint?: ReactNode; title?: string }) {
  return (
    <button
      type="button"
      role="menuitem"
      title={title}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
      className="flex w-full items-center gap-2 px-2 py-[3px] text-left whitespace-nowrap enabled:hover:bg-[#e3f1e8] disabled:opacity-40"
    >
      <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center', checked && 'border border-[#9fcbb0] bg-[#cfe6d8]')}>{icon ?? (checked ? '✓' : null)}</span>
      <span className="flex-1">{label}</span>
      {hint && <span className="text-[11px] text-[#777]">{hint}</span>}
    </button>
  )
}

export function MenuHeading({ children }: { children: ReactNode }) {
  return <div className="mx-1 my-0.5 bg-[#eee] px-2 py-[2px] text-[11.5px] font-semibold text-[#444]">{children}</div>
}

export function MenuSeparator() {
  return <div className="my-1 border-t border-[#e1e1e1]" />
}

/** Theme + standard colour palette (Office-style) with an Automatic / No Fill entry and More Colors. */
export function ColorPalette({ autoLabel, onPick }: { autoLabel: string; onPick: (hex: string | undefined) => void }) {
  return (
    <div className="w-[208px] px-2 py-1">
      <button type="button" onMouseDown={keepFocus} onClick={() => onPick(undefined)} className="mb-1 flex w-full items-center gap-2 px-1 py-[3px] text-left hover:bg-[#e3f1e8]">
        <span className="h-3.5 w-3.5 border border-[#999] bg-white" />
        {autoLabel}
      </button>
      <div className="mb-0.5 bg-[#eee] px-1 text-[11px] font-semibold text-[#444]">Theme Colors</div>
      <div className="grid grid-cols-10 gap-x-[3px]">
        {THEME_GRID.map((row, ri) =>
          row.map((c) => (
            <button
              key={`${ri}-${c.name}`}
              type="button"
              title={c.name}
              aria-label={c.name}
              onMouseDown={keepFocus}
              onClick={() => onPick(c.hex)}
              className={cx('h-[14px] w-[14px] border border-[#d0d0d0] hover:outline hover:outline-[#e48f1f]', ri === 0 ? 'mb-1' : '')}
              style={{ background: c.hex }}
            />
          )),
        )}
      </div>
      <div className="mt-1 mb-0.5 bg-[#eee] px-1 text-[11px] font-semibold text-[#444]">Standard Colors</div>
      <div className="grid grid-cols-10 gap-x-[3px]">
        {STANDARD_COLORS.map((c) => (
          <button key={c.hex} type="button" title={c.name} aria-label={c.name} onMouseDown={keepFocus} onClick={() => onPick(c.hex)} className="h-[14px] w-[14px] border border-[#d0d0d0] hover:outline hover:outline-[#e48f1f]" style={{ background: c.hex }} />
        ))}
      </div>
      <label className="mt-1 flex cursor-pointer items-center gap-2 px-1 py-[3px] hover:bg-[#e3f1e8]">
        <span className="h-3.5 w-3.5 bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" />
        More Colors…
        <input
          type="color"
          className="sr-only"
          onChange={(e) => {
            const hex = toHexColor(e.target.value)
            if (hex) onPick(hex)
          }}
        />
      </label>
    </div>
  )
}

// ------------------------------------------------------------------------------------------ dialogs

export function DlgButton({ children, onClick, primary, disabled }: { children: ReactNode; onClick: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cx('h-[23px] min-w-[75px] border bg-[#f6f6f6] px-3 text-[12px] text-[#222] hover:border-[#5c9e77] hover:bg-[#e3f1e8] disabled:opacity-50', primary ? 'border-[#217346]' : 'border-[#adadad]')}
    >
      {children}
    </button>
  )
}

/**
 * Modal dialog drawn inside the simulator (so the exam key rules still apply). Enter = OK, Esc = Cancel.
 */
export function ExcelDialog({ title, children, onOk, onCancel, width = 420, okLabel = 'OK', extraButtons, okDisabled, noCancel }: { title: string; children: ReactNode; onOk: () => void; onCancel: () => void; width?: number; okLabel?: string; extraButtons?: ReactNode; okDisabled?: boolean; noCancel?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus], input:not([type=hidden]):not([disabled]), select, button[data-ok]')
    first?.focus()
    if (first instanceof HTMLInputElement && first.type === 'text') first.select()
  }, [])
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation()
    const t = e.target as HTMLElement
    if (e.key === 'Escape') {
      e.preventDefault()
      onCancel()
    } else if (e.key === 'Enter' && t.tagName !== 'BUTTON' && t.tagName !== 'TEXTAREA' && !okDisabled) {
      e.preventDefault()
      onOk()
    }
  }
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/15" onMouseDown={(e) => e.stopPropagation()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKeyDown} className="max-h-[95%] overflow-auto border border-[#8f8f8f] bg-white text-[12px] text-[#222] shadow-[0_6px_24px_rgba(0,0,0,0.3)]" style={{ width }}>
        <div className="flex h-8 items-center justify-between pl-3">
          <span className="text-[13px]">{title}</span>
          <button type="button" aria-label="Close" onClick={onCancel} className="flex h-8 w-9 items-center justify-center text-[14px] text-[#555] hover:bg-[#e81123] hover:text-white">
            ✕
          </button>
        </div>
        <div className="px-4 pb-2">{children}</div>
        <div className="flex justify-end gap-2 px-4 pt-1 pb-3">
          {extraButtons}
          <span className="flex-1" />
          <DlgButton primary onClick={onOk} disabled={okDisabled}>
            <span data-ok>{okLabel}</span>
          </DlgButton>
          {!noCancel && <DlgButton onClick={onCancel}>Cancel</DlgButton>}
        </div>
      </div>
    </div>
  )
}

export function DlgTabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string }> }) {
  return (
    <div role="tablist" className="mb-2 flex border-b border-[#c6c6c6]">
      {items.map((it) => (
        <button
          key={it.value}
          type="button"
          role="tab"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cx('-mb-px border px-3 py-1 text-[12px]', value === it.value ? 'border-[#c6c6c6] border-b-white bg-white' : 'border-transparent text-[#444] hover:text-[#217346]')}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

export function Fieldset({ legend, children, className }: { legend: string; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cx('mb-2 border border-[#d5d5d5] px-2 pt-0 pb-2', className)}>
      <legend className="px-1 text-[12px] text-[#217346]">{legend}</legend>
      {children}
    </fieldset>
  )
}

export const dlgInput = 'h-[22px] border border-[#ababab] bg-white px-1 text-[12px] focus:border-[#217346] focus:outline-none'
