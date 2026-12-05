/**
 * Chart building blocks for the analytics pages (dataviz method): single-series marks in the validated data hue,
 * recessive hairline grid, selective direct labels, a hover/keyboard tooltip, and a data-table twin for every chart.
 * Colours come from CSS variables (viz.css + the app tokens), so light and dark themes switch with html.dark.
 */
import { useId, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type DotItemDotProps } from 'recharts'
import { cx } from '../../ui/primitives.tsx'
import './viz.css'

// ------------------------------------------------------------------------------------------ figure + table twin

export interface Column<T> {
  header: ReactNode
  cell: (row: T) => ReactNode
  numeric?: boolean
}

export function DataTable<T>({ caption, columns, rows, rowKey, className }: { caption: ReactNode; columns: Column<T>[]; rows: T[]; rowKey: (row: T, i: number) => string; className?: string }) {
  return (
    <div className={cx('overflow-x-auto', className)}>
      <table className="w-full min-w-max border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs text-ink-3">
            {columns.map((c, i) => (
              <th key={i} scope="col" className={cx('px-2 py-1.5 font-medium', c.numeric && 'text-right')}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={rowKey(r, ri)} className="border-b border-line last:border-0">
              {columns.map((c, ci) => (
                <td key={ci} className={cx('px-2 py-1.5 text-ink', c.numeric && 'text-right tabular-nums')}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** A chart with its title, a plain-language description, an optional legend and a toggleable data table. */
export function Figure({
  title,
  description,
  legend,
  table,
  children,
  level = 3,
  className,
  actions,
}: {
  title: ReactNode
  description?: ReactNode
  legend?: ReactNode
  table?: ReactNode
  children: ReactNode
  level?: 2 | 3
  className?: string
  actions?: ReactNode
}) {
  const id = useId()
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <figure aria-labelledby={id} className={cx('ldc-viz m-0 min-w-0', className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <H id={id} className={cx('font-semibold text-ink', level === 2 ? 'text-lg' : 'text-base')}>
            {title}
          </H>
          {description && <p className="mt-0.5 text-sm text-ink-2">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="mt-3">{children}</div>
      {legend && <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">{legend}</div>}
      {table && (
        <details className="group mt-3">
          <summary className="inline-flex cursor-pointer items-center gap-1 rounded text-sm font-medium text-brand hover:underline">
            <span className="group-open:hidden">Show data table</span>
            <span className="hidden group-open:inline">Hide data table</span>
          </summary>
          <div className="mt-2">{table}</div>
        </details>
      )}
    </figure>
  )
}

// ------------------------------------------------------------------------------------------ figures (no chart)

/** Stat tile: sentence-case label, proportional figure, optional note. */
export function Tile({ label, value, sub, className }: { label: ReactNode; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-xl border border-line bg-surface p-4', className)}>
      <p className="text-sm text-ink-2">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-ink">{value}</p>
      {sub && <p className="mt-1 text-xs text-ink-3">{sub}</p>}
    </div>
  )
}

/** Marks against the maximum, with a tick at the qualifying mark. Text beside it carries the numbers. */
export function MarksMeter({ marks, max, qualifying }: { marks: number | null | undefined; max: number; qualifying: number }) {
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`
  return (
    <div className="ldc-viz relative h-2.5" aria-hidden="true">
      <div className="absolute inset-0 rounded-full" style={{ background: 'var(--viz-1-track)' }} />
      {marks != null && marks > 0 && <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: pct(marks), background: 'var(--viz-1)' }} />}
      <div className="absolute -top-1 -bottom-1 w-0.5 rounded bg-ink" style={{ left: `calc(${pct(qualifying)} - 1px)` }} />
    </div>
  )
}

export interface BarRow {
  key: string
  label: ReactNode
  /** Shown under the label (small). */
  note?: ReactNode
  value: number
  display: string
}

/** Ranked horizontal bars (one hue), value at the tip. Rendered as a list, so the values are plain text. */
export function RankedBars({ rows, max, label }: { rows: BarRow[]; max?: number; label: string }) {
  const top = max ?? Math.max(...rows.map((r) => r.value), 0)
  return (
    <ul className="ldc-viz space-y-2.5" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,14rem)_1fr] sm:items-center">
          <div className="min-w-0 text-sm text-ink">
            {r.label}
            {r.note && <div className="text-xs text-ink-3">{r.note}</div>}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <div className="h-2.5 min-w-0 flex-1" aria-hidden="true">
              {r.value > 0 && <div className="h-full rounded-r" style={{ width: `${top > 0 ? Math.max(1.5, (r.value / top) * 100) : 0}%`, background: 'var(--viz-1)' }} />}
            </div>
            <span className="w-16 shrink-0 text-right text-sm font-medium text-ink tabular-nums">{r.display}</span>
          </div>
        </li>
      ))}
    </ul>
  )
}

export interface MeterRow {
  key: string
  label: ReactNode
  note?: ReactNode
  /** 0..1 */
  ratio: number
  display: string
}

/** Meter list: each row a ratio against its own whole, on a same-ramp track. */
export function MeterList({ rows, label }: { rows: MeterRow[]; label: string }) {
  return (
    <ul className="ldc-viz space-y-3" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,16rem)_1fr] sm:items-center">
          <div className="min-w-0 text-sm text-ink">
            {r.label}
            {r.note && <div className="text-xs text-ink-3">{r.note}</div>}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <div className="relative h-2 min-w-0 flex-1 rounded-full" style={{ background: 'var(--viz-1-track)' }} aria-hidden="true">
              {r.ratio > 0 && <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, r.ratio * 100)}%`, background: 'var(--viz-1)' }} />}
            </div>
            <span className="w-14 shrink-0 text-right text-sm font-medium text-ink tabular-nums">{r.display}</span>
          </div>
        </li>
      ))}
    </ul>
  )
}

// ------------------------------------------------------------------------------------------ tooltip

export interface Tip {
  title: string
  value: string
  lines?: string[]
}

function ChartTip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> }) {
  const tip = (payload?.[0]?.payload as { tip?: Tip } | undefined)?.tip
  if (!active || !tip) return null
  return (
    <div className="max-w-64 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="text-ink-2">{tip.title}</p>
      <p className="mt-1 flex items-center gap-2 text-sm font-semibold text-ink">
        <span className="inline-block h-0.5 w-3 rounded" style={{ background: 'var(--viz-1)' }} aria-hidden="true" />
        {tip.value}
      </p>
      {tip.lines?.map((l) => (
        <p key={l} className="mt-0.5 text-ink-2">
          {l}
        </p>
      ))}
    </div>
  )
}

const tick = { fill: 'var(--viz-tick)', fontSize: 12 }

// ------------------------------------------------------------------------------------------ line over attempts

export interface TrendPoint {
  /** Attempt number (1-based, chronological). */
  n: number
  value: number
  /** Drawn as a ring instead of a filled dot (secondary encoding, explained in the legend). */
  hollow?: boolean
  tip: Tip
}

/** One measure over attempts. Never pass fewer than two points: one point is a figure, not a trend. */
export function TrendChart({
  points,
  domain,
  ticks,
  format,
  reference,
  ariaLabel,
  height = 220,
  xMax,
}: {
  points: TrendPoint[]
  domain?: [number, number]
  ticks?: number[]
  format: (v: number) => string
  /** Threshold drawn as a dashed hairline; name it in the figure legend (ThresholdKey). */
  reference?: { value: number }
  ariaLabel: string
  height?: number
  xMax?: number
}) {
  const last = points.length - 1
  const maxN = xMax ?? Math.max(...points.map((p) => p.n))
  const renderDot = (p: DotItemDotProps) => {
    const { cx: x, cy: y, index } = p
    const point = p.payload as TrendPoint
    if (x == null || y == null) return <g key={index} />
    return (
      <g key={index}>
        {point.hollow ? (
          <circle cx={x} cy={y} r={4.5} fill="var(--c-surface)" stroke="var(--viz-1)" strokeWidth={2} />
        ) : (
          <circle cx={x} cy={y} r={5.5} fill="var(--viz-1)" stroke="var(--c-surface)" strokeWidth={2} />
        )}
        {index === last && (
          <text x={x} y={y - 12} textAnchor={x > 60 ? 'end' : 'start'} fill="var(--c-ink)" fontSize={12} fontWeight={600}>
            {format(point.value)}
          </text>
        )}
      </g>
    )
  }
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 20, right: 12, bottom: 4, left: 0 }} title={ariaLabel}>
          <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
          <XAxis
            dataKey="n"
            type="number"
            domain={[1, Math.max(2, maxN)]}
            allowDecimals={false}
            tick={tick}
            tickLine={false}
            axisLine={{ stroke: 'var(--viz-axis)' }}
            padding={{ left: 14, right: 14 }}
            label={{ value: 'Attempt', position: 'insideBottomRight', offset: -2, fill: 'var(--viz-tick)', fontSize: 11 }}
            height={34}
          />
          <YAxis domain={domain ?? [0, 'auto']} ticks={ticks} allowDecimals tick={tick} tickLine={false} axisLine={false} width={40} tickFormatter={(v: number) => format(v)} />
          {reference && (
            <ReferenceLine
              y={reference.value}
              stroke="var(--c-ink-2)"
              strokeDasharray="5 4"
              strokeWidth={1}
              ifOverflow="extendDomain"
            />
          )}
          <Tooltip content={ChartTip} cursor={{ stroke: 'var(--viz-axis)', strokeWidth: 1 }} isAnimationActive={false} />
          <Line
            dataKey="value"
            type="linear"
            stroke="var(--viz-1)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            dot={renderDot}
            activeDot={{ r: 6, fill: 'var(--viz-1)', stroke: 'var(--c-surface)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

// ------------------------------------------------------------------------------------------ columns over time

export interface ColumnDatum {
  key: string
  label: string
  value: number
  tip: Tip
}

/** One measure per period (day / week) as thin columns from a zero baseline. */
export function ColumnChart({
  data,
  format,
  ariaLabel,
  height = 200,
  tickEvery,
}: {
  data: ColumnDatum[]
  format: (v: number) => string
  ariaLabel: string
  height?: number
  tickEvery?: number
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barCategoryGap="20%" title={ariaLabel}>
          <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
          <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: 'var(--viz-axis)' }} interval={tickEvery ? tickEvery - 1 : 'preserveStartEnd'} minTickGap={8} height={28} />
          <YAxis allowDecimals={false} tick={tick} tickLine={false} axisLine={false} width={40} tickFormatter={(v: number) => format(v)} />
          <Tooltip content={ChartTip} cursor={{ fill: 'var(--c-surface-2)' }} isAnimationActive={false} />
          <Bar dataKey="value" fill="var(--viz-1)" radius={[4, 4, 0, 0]} maxBarSize={24} minPointSize={0} activeBar={{ fillOpacity: 0.75 }} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ------------------------------------------------------------------------------------------ legend keys

export function DotKey({ hollow, children }: { hollow?: boolean; children: ReactNode }) {
  return (
    <span className="ldc-viz inline-flex items-center gap-1.5">
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        {hollow ? <circle cx="6" cy="6" r="4" fill="var(--c-surface)" stroke="var(--viz-1)" strokeWidth="2" /> : <circle cx="6" cy="6" r="4.5" fill="var(--viz-1)" />}
      </svg>
      {children}
    </span>
  )
}

export function ThresholdKey({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden="true">
        <line x1="0" y1="3" x2="18" y2="3" stroke="var(--c-ink-2)" strokeWidth="1" strokeDasharray="5 4" />
      </svg>
      {children}
    </span>
  )
}
