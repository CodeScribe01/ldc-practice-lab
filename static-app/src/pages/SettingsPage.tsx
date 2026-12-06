import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { put } from '../lib/api.ts'
import { meKey, useUser } from '../lib/auth.tsx'
import { fmtDate, fmtDateTime, fmtMarks } from '../lib/format.ts'
import { useExamCycle } from '../lib/queries.ts'
import { applyTheme } from '../lib/theme.ts'
import type { Me, Profile } from '../lib/types.ts'
import { backupFileName, BackupError, clearAllAttempts, exportBackup, importBackup, parseBackup, recordCounts, type BackupFile } from '../local/backup.ts'
import { isMemoryOnly, requestPersistence } from '../local/db.ts'
import { Alert, Button, Card, Field, Input, Modal, PageHeader, Select } from '../ui/primitives.tsx'
import { FontSetup } from '../features/typing/FontSetup.tsx'

export default function SettingsPage() {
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
      void qc.invalidateQueries()
    },
  })
  const categories = ['GEN', 'OBC', 'MBC', 'EWS', ...(relax?.categories ?? ['SC', 'ST'])].filter((c, i, a) => a.indexOf(c) === i)
  const eligible = !!p.category && (relax?.categories ?? []).includes(p.category)
  const example = relax && relax.upToPercent > 0 ? relaxedExample(9, 25, relax.upToPercent, relax.interpretation) : null

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" subtitle={`Your practice data is stored in this browser on this device · since ${fmtDate(me.createdAt)}`} />

      <BackupCard />

      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <h2 className="font-semibold text-ink">Candidate</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" hint="Shown on the dashboard and result sheets.">
              {(id) => <Input id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}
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

          {save.error && <Alert tone="bad">{(save.error as Error).message}</Alert>}
          {save.isSuccess && <Alert tone="good">Saved.</Alert>}
          <Button type="submit" busy={save.isPending}>
            Save settings
          </Button>
        </form>
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold text-ink">DevLys 010 font</h2>
        <FontSetup />
      </Card>
    </div>
  )
}

function relaxedExample(q: number, max: number, pct: number, interpretation: string) {
  if (interpretation === 'percentage-points-of-max') return `${q}/${max} becomes ${fmtMarks(q - (max * pct) / 100)}/${max}`
  return `${q}/${max} becomes ${fmtMarks(q * (1 - pct / 100))}/${max}`
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function BackupCard() {
  const qc = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const counts = useQuery({ queryKey: ['local-counts'], queryFn: recordCounts })
  const storage = useQuery({
    queryKey: ['local-storage'],
    queryFn: async () => ({ memoryOnly: await isMemoryOnly(), persisted: await requestPersistence() }),
    staleTime: Infinity,
  })
  const [pending, setPending] = useState<{ file: BackupFile; name: string } | null>(null)
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const afterChange = () => qc.invalidateQueries()

  const exportNow = useMutation({
    mutationFn: async () => {
      const data = await exportBackup()
      download(backupFileName(), JSON.stringify(data, null, 1))
      return data
    },
    onSuccess: (d) => setMessage({ tone: 'good', text: `Backup saved: ${d.typing.length} typing, ${d.efficiency.length} Word/Excel and ${d.exams.length} full-exam attempts.` }),
    onError: (e) => setMessage({ tone: 'bad', text: `Backup failed: ${(e as Error).message}` }),
  })

  const restore = useMutation({
    mutationFn: ({ file, mode }: { file: BackupFile; mode: 'replace' | 'merge' }) => importBackup(file, mode),
    onSuccess: async (c, v) => {
      setPending(null)
      setMessage({
        tone: 'good',
        text: `${v.mode === 'replace' ? 'Restored' : 'Merged'} ${c.typing} typing, ${c.efficiency} Word/Excel and ${c.exams} full-exam attempts from the backup.`,
      })
      if (v.mode === 'replace') location.reload()
      else await afterChange()
    },
    onError: (e) => setMessage({ tone: 'bad', text: `Restore failed: ${(e as Error).message}` }),
  })

  const clear = useMutation({
    mutationFn: clearAllAttempts,
    onSuccess: async () => {
      setConfirmClear(false)
      setMessage({ tone: 'good', text: 'All attempts were deleted from this browser.' })
      await afterChange()
    },
  })

  const pick = async (f: File | undefined) => {
    if (!f) return
    setMessage(null)
    try {
      setPending({ file: parseBackup(await f.text()), name: f.name })
    } catch (e) {
      setMessage({ tone: 'bad', text: e instanceof BackupError ? e.message : `The file could not be read: ${(e as Error).message}` })
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <Card>
      <h2 className="font-semibold text-ink">Your data and backups</h2>
      <p className="mt-1 text-sm text-ink-2">
        Everything you do here is saved automatically in this browser (IndexedDB) and stays after you close or refresh the page. Nothing is sent anywhere. Clearing the browser's
        site data, using a private window or switching to another browser or device starts afresh, so download a backup regularly and restore it wherever you practise.
      </p>
      {storage.data?.memoryOnly && (
        <Alert tone="bad" className="mt-3" title="This browser is not saving your work">
          Storage is unavailable (a private window or blocked site data). Attempts last only until this tab is closed.
        </Alert>
      )}
      {counts.data && (
        <p className="mt-3 text-sm text-ink" data-testid="record-counts">
          Stored now: {counts.data.typing} typing, {counts.data.efficiency} Word/Excel and {counts.data.exams} full-exam attempts
          {storage.data?.persisted === true ? ' · protected from automatic clean-up by the browser' : ''}.
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button busy={exportNow.isPending} onClick={() => exportNow.mutate()}>
          Download backup (JSON)
        </Button>
        <Button variant="secondary" onClick={() => fileInput.current?.click()}>
          Restore from a backup…
        </Button>
        <input ref={fileInput} type="file" accept="application/json,.json" className="sr-only" aria-label="Backup file" onChange={(e) => void pick(e.target.files?.[0])} />
        <Button variant="secondary" onClick={() => setConfirmClear(true)}>
          Delete all attempts…
        </Button>
      </div>
      {message && (
        <Alert tone={message.tone} className="mt-3">
          {message.text}
        </Alert>
      )}

      <Modal
        open={!!pending}
        onClose={() => setPending(null)}
        title="Restore this backup?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button variant="secondary" busy={restore.isPending} onClick={() => pending && restore.mutate({ file: pending.file, mode: 'merge' })}>
              Add to my data
            </Button>
            <Button busy={restore.isPending} onClick={() => pending && restore.mutate({ file: pending.file, mode: 'replace' })}>
              Replace my data
            </Button>
          </>
        }
      >
        {pending && (
          <div className="space-y-2 text-sm text-ink-2">
            <p>
              <strong className="text-ink">{pending.name}</strong> was made on {fmtDateTime(pending.file.exportedAt)} and holds {pending.file.typing.length} typing,{' '}
              {pending.file.efficiency.length} Word/Excel and {pending.file.exams.length} full-exam attempts
              {pending.file.profile?.displayName ? ` for ${pending.file.profile.displayName}` : ''}.
            </p>
            <p>
              <strong className="text-ink">Replace</strong> makes this browser's data identical to the backup (current attempts are deleted). <strong className="text-ink">Add</strong>{' '}
              keeps your current attempts and adds the backup's; an attempt in both is taken from the backup.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Delete every attempt?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button variant="danger" busy={clear.isPending} onClick={() => clear.mutate()}>
              Delete everything
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">All typing, Word/Excel and full-exam attempts in this browser are deleted. This cannot be undone unless you have a backup. Your settings are kept.</p>
      </Modal>
    </Card>
  )
}
