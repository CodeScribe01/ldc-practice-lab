import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { ApiError, post, put } from '../lib/api.ts'
import {
  accents,
  brightnessLevels,
  resetAppearance,
  setAppearance,
  textSizes,
  useAppearance,
  type Appearance,
} from '../lib/appearance.ts'
import { meKey, useUser } from '../lib/auth.tsx'
import { fmtDate, fmtMarks } from '../lib/format.ts'
import { useExamCycle } from '../lib/queries.ts'
import { applyTheme, useThemeChoice, type ThemeChoice } from '../lib/theme.ts'
import type { Me, Profile } from '../lib/types.ts'
import { Alert, Badge, Button, Card, cx, Field, Input, Segmented, Select } from '../ui/primitives.tsx'
import { FontSetup } from '../features/typing/FontSetup.tsx'

const sections = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'profile', label: 'Profile' },
  { id: 'font', label: 'Hindi font' },
  { id: 'password', label: 'Password' },
]

export default function SettingsPage() {
  const me = useUser()
  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Settings</h1>
        <p className="mt-1 text-sm text-ink-2">
          {me.email} · member since {fmtDate(me.createdAt)}
        </p>
      </header>
      <div className="grid items-start gap-8 xl:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="hidden xl:sticky xl:top-8 xl:block">
          <ul className="space-y-0.5 text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block rounded-md px-3 py-1.5 text-ink-2 hover:bg-surface hover:text-ink">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-8">
          <AppearanceSettings />
          <ProfileSettings />
          <section id="font" aria-labelledby="font-title" className="scroll-mt-6">
            <SectionTitle id="font-title" title="Hindi font" text="Paper 1 is typed in the DevLys 010 font. The app does not ship the font; set it up here." />
            <Card>
              <FontSetup />
            </Card>
          </section>
          <ChangePassword />
        </div>
      </div>
    </div>
  )
}

function SectionTitle({ id, title, text, action }: { id: string; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id={id} className="text-lg font-semibold text-ink">
          {title}
        </h2>
        {text && <p className="mt-0.5 max-w-3xl text-sm text-ink-2">{text}</p>}
      </div>
      {action}
    </div>
  )
}

/** One setting: label and help on the left, the control on the right. */
function Row({ label, help, children, labelId }: { label: string; help?: ReactNode; children: ReactNode; labelId: string }) {
  return (
    <div className="grid gap-3 py-5 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:gap-8">
      <div>
        <p id={labelId} className="text-sm font-medium text-ink">
          {label}
        </p>
        {help && <p className="mt-0.5 text-xs text-ink-3">{help}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** Brightness samples use fixed colours (they show what each level looks like, whatever is active now). */
const brightnessSample: Record<number, { canvas: string; surface: string; line: string }> = {
  0: { canvas: '#dcdfe4', surface: '#e8ebee', line: '#c5cbd3' },
  1: { canvas: '#e3e6ea', surface: '#eef0f3', line: '#cdd2d9' },
  2: { canvas: '#e9ecef', surface: '#f4f5f7', line: '#d6dadf' },
  3: { canvas: '#f0f2f4', surface: '#fafafb', line: '#dce1e6' },
  4: { canvas: '#f4f6f8', surface: '#ffffff', line: '#dbe2e8' },
}

function AppearanceSettings() {
  const a = useAppearance()
  const theme = useThemeChoice()
  const qc = useQueryClient()
  const set = (patch: Partial<Appearance>) => setAppearance(patch)
  const setTheme = (c: ThemeChoice) => {
    applyTheme(c)
    put<Me>('/profile', { theme: c })
      .then((m) => qc.setQueryData(meKey, m))
      .catch(() => undefined)
  }
  const id = useId()
  const l = (k: string) => `${id}-${k}`

  return (
    <section id="appearance" aria-labelledby="appearance-title" className="scroll-mt-6">
      <SectionTitle
        id="appearance-title"
        title="Appearance"
        text="Changes apply at once. Theme is saved with your account; the rest is kept on this device only. Test screens keep the exam's own text size and spacing."
        action={
          <Button variant="secondary" size="sm" onClick={resetAppearance}>
            Reset to defaults
          </Button>
        }
      />
      <Card className="divide-y divide-line p-6">
        <Row labelId={l('theme')} label="Theme" help="Same as my device follows the system setting.">
          <Segmented
            labelledBy={l('theme')}
            value={theme.choice}
            onChange={setTheme}
            options={[
              { value: 'system', label: 'Same as my device' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </Row>

        <Row labelId={l('bright')} label="Brightness" help={theme.dark ? 'For the light theme. Switch to Light to see it.' : 'How bright the light theme is. Soft is the default.'}>
          <div role="radiogroup" aria-labelledby={l('bright')} className="grid max-w-2xl grid-cols-5 gap-2">
            {brightnessLevels.map((b) => {
              const sample = brightnessSample[b.value]
              const on = a.brightness === b.value
              return (
                <label key={b.value} className="relative block cursor-pointer">
                  <input type="radio" name={l('bright-r')} className="peer sr-only" checked={on} onChange={() => set({ brightness: b.value })} />
                  <span
                    className={cx(
                      'block rounded-lg border-2 p-1.5 peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2',
                      on ? 'border-brand' : 'border-transparent hover:border-line-strong',
                    )}
                  >
                    <span aria-hidden="true" className="block h-12 rounded-md p-1.5" style={{ background: sample.canvas, boxShadow: `inset 0 0 0 1px ${sample.line}` }}>
                      <span className="block h-full rounded" style={{ background: sample.surface, boxShadow: `0 0 0 1px ${sample.line}` }} />
                    </span>
                    <span className={cx('mt-1.5 block text-center text-xs', on ? 'font-semibold text-ink' : 'text-ink-2')}>{b.label}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </Row>

        <Row labelId={l('accent')} label="Accent colour" help="Buttons, links and highlights.">
          <div role="radiogroup" aria-labelledby={l('accent')} className="flex flex-wrap gap-3">
            {accents.map((c) => {
              const on = a.accent === c.value
              return (
                <label key={c.value} className="cursor-pointer" title={c.label}>
                  <input type="radio" name={l('accent-r')} className="peer sr-only" checked={on} onChange={() => set({ accent: c.value })} />
                  <span
                    className={cx(
                      'flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm peer-focus-visible:ring-2 peer-focus-visible:ring-brand',
                      on ? 'border-ink bg-surface font-medium text-ink' : 'border-line text-ink-2 hover:border-line-strong',
                    )}
                  >
                    <span aria-hidden="true" className="h-6 w-6 rounded-full" style={{ background: c.swatch }} />
                    {c.label}
                  </span>
                </label>
              )
            })}
          </div>
        </Row>

        <Row labelId={l('text')} label="Text size" help="Scales text and spacing across the app.">
          <Segmented
            labelledBy={l('text')}
            value={a.textSize}
            onChange={(v) => set({ textSize: v })}
            options={textSizes.map((t) => ({
              value: t.value,
              title: `${t.px}px`,
              label: (
                <>
                  <span aria-hidden="true" style={{ fontSize: t.px }} className="leading-none font-semibold">
                    Aa
                  </span>
                  {t.label}
                </>
              ),
            }))}
          />
        </Row>

        <Row labelId={l('density')} label="Density" help="Compact fits more on the screen.">
          <Segmented
            labelledBy={l('density')}
            value={a.density}
            onChange={(v) => set({ density: v })}
            options={[
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'compact', label: 'Compact' },
            ]}
          />
        </Row>

        <Row labelId={l('nav')} label="Navigation" help="Small screens always use the top bar and menu.">
          <div className="flex flex-wrap items-center gap-4">
            <Segmented
              labelledBy={l('nav')}
              value={a.nav}
              onChange={(v) => set({ nav: v })}
              options={[
                { value: 'sidebar', label: <NavSketch kind="sidebar" label="Sidebar" /> },
                { value: 'top', label: <NavSketch kind="top" label="Top bar" /> },
              ]}
            />
          </div>
        </Row>

        <Row labelId={l('side')} label="Sidebar colour" help={a.nav === 'sidebar' ? 'Dark keeps the menu apart from the page.' : 'Used when the sidebar is on.'}>
          <Segmented
            labelledBy={l('side')}
            value={a.sidebar}
            onChange={(v) => set({ sidebar: v })}
            disabled={a.nav !== 'sidebar'}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
            ]}
          />
        </Row>

        <Row labelId={l('motion')} label="Motion" help="Reduce turns off animations, such as spinners and transitions.">
          <Segmented
            labelledBy={l('motion')}
            value={a.motion}
            onChange={(v) => set({ motion: v })}
            options={[
              { value: 'system', label: 'Same as my device' },
              { value: 'reduce', label: 'Reduce' },
            ]}
          />
        </Row>

        <Row labelId={l('preview')} label="Preview" help="How cards, marks and buttons look with these settings.">
          <Preview />
        </Row>
      </Card>
    </section>
  )
}

function NavSketch({ kind, label }: { kind: 'sidebar' | 'top'; label: string }) {
  return (
    <>
      <span aria-hidden="true" className="flex h-6 w-9 overflow-hidden rounded border border-line-strong bg-canvas">
        {kind === 'sidebar' ? <span className="h-full w-2.5 bg-side" /> : <span className="h-1.5 w-full bg-ink-3" />}
      </span>
      {label}
    </>
  )
}

function Preview() {
  return (
    <div className="max-w-xl rounded-xl bg-canvas p-4 ring-1 ring-line">
      <div className="rounded-lg border border-line bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-ink-3">Paper 2</p>
            <p className="font-semibold text-ink">English typing</p>
          </div>
          <Badge tone="good">Qualifying</Badge>
        </div>
        <p className="mt-3 text-2xl font-semibold text-ink tabular-nums">
          11.5 <span className="text-sm font-normal text-ink-3">/ 25 sample</span>
        </p>
        <div className="relative mt-2 h-2 rounded-full bg-surface-2" aria-hidden="true">
          <div className="absolute inset-y-0 left-0 w-[46%] rounded-full bg-brand" />
          <div className="absolute -top-1 -bottom-1 left-[36%] w-0.5 rounded bg-ink" />
        </div>
        <p className="mt-2 text-sm text-ink-2">Secondary text looks like this, and links like <span className="font-medium text-brand underline">this</span>.</p>
        <div className="mt-3 flex gap-2">
          <Button size="sm" tabIndex={-1}>
            Start set 05
          </Button>
          <Button size="sm" variant="secondary" tabIndex={-1}>
            See all levels
          </Button>
        </div>
      </div>
    </div>
  )
}

function ProfileSettings() {
  const me = useUser()
  const qc = useQueryClient()
  const cycle = useExamCycle()
  const theme = useThemeChoice()
  const relax = cycle.data?.config.relaxation
  const [name, setName] = useState(me.displayName)
  const [p, setP] = useState<Profile>(me.profile)
  const save = useMutation({
    // The theme is set in Appearance; send the current one so saving the profile never undoes it.
    mutationFn: () => put<Me>('/profile', { displayName: name, ...p, theme: theme.choice, category: p.category ?? '' }),
    onSuccess: (m) => {
      qc.setQueryData(meKey, m)
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
  const fe = (save.error as ApiError | null)?.fieldErrors ?? {}
  const categories = ['GEN', 'OBC', 'MBC', 'EWS', ...(relax?.categories ?? ['SC', 'ST'])].filter((c, i, a) => a.indexOf(c) === i)
  const eligible = !!p.category && (relax?.categories ?? []).includes(p.category)
  const example = relax && relax.upToPercent > 0 ? relaxedExample(9, 25, relax.upToPercent, relax.interpretation) : null

  return (
    <section id="profile" aria-labelledby="profile-title" className="scroll-mt-6">
      <SectionTitle id="profile-title" title="Profile" />
      <Card className="p-6">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Name" error={fe.displayName?.[0]}>
              {(id) => <Input id={id} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <Field label="Lesson language">
              {(id) => (
                <Select id={id} value={p.preferredLanguage} onChange={(e) => setP({ ...p, preferredLanguage: e.target.value as 'en' | 'hi' })}>
                  <option value="en">English</option>
                  <option value="hi">हिंदी</option>
                </Select>
              )}
            </Field>
            <Field label="Daily practice goal">
              {(id) => (
                <Select id={id} value={p.dailyGoalMinutes} onChange={(e) => setP({ ...p, dailyGoalMinutes: Number(e.target.value) })}>
                  {[15, 30, 45, 60, 90, 120, 180].map((m) => (
                    <option key={m} value={m}>
                      {m} minutes
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <fieldset className="space-y-3 rounded-lg border border-line p-4">
            <legend className="px-1 text-sm font-medium text-ink">Category and qualifying-mark relaxation</legend>
            <Field label="Category (optional)" hint="Only used to show qualifying marks with a relaxation, if you turn it on below.">
              {(id) => (
                <Select id={id} value={p.category ?? ''} onChange={(e) => setP({ ...p, category: e.target.value || null, applyRelaxation: e.target.value ? p.applyRelaxation : false })}>
                  <option value="">Not stated</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {relax && (
              <Alert tone={relax.verified ? 'info' : 'warn'} title={relax.verified ? 'Relaxation rule' : 'Unverified rule — check the official notice'}>
                <p>
                  Configured: up to {relax.upToPercent}% relaxation for {relax.categories.join(', ')} ({relax.interpretation === 'percentage-points-of-max' ? 'percentage points of the maximum marks' : relax.interpretation}).
                  {example && ` Example: ${example}.`}
                </p>
                {relax.note && <p className="mt-1">{relax.note}</p>}
                <p className="mt-1">Off by default. The general qualifying mark is always shown alongside.</p>
              </Alert>
            )}
            <label className="flex items-start gap-3 text-sm text-ink">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-brand"
                checked={p.applyRelaxation}
                disabled={!eligible}
                onChange={(e) => setP({ ...p, applyRelaxation: e.target.checked })}
              />
              <span>
                Show my qualifying marks with this relaxation
                {!eligible && <span className="block text-xs text-ink-3">Available when your category is one of {relax?.categories.join(', ') ?? 'the configured categories'}.</span>}
              </span>
            </label>
          </fieldset>

          {save.error && !Object.keys(fe).length && <Alert tone="bad">{(save.error as Error).message}</Alert>}
          {save.isSuccess && <Alert tone="good">Saved.</Alert>}
          <Button type="submit" busy={save.isPending}>
            Save profile
          </Button>
        </form>
      </Card>
    </section>
  )
}


function relaxedExample(q: number, max: number, pct: number, interpretation: string) {
  if (interpretation === 'percentage-points-of-max') return `${q}/${max} becomes ${fmtMarks(q - (max * pct) / 100)}/${max}`
  return `${q}/${max} becomes ${fmtMarks(q * (1 - pct / 100))}/${max}`
}

function ChangePassword() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [state, setState] = useState<{ busy: boolean; ok: boolean; error: string | null }>({ busy: false, ok: false, error: null })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (next !== confirm) {
      setState({ busy: false, ok: false, error: 'The new passwords do not match.' })
      return
    }
    setState({ busy: true, ok: false, error: null })
    try {
      await post('/auth/change-password', { currentPassword: current, newPassword: next })
      setState({ busy: false, ok: true, error: null })
      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (err) {
      const a = err as ApiError
      setState({ busy: false, ok: false, error: a.fieldErrors?.password?.join(' ') ?? a.message })
    }
  }
  return (
    <section id="password" aria-labelledby="password-title" className="scroll-mt-6">
      <SectionTitle id="password-title" title="Password" />
      <Card className="p-6">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-3">
        <Field label="Current password">{(id) => <Input id={id} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
        <Field label="New password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}</Field>
        <Field label="Confirm new password">{(id) => <Input id={id} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
        <div className="sm:col-span-3">
          {state.error && <Alert tone="bad" className="mb-3">{state.error}</Alert>}
          {state.ok && <Alert tone="good" className="mb-3">Password changed.</Alert>}
          <Button type="submit" busy={state.busy} disabled={!current || !next || !confirm}>
            Change password
          </Button>
        </div>
      </form>
      </Card>
    </section>
  )
}
