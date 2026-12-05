import { NavLink, Route, Routes } from 'react-router'
import { cx, EmptyState } from '../../ui/primitives.tsx'
import { ExamCyclePage } from './ExamCyclePage.tsx'
import { LessonsPage } from './LessonsPage.tsx'
import { OverviewPage } from './OverviewPage.tsx'
import { PapersPage } from './PapersPage.tsx'
import { PassagesPage } from './PassagesPage.tsx'
import { PdfExtractPage } from './PdfExtractPage.tsx'
import { SourcesPage } from './SourcesPage.tsx'
import { UsersPage } from './UsersPage.tsx'

const sections: Array<{ to: string; label: string; end?: boolean }> = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/papers', label: 'Papers' },
  { to: '/admin/pdf', label: 'PDF extraction' },
  { to: '/admin/passages', label: 'Passages' },
  { to: '/admin/lessons', label: 'Lessons' },
  { to: '/admin/sources', label: 'Sources' },
  { to: '/admin/exam-cycle', label: 'Exam cycle' },
  { to: '/admin/users', label: 'Users' },
]

/** Administrator panel, mounted at /admin/* behind the Administrator-role guard. */
export default function AdminApp() {
  return (
    <div className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8">
      <nav aria-label="Administration" className="mb-6 lg:mb-0">
        <p className="mb-2 hidden px-3 text-xs font-semibold tracking-wide text-ink-3 uppercase lg:block">Administration</p>
        <ul className="flex gap-1 overflow-x-auto pb-1 lg:sticky lg:top-20 lg:flex-col lg:overflow-visible">
          {sections.map((s) => (
            <li key={s.to} className="shrink-0">
              <NavLink
                to={s.to}
                end={s.end}
                className={({ isActive }) =>
                  cx('block rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap', isActive ? 'bg-brand-soft text-brand' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')
                }
              >
                {s.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0">
        <Routes>
          <Route index element={<OverviewPage />} />
          <Route path="papers" element={<PapersPage />} />
          <Route path="pdf" element={<PdfExtractPage />} />
          <Route path="passages" element={<PassagesPage />} />
          <Route path="lessons" element={<LessonsPage />} />
          <Route path="sources" element={<SourcesPage />} />
          <Route path="exam-cycle" element={<ExamCyclePage />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="*" element={<EmptyState title="No such administration page" />} />
        </Routes>
      </div>
    </div>
  )
}
