import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { get, put } from '../../lib/api.ts'
import { fmtMarks, fmtMinutes } from '../../lib/format.ts'
import { Alert, Badge, Button, Card, EmptyState, Field, Loading, PageHeader, Select } from '../../ui/primitives.tsx'
import { humanize, isPlainObject, parseJson, pretty, qk } from './adminLib.ts'
import type { AdminCycle } from './adminTypes.ts'
import { Checkbox, ConfirmModal, ErrorAlert, TableWrap, td, TextArea, th } from './components.tsx'

type Obj = Record<string, unknown>

const RULE_LABELS: Record<string, string> = {
  backspaceUntilSpaceOrEnter: 'Backspace works only until Space or Enter',
  blockAltAndCtrl: 'Alt and Ctrl keys blocked',
  noEarlySubmitInExam: 'No early submission in the exam',
  doubleSpacePolicy: 'Double spaces between words',
  minKeystrokeRatio: 'Minimum keystrokes per typed character (anti-paste)',
  submitGraceSeconds: 'Submission grace period (seconds)',
  blocked: 'Blocked actions',
  allowUndo: 'Undo (Ctrl+Z) allowed',
  unrequestedFormatting: 'Formatting or editing that was not asked for',
  confirmationSeconds: 'Preview / confirmation window (seconds)',
  requirePassword: 'Password required to confirm',
  autoConfirmOnTimeout: 'Auto-confirm when the window ends',
  practiceTestSeconds: 'Practice test length (seconds)',
}

const GROUP_LABELS: Record<string, string> = { typing: 'Typing (Papers 1–2)', efficiency: 'Efficiency (Papers 3–4)', workflow: 'Exam workflow' }

const str = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))
const num = (v: unknown) => (typeof v === 'number' ? v : Number.NaN)

function fmtValue(v: unknown): ReactNode {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.length ? v.map(str).join(', ') : 'none'
  if (typeof v === 'string') return <code className="rounded bg-surface-2 px-1 text-xs">{v}</code>
  if (isPlainObject(v)) return <code className="text-xs">{JSON.stringify(v)}</code>
  return str(v)
}

/** The verification flag that belongs to a rule: "<key>Verified", or a "…Verified" flag whose stem starts the key (autoConfirmVerified → autoConfirmOnTimeout). */
function verificationFor(group: Obj, key: string): boolean | undefined {
  const direct = group[`${key}Verified`]
  if (typeof direct === 'boolean') return direct
  const stem = Object.keys(group).find((k) => k.endsWith('Verified') && k !== 'Verified' && key.startsWith(k.slice(0, -'Verified'.length)))
  return stem ? (group[stem] as boolean) : undefined
}

function VerifiedBadge({ verified }: { verified: boolean | undefined }) {
  if (verified === undefined) return null
  return verified ? <Badge tone="good">Verified</Badge> : <Badge tone="warn">Unverified — configurable</Badge>
}

function countUnverified(config: Obj): number {
  let n = 0
  const relax = config.relaxation
  if (isPlainObject(relax) && relax.verified === false) n++
  const rules = config.rules
  if (isPlainObject(rules)) {
    for (const g of Object.values(rules)) {
      if (!isPlainObject(g)) continue
      n += Object.entries(g).filter(([k, v]) => k.endsWith('Verified') && v === false).length
    }
  }
  return n
}

export function ExamCyclePage() {
  const cycles = useQuery({ queryKey: qk.cycles, queryFn: ({ signal }) => get<AdminCycle[]>('/admin/exam-cycles', signal) })
  const [selected, setSelected] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const list = cycles.data ?? []
  const current = list.find((c) => c.code === selected) ?? list.find((c) => c.isActive) ?? list[0]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Exam cycle"
        subtitle="The exam rules the app applies (papers, marks, timing, relaxation, workflow) are configuration, taken from the official notice. Rules the notice does not state are flagged as unverified."
      />
      {cycles.isPending && <Loading />}
      <ErrorAlert error={cycles.error} title="Exam cycles could not be loaded" />
      {cycles.data && list.length === 0 && <EmptyState title="No exam cycle configured">Seed content/exam-cycles to add one.</EmptyState>}
      {list.length > 1 && (
        <div className="max-w-xl">
          <Field label="Exam cycle">
            {(id) => (
              <Select id={id} value={current?.code ?? ''} onChange={(e) => setSelected(e.target.value)}>
                {list.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                    {c.isActive ? ' (active)' : ''} — {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      )}
      {saved && <Alert tone="good" title={saved} />}
      {current && <CycleView key={`${current.code}|${current.isActive}|${current.config}`} cycle={current} onSaved={setSaved} />}
    </div>
  )
}

function CycleView({ cycle, onSaved }: { cycle: AdminCycle; onSaved: (message: string) => void }) {
  const qc = useQueryClient()
  const saved = useMemo(() => parseJson(cycle.config), [cycle.config])
  const savedText = saved.ok ? pretty(saved.value) : cycle.config
  const [text, setText] = useState(savedText)
  const [activate, setActivate] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const parsed = useMemo(() => parseJson(text), [text])
  const dirty = text !== savedText
  const editedOk = parsed.ok && isPlainObject(parsed.value)
  const summary: Obj | null = dirty && editedOk ? (parsed.value as Obj) : saved.ok && isPlainObject(saved.value) ? saved.value : null

  const save = useMutation({
    mutationFn: (body: { config: unknown; activate: boolean }) => put<{ code: string; isActive: boolean }>(`/admin/exam-cycles/${encodeURIComponent(cycle.code)}`, body),
    onSuccess: (r) => {
      setConfirm(false)
      onSaved(`Configuration of ${r.code} saved${r.isActive ? ' (active cycle)' : ''}.`)
      void qc.invalidateQueries({ queryKey: qk.cycles })
    },
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={cycle.isActive ? 'good' : 'neutral'}>{cycle.isActive ? 'Active cycle' : 'Inactive cycle'}</Badge>
        {dirty && editedOk && <Badge tone="warn">Summary shows unsaved changes</Badge>}
      </div>
      {summary ? <RulesSummary config={summary} /> : <Alert tone="bad" title="The stored configuration is not valid JSON." />}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">Configuration JSON</h2>
          <Button variant="secondary" size="sm" onClick={() => setEditorOpen((o) => !o)} aria-expanded={editorOpen}>
            {editorOpen ? 'Hide editor' : 'Edit configuration'}
          </Button>
        </div>
        {editorOpen && (
          <>
            <p className="text-sm text-ink-2">
              The server keeps the cycle code and requires four papers with valid marks and durations. When the board publishes a rule, set its <code>…Verified</code> flag to true and
              cite the notice under <code>sources</code>.
            </p>
            <Field label="Exam-cycle configuration" hint="Same format as content/exam-cycles/*.json.">
              {(id) => <TextArea id={id} mono rows={24} value={text} onChange={(e) => setText(e.target.value)} />}
            </Field>
            <p className="text-xs" aria-live="polite">
              {!parsed.ok ? <span className="text-bad">Invalid JSON: {parsed.error}</span> : !editedOk ? <span className="text-bad">The configuration must be a JSON object.</span> : <span className="text-good">Valid JSON{dirty ? ' — unsaved changes' : ''}</span>}
            </p>
            {!cycle.isActive && <Checkbox checked={activate} onChange={setActivate} label="Make this the active cycle when saving" hint="The previously active cycle is deactivated." />}
            <ErrorAlert error={save.error} title="The configuration was not saved" />
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!editedOk || (!dirty && !activate)}
                onClick={() => {
                  save.reset()
                  setConfirm(true)
                }}
              >
                Save configuration
              </Button>
              <Button variant="secondary" disabled={!dirty} onClick={() => setText(savedText)}>
                Discard changes
              </Button>
              <Button variant="ghost" disabled={!parsed.ok} onClick={() => parsed.ok && setText(pretty(parsed.value))}>
                Format
              </Button>
            </div>
          </>
        )}
      </Card>

      <ConfirmModal
        open={confirm}
        title="Save exam-cycle configuration?"
        confirmLabel={activate ? 'Save and activate' : 'Save'}
        busy={save.isPending}
        error={save.error}
        onClose={() => setConfirm(false)}
        onConfirm={() => parsed.ok && save.mutate({ config: parsed.value, activate })}
      >
        <p>
          These rules apply to every candidate’s new attempts{cycle.isActive || activate ? '' : ' once this cycle is activated'}: marks, thresholds, timing and the exam workflow. Check them against
          the official notice before saving.
        </p>
        {activate && <p className="text-warn">The currently active cycle will be deactivated.</p>}
      </ConfirmModal>
    </div>
  )
}

function RulesSummary({ config }: { config: Obj }) {
  const papers = Array.isArray(config.papers) ? config.papers.filter(isPlainObject) : []
  const relax = isPlainObject(config.relaxation) ? config.relaxation : null
  const rules = isPlainObject(config.rules) ? config.rules : {}
  const sources = Array.isArray(config.sources) ? config.sources.filter(isPlainObject) : []
  const unverified = countUnverified(config)

  return (
    <div className="space-y-6">
      <Card className="space-y-2">
        <h2 className="text-lg font-semibold text-ink">{str(config.name) || str(config.code)}</h2>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-ink-3">Code</dt>
          <dd className="font-mono text-ink">{str(config.code)}</dd>
          {!!config.noticeReference && (
            <>
              <dt className="text-ink-3">Notice</dt>
              <dd className="text-ink">{str(config.noticeReference)}</dd>
            </>
          )}
          {!!config.noticeDate && (
            <>
              <dt className="text-ink-3">Notice date</dt>
              <dd className="text-ink">{str(config.noticeDate)}</dd>
            </>
          )}
          {!!config.examDates && (
            <>
              <dt className="text-ink-3">Exam dates</dt>
              <dd className="text-ink">{str(config.examDates)}</dd>
            </>
          )}
          {!!config.noticeUrl && (
            <>
              <dt className="text-ink-3">Notice URL</dt>
              <dd className="break-all">
                <a className="text-brand underline-offset-2 hover:underline" href={str(config.noticeUrl)} target="_blank" rel="noreferrer noopener">
                  {str(config.noticeUrl)}
                </a>
              </dd>
            </>
          )}
        </dl>
      </Card>

      {unverified > 0 ? (
        <Alert tone="warn" title={`${unverified} rule(s) are unverified — configurable`}>
          The official notice does not state these rules. The app uses the configured behaviour and tells candidates it is an assumption. They are marked below.
        </Alert>
      ) : (
        <Alert tone="good" title="Every rule with a verification flag is marked verified." />
      )}

      <section className="space-y-2">
        <h3 className="text-base font-semibold text-ink">Papers</h3>
        <TableWrap label="Papers of the exam cycle">
          <thead>
            <tr>
              <th className={th}>#</th>
              <th className={th}>Paper</th>
              <th className={th}>Kind</th>
              <th className={th}>Time</th>
              <th className={th}>Max</th>
              <th className={th}>Qualifying</th>
              <th className={th}>Details</th>
            </tr>
          </thead>
          <tbody>
            {papers.map((p) => (
              <tr key={str(p.number)}>
                <td className={`${td} tabular-nums`}>{str(p.number)}</td>
                <td className={td}>
                  <p className="text-ink">{str(p.title)}</p>
                  {!!p.titleHi && (
                    <p className="text-xs text-ink-2" lang="hi">
                      {str(p.titleHi)}
                    </p>
                  )}
                </td>
                <td className={`${td} whitespace-nowrap`}>
                  {str(p.kind)}
                  {p.application && p.application !== 'none' ? ` · ${str(p.application)}` : ''} · {str(p.language)}
                </td>
                <td className={`${td} whitespace-nowrap`}>{fmtMinutes(num(p.durationSeconds))}</td>
                <td className={`${td} tabular-nums`}>{fmtMarks(num(p.maxMarks))}</td>
                <td className={`${td} tabular-nums`}>{fmtMarks(num(p.qualifyingMarks))}</td>
                <td className={`${td} text-xs text-ink-2`}>
                  {[
                    p.marksPerWord != null && `${fmtMarks(num(p.marksPerWord))} marks per correct word`,
                    p.passageWords != null && `${str(p.passageWords)}-word passage`,
                    p.questions != null && `${str(p.questions)} questions`,
                    p.font && `Font: ${str(p.font)}`,
                    p.keyboard && `Keyboard: ${str(p.keyboard)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
        {papers.length !== 4 && <Alert tone="bad" title={`The configuration defines ${papers.length} paper(s); the server requires 4.`} />}
      </section>

      {relax && <RelaxationBlock relax={relax} papers={papers} />}

      <section className="space-y-3">
        <h3 className="text-base font-semibold text-ink">Rules</h3>
        <div className="grid gap-4 xl:grid-cols-3">
          {Object.entries(rules)
            .filter(([, g]) => isPlainObject(g))
            .map(([name, g]) => {
              const group = g as Obj
              return (
                <Card key={name} className="space-y-2">
                  <h4 className="text-sm font-semibold text-ink">{GROUP_LABELS[name] ?? humanize(name)}</h4>
                  <ul className="divide-y divide-line">
                    {Object.entries(group)
                      .filter(([k]) => !k.endsWith('Verified'))
                      .map(([k, v]) => {
                        const verified = verificationFor(group, k)
                        return (
                          <li key={k} className={verified === false ? '-mx-2 rounded bg-warn-soft/50 px-2 py-2' : 'py-2'}>
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <span className="text-sm text-ink">{RULE_LABELS[k] ?? humanize(k)}</span>
                              <VerifiedBadge verified={verified} />
                            </div>
                            <p className="text-sm text-ink-2">{fmtValue(v)}</p>
                          </li>
                        )
                      })}
                  </ul>
                </Card>
              )
            })}
        </div>
        <p className="text-xs text-ink-3">
          Rules without a badge have no verification flag in the configuration; see docs/official-exam-spec.md for the notice paragraph each rule comes from.
        </p>
      </section>

      {sources.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-base font-semibold text-ink">Sources cited by the configuration</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
            {sources.map((s) => (
              <li key={str(s.key)}>
                <span className="font-mono text-xs">{str(s.key)}</span> —{' '}
                {s.url ? (
                  <a className="text-brand underline-offset-2 hover:underline" href={str(s.url)} target="_blank" rel="noreferrer noopener">
                    {str(s.title)}
                  </a>
                ) : (
                  str(s.title)
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function RelaxationBlock({ relax, papers }: { relax: Obj; papers: Obj[] }) {
  const pct = num(relax.upToPercent)
  const interpretation = str(relax.interpretation)
  const categories = Array.isArray(relax.categories) ? relax.categories.map(str) : []
  const verified = relax.verified === true
  const example = papers[0]
  const max = example ? num(example.maxMarks) : Number.NaN
  const q = example ? num(example.qualifyingMarks) : Number.NaN
  const pointsOfMax = Math.max(0, q - (max * pct) / 100)
  const percentOfMin = Math.max(0, q * (1 - pct / 100))

  return (
    <Card className={verified ? 'space-y-3' : 'space-y-3 ring-1 ring-warn'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-ink">SC/ST relaxation of qualifying marks</h3>
        <VerifiedBadge verified={verified} />
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-ink-3">Categories</dt>
        <dd className="text-ink">{categories.length ? categories.join(', ') : 'none'}</dd>
        <dt className="text-ink-3">Up to</dt>
        <dd className="text-ink">{Number.isFinite(pct) ? `${pct}%` : '—'}</dd>
        <dt className="text-ink-3">Interpretation</dt>
        <dd className="text-ink">
          <code className="rounded bg-surface-2 px-1 text-xs">{interpretation}</code>{' '}
          <span className="text-ink-2">
            {interpretation === 'percent-of-minimum'
              ? '— threshold × (1 − p%)'
              : interpretation === 'percentage-points-of-max'
                ? '— threshold − maximum × p%'
                : '— unknown interpretation (the server treats it as percentage points of the maximum)'}
          </span>
        </dd>
        {Number.isFinite(max) && Number.isFinite(q) && Number.isFinite(pct) && (
          <>
            <dt className="text-ink-3">Example</dt>
            <dd className="text-ink-2">
              Paper {str(example?.number)}: {fmtMarks(q)} of {fmtMarks(max)} becomes{' '}
              <strong className="text-ink">{fmtMarks(interpretation === 'percent-of-minimum' ? percentOfMin : pointsOfMax)}</strong> (the other reading would give{' '}
              {fmtMarks(interpretation === 'percent-of-minimum' ? pointsOfMax : percentOfMin)}).
            </dd>
          </>
        )}
      </dl>
      {!!relax.note && <p className="text-sm text-ink-2">{str(relax.note)}</p>}
      <p className="text-xs text-ink-3">Applied only when a candidate declares an eligible category and opts in from their profile.</p>
    </Card>
  )
}
