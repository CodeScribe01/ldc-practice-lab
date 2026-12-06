import type { ReactNode } from 'react'
import { fmtDate, fmtMarks } from '../lib/format.ts'
import { useExamCycle } from '../lib/queries.ts'
import { Alert, Badge, Card, Loading, PageHeader } from '../ui/primitives.tsx'
import { authenticityLabel } from '../features/library/AuthenticityBadge.tsx'
import { OFFICIAL_MOCK_PORTAL } from '../features/typing/FontSetup.tsx'
import type { Authenticity } from '../lib/types.ts'

function Rule({ label, children, verified = true }: { label: string; children: ReactNode; verified?: boolean }) {
  return (
    <div className="grid gap-1 py-2 sm:grid-cols-[16rem_1fr]">
      <dt className="text-sm font-medium text-ink">{label}</dt>
      <dd className="text-sm text-ink-2">
        {children} {!verified && <Badge tone="warn">Unverified — configurable</Badge>}
      </dd>
    </div>
  )
}

/** The rules the app applies and where each comes from. Values are read from the bundled exam-cycle configuration (content/exam-cycle.json). */
export default function AboutPage() {
  const q = useExamCycle()
  if (q.isLoading) return <Loading />
  if (!q.data) return <Alert tone="bad">The exam configuration could not be loaded.</Alert>
  const c = q.data.config
  const t = c.rules.typing
  const e = c.rules.efficiency
  const w = c.rules.workflow
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Sources and exam rules" subtitle="What this app simulates, where each rule comes from, and what is not officially published." />

      <Alert tone="info" title="Independent practice tool">
        LDC Practice Lab is not affiliated with, endorsed by or connected to the Rajasthan Staff Selection Board. Where this page and an official RSSB notification differ, the
        official notification is correct.
      </Alert>

      <Card>
        <h2 className="font-semibold text-ink">About this edition</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">
          <li>
            This is the lightweight, static edition of LDC Practice Lab. It runs entirely in your browser: there is no server, no account and no sign-in. Your attempts are kept in
            this browser (IndexedDB) and your settings in local storage; nothing is uploaded.
          </li>
          <li>Marking uses the same typing and Word/Excel evaluation rules as the full application, run in the browser.</li>
          <li>
            Because there are no accounts, the confirmation after each paper of the full examination asks only for a click, where the real software asks for your password.
          </li>
          <li>The full examination uses full-length papers only (four papers of {fmtMarks(c.papers.reduce((t, p) => t + p.maxMarks, 0) / Math.max(1, c.papers.length))} marks each).</li>
          <li>Model papers are a fixed set generated in advance by the full application's model-paper generator and bundled here; they are labelled MODEL PAPER.</li>
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold text-ink">{c.name}</h2>
        <p className="mt-1 text-sm text-ink-2">
          {c.noticeReference}
          {c.noticeDate && ` · ${fmtDate(c.noticeDate)}`}
          {c.examDates && ` · examination dates: ${c.examDates}`}
        </p>
        {c.noticeUrl && (
          <a href={c.noticeUrl} target="_blank" rel="noreferrer noopener" className="mt-2 inline-block text-sm text-brand underline">
            Official notice (PDF)
          </a>
        )}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-ink-3 uppercase">
              <tr>
                <th className="py-2 pr-3 font-medium">Paper</th>
                <th className="py-2 pr-3 font-medium">Time</th>
                <th className="py-2 pr-3 font-medium">Marks</th>
                <th className="py-2 pr-3 font-medium">To qualify</th>
                <th className="py-2 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {c.papers
                .slice()
                .sort((a, b) => a.number - b.number)
                .map((p) => (
                  <tr key={p.number}>
                    <td className="py-2 pr-3 text-ink">
                      {p.number}. {p.title}
                    </td>
                    <td className="py-2 pr-3 text-ink-2">{p.durationSeconds / 60} min</td>
                    <td className="py-2 pr-3 text-ink-2">{fmtMarks(p.maxMarks)}</td>
                    <td className="py-2 pr-3 text-ink-2">{fmtMarks(p.qualifyingMarks)}</td>
                    <td className="py-2 text-ink-2">
                      {p.kind === 'typing'
                        ? `${p.passageWords} words · ${p.marksPerWord} mark per correct word · ${p.font ?? ''}`
                        : `${p.questions ?? ''} questions · ${p.application === 'word' ? 'MS Word 2013 (Hindi)' : 'MS Excel 2013 (English)'}`}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-ink-2">Every paper must be qualified separately.</p>
      </Card>

      <Card>
        <h2 className="font-semibold text-ink">Rules the simulator applies</h2>
        <dl className="mt-2 divide-y divide-line">
          <Rule label="Typing comparison">Exact keystrokes are compared; for Hindi, the DevLys 010 keystroke text (official example: केवल = dsoy).</Rule>
          <Rule label="Backspace">{t.backspaceUntilSpaceOrEnter ? 'Works only until Space or Enter is pressed (a typed word is final).' : 'Unrestricted.'}</Rule>
          <Rule label="Alt / Ctrl keys">{t.blockAltAndCtrl ? 'Disabled in the typing test.' : 'Allowed.'}</Rule>
          <Rule label="Early submission">{t.noEarlySubmitInExam ? 'Not possible in exam mode: the paper ends when time is over.' : 'Allowed.'}</Rule>
          <Rule label="Double spaces between words" verified={t.doubleSpacePolicyVerified}>
            Policy: {t.doubleSpacePolicy}.
          </Rule>
          <Rule label="Efficiency test keys">Disabled: {e.blocked.length ? e.blocked.join(', ') : 'cut, copy, paste, right click, Select All, function keys'}. Undo {e.allowUndo ? 'allowed' : 'disabled'}.</Rule>
          <Rule label="Unrequested formatting" verified={e.unrequestedFormattingVerified}>
            {e.unrequestedFormatting === 'void-block-tasks'
              ? 'Gives no marks for the questions on that paragraph/table (strict reading of the directions).'
              : e.unrequestedFormatting}
          </Rule>
          <Rule label="Changed paragraph or table text">No marks for any question on that paragraph or table (stated in the directions).</Rule>
          <Rule label="Confirmation window" verified={w.confirmationSecondsVerified}>
            {w.confirmationSeconds} seconds; password {w.requirePassword ? 'required' : 'not required'}.
          </Rule>
          <Rule label="If not confirmed in time" verified={w.autoConfirmVerified}>
            {w.autoConfirmOnTimeout ? 'Confirmed automatically.' : 'Waits for the candidate.'}
          </Rule>
          <Rule label="Qualifying-mark relaxation" verified={c.relaxation.verified}>
            Up to {c.relaxation.upToPercent}% for {c.relaxation.categories.join(', ')} — off unless you turn it on in Settings.
          </Rule>
        </dl>
      </Card>

      <Card>
        <h2 className="font-semibold text-ink">Where the papers come from</h2>
        <dl className="mt-2 divide-y divide-line">
          {(Object.keys(authenticityLabel) as Authenticity[]).map((a) => (
            <div key={a} className="grid gap-1 py-2 sm:grid-cols-[16rem_1fr]">
              <dt className="text-sm font-medium text-ink">{authenticityLabel[a].short}</dt>
              <dd className="text-sm text-ink-2">{authenticityLabel[a].long}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm text-ink-2">
          No previous-year Phase-II paper is included: RSSB has not published the passages or pre-loaded files, and copies circulating online are not presented as official.
        </p>
      </Card>

      <Card>
        <h2 className="font-semibold text-ink">Sources</h2>
        <ul className="mt-2 space-y-2 text-sm">
          {c.sources.map((s) => (
            <li key={s.key}>
              {s.url ? (
                <a href={s.url} target="_blank" rel="noreferrer noopener" className="text-brand underline">
                  {s.title}
                </a>
              ) : (
                <span className="text-ink">{s.title}</span>
              )}
              {s.note && <span className="block text-ink-3">{s.note}</span>}
            </li>
          ))}
          <li>
            DevLys 010 font: available from the{' '}
            <a href={OFFICIAL_MOCK_PORTAL} target="_blank" rel="noreferrer noopener" className="text-brand underline">
              RSSB official mock-test portal
            </a>
            . Not bundled with this app, because its redistribution licence could not be confirmed.
          </li>
        </ul>
      </Card>
    </div>
  )
}
