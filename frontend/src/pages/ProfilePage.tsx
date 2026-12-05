import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { ApiError, post, put } from '../lib/api.ts'
import { meKey, useUser } from '../lib/auth.tsx'
import { fmtDate, fmtMarks } from '../lib/format.ts'
import { useExamCycle } from '../lib/queries.ts'
import { applyTheme } from '../lib/theme.ts'
import type { Me, Profile } from '../lib/types.ts'
import { Alert, Button, Card, Field, Input, PageHeader, Select } from '../ui/primitives.tsx'
import { FontSetup } from '../features/typing/FontSetup.tsx'

export default function ProfilePage() {
  const me = useUser()
  const qc = useQueryClient()
  const cycle = useExamCycle()
  const relax = cycle.data?.config.relaxation
  const [name, setName] = useState(me.displayName)
  const [p, setP] = useState<Profile>(me.profile)
  const save = useMutation({
    mutationFn: () => put<Me>('/profile', { displayName: name, ...p, category: p.category ?? '' }),
    onSuccess: (m) => {
      qc.setQueryData(meKey, m)
      applyTheme(m.profile.theme)
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
  const fe = (save.error as ApiError | null)?.fieldErrors ?? {}
  const categories = ['GEN', 'OBC', 'MBC', 'EWS', ...(relax?.categories ?? ['SC', 'ST'])].filter((c, i, a) => a.indexOf(c) === i)
  const eligible = !!p.category && (relax?.categories ?? []).includes(p.category)
  const example = relax && relax.upToPercent > 0 ? relaxedExample(9, 25, relax.upToPercent, relax.interpretation) : null

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Profile" subtitle={`${me.email} · member since ${fmtDate(me.createdAt)}`} />

      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <Field label="Name" error={fe.displayName?.[0]}>
            {(id) => <Input id={id} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Lesson language">
              {(id) => (
                <Select id={id} value={p.preferredLanguage} onChange={(e) => setP({ ...p, preferredLanguage: e.target.value as 'en' | 'hi' })}>
                  <option value="en">English</option>
                  <option value="hi">हिंदी</option>
                </Select>
              )}
            </Field>
            <Field label="Theme">
              {(id) => (
                <Select id={id} value={p.theme} onChange={(e) => setP({ ...p, theme: e.target.value as Profile['theme'] })}>
                  <option value="system">Same as my device</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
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

      <Card>
        <h2 className="mb-3 font-semibold text-ink">DevLys 010 font</h2>
        <FontSetup />
      </Card>

      <ChangePassword />
    </div>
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
    <Card>
      <h2 className="mb-3 font-semibold text-ink">Change password</h2>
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
  )
}
