/** Small visual building blocks shared by the administrator screens. */
import type { ReactNode, TextareaHTMLAttributes } from 'react'
import { ApiError } from '../../lib/api.ts'
import { Alert, Badge, Button, cx, inputClass, Modal } from '../../ui/primitives.tsx'
import { authenticityInfo, paperTypeLabel } from './adminLib.ts'

export function AuthenticityBadge({ value }: { value: string }) {
  const a = authenticityInfo(value)
  return (
    <Badge tone={a.tone} title={a.label}>
      {a.short}
    </Badge>
  )
}

export function PaperTypeBadge({ value }: { value: string }) {
  return <Badge tone={value === 'PreviousYear' ? 'warn' : value === 'OfficialSample' ? 'info' : 'neutral'}>{paperTypeLabel(value)}</Badge>
}

/** Shows an API error: its message plus any field errors (or the list of validation errors some endpoints return). */
export function ErrorAlert({ error, title, className }: { error: unknown; title?: string; className?: string }) {
  if (!error) return null
  let message = 'Something went wrong.'
  let items: string[] = []
  if (error instanceof ApiError) {
    const fe: unknown = error.fieldErrors
    if (Array.isArray(fe)) {
      // PUT /admin/papers/{slug} returns { errors: string[] }: api.ts files these under fieldErrors.
      items = fe.map(String)
      message = error.code === 'validation' ? 'The paper did not pass validation.' : error.message
    } else {
      message = error.message
      items = Object.entries(error.fieldErrors).flatMap(([field, msgs]) => msgs.map((m) => (field ? `${field}: ${m}` : m)))
    }
    if (error.status) message += ` (HTTP ${error.status})`
  } else if (error instanceof Error) {
    message = error.message
  }
  return (
    <Alert tone="bad" title={title ?? message} className={className}>
      {title && <p>{message}</p>}
      {items.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {items.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}
    </Alert>
  )
}

/** Errors and warnings of a validation report. */
export function ReportView({ errors, warnings, okText, heading }: { errors: string[]; warnings: string[]; okText?: string; heading?: ReactNode }) {
  return (
    <div className="space-y-2">
      {heading && <p className="text-sm font-medium text-ink">{heading}</p>}
      {errors.length === 0 && okText && <Alert tone="good" title={okText} />}
      {errors.length > 0 && (
        <Alert tone="bad" title={`${errors.length} error${errors.length === 1 ? '' : 's'}`}>
          <ul className="list-disc space-y-0.5 pl-5">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert tone="warn" title={`${warnings.length} warning${warnings.length === 1 ? '' : 's'}`}>
          <ul className="list-disc space-y-0.5 pl-5">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  )
}

export function TextArea({ mono, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { mono?: boolean }) {
  return <textarea spellCheck={false} {...rest} className={cx(inputClass, 'min-h-24 leading-relaxed', mono && 'font-mono text-xs', className)} />
}

export function Checkbox({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx('flex items-start gap-2 text-sm text-ink', disabled && 'opacity-60')}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs text-ink-3">{hint}</span>}
      </span>
    </label>
  )
}

/** On/off switch for list rows (publish / activate). */
export function Switch({ checked, onChange, label, busy }: { checked: boolean; onChange: (v: boolean) => void; label: string; busy?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={busy}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50',
        checked ? 'border-brand bg-brand' : 'border-line-strong bg-surface-2',
      )}
    >
      <span className={cx('inline-block h-4 w-4 rounded-full bg-surface shadow transition-transform', checked ? 'translate-x-4' : 'translate-x-0.5')} />
    </button>
  )
}

export function ConfirmModal({
  open,
  title,
  children,
  confirmLabel,
  danger,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: ReactNode
  children: ReactNode
  confirmLabel: string
  danger?: boolean
  busy?: boolean
  error?: unknown
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-ink-2">
        {children}
        <ErrorAlert error={error} />
      </div>
    </Modal>
  )
}

/** Responsive table wrapper. */
export function TableWrap({ children, label, minWidth = 'min-w-160' }: { children: ReactNode; label: string; minWidth?: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface" role="region" aria-label={label} tabIndex={0}>
      <table className={cx('w-full text-left text-sm', minWidth)}>{children}</table>
    </div>
  )
}

export const th = 'border-b border-line bg-surface-2 px-3 py-2 text-xs font-semibold tracking-wide text-ink-3 uppercase'
export const td = 'border-b border-line px-3 py-2 align-top'
