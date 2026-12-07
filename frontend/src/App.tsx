import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, type ComponentType, type LazyExoticComponent } from 'react'
import { createBrowserRouter, Link, Navigate, RouterProvider, useRouteError } from 'react-router'
import { BareLayout, Layout } from './app/Layout.tsx'
import { isPaperKey, LAST_PAPER_KEY } from './features/practice/levels.ts'
import { TYPING_LANG_KEY } from './features/typing/testSettings.ts'
import { ApiError } from './lib/api.ts'
import { meKey, RequireAdmin, RequireAuth, useMe } from './lib/auth.tsx'
import { setOutboxUser } from './lib/outbox.ts'
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from './pages/AuthPages.tsx'
import { Loading } from './ui/primitives.tsx'

const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => count < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
    },
  },
  // A 401 anywhere means the session expired: drop the cached user so the guard sends the user to the sign-in page.
  queryCache: new QueryCache({ onError: (err) => onAuthError(err) }),
  mutationCache: new MutationCache({ onError: (err) => onAuthError(err) }),
})

function onAuthError(err: unknown) {
  if (err instanceof ApiError && err.status === 401) queryClient.setQueryData(meKey, { authenticated: false })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function page<T extends ComponentType<any>>(loader: () => Promise<{ default: T }>): LazyExoticComponent<T> {
  return lazy(loader)
}

const DashboardPage = page(() => import('./features/analytics/DashboardPage.tsx'))
const AnalyticsPage = page(() => import('./features/analytics/AnalyticsPage.tsx'))
const HistoryPage = page(() => import('./features/analytics/HistoryPage.tsx'))
const SettingsPage = page(() => import('./pages/SettingsPage.tsx'))
const AboutPage = page(() => import('./pages/AboutPage.tsx'))
const PracticePage = page(() => import('./features/practice/PracticePage.tsx'))
const TypingHub = page(() => import('./features/typing/TypingHub.tsx'))
const DrillsPage = page(() => import('./features/typing/DrillsPage.tsx'))
const TypingSessionPage = page(() => import('./features/typing/TypingSessionPage.tsx'))
const TypingResultPage = page(() => import('./features/typing/TypingResultPage.tsx'))
const EfficiencySessionPage = page(() => import('./features/efficiency/EfficiencySessionPage.tsx'))
const EfficiencyResultPage = page(() => import('./features/efficiency/EfficiencyResultPage.tsx'))
const ExamHub = page(() => import('./features/exam/ExamHub.tsx'))
const ExamRunner = page(() => import('./features/exam/ExamRunner.tsx'))
const ExamResultPage = page(() => import('./features/exam/ExamResultPage.tsx'))
const LibraryPage = page(() => import('./features/library/LibraryPage.tsx'))
const PaperDetailPage = page(() => import('./features/library/PaperDetailPage.tsx'))
const LearnHome = page(() => import('./features/learn/LearnHome.tsx'))
const TrackPage = page(() => import('./features/learn/TrackPage.tsx'))
const LessonPage = page(() => import('./features/learn/LessonPage.tsx'))
const AdminApp = page(() => import('./features/admin/AdminApp.tsx'))

const s = (el: React.ReactNode) => <Suspense fallback={<Loading />}>{el}</Suspense>

function RouteError() {
  const err = useRouteError() as Error & { status?: number }
  const chunk = /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(err?.message ?? '')
  return (
    <div className="mx-auto max-w-lg p-10 text-center">
      <p className="text-lg font-semibold text-ink">{err?.status === 404 ? 'Page not found' : 'Something went wrong'}</p>
      <p className="mt-2 text-sm text-ink-2">
        {chunk ? 'This part of the app could not be loaded. Check your connection and reload the page.' : (err?.message ?? 'Unexpected error.')}
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <button type="button" className="rounded-lg border border-line-strong px-4 py-2 text-sm" onClick={() => location.reload()}>
          Reload
        </button>
        <Link to="/" className="rounded-lg bg-brand px-4 py-2 text-sm text-brand-ink">
          Home
        </Link>
      </div>
    </div>
  )
}

/** /practice → the paper practised last (or Hindi typing). */
function PracticeIndex() {
  const last = localStorage.getItem(LAST_PAPER_KEY) ?? undefined
  return <Navigate to={`/practice/${isPaperKey(last) ? last : 'hi'}`} replace />
}

function NotFound() {
  return (
    <div className="mx-auto max-w-lg p-10 text-center">
      <p className="text-lg font-semibold text-ink">Page not found</p>
      <Link to="/" className="mt-4 inline-block text-sm text-brand hover:underline">
        Go to the home page
      </Link>
    </div>
  )
}

const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    children: [
      {
        element: <BareLayout />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
          { path: '/forgot-password', element: <ForgotPasswordPage /> },
          { path: '/reset-password', element: <ResetPasswordPage /> },
          // Focused screens: no site navigation while a timed paper is open.
          { path: '/typing/session/:id', element: <RequireAuth>{s(<TypingSessionPage />)}</RequireAuth> },
          { path: '/efficiency/:id', element: <RequireAuth>{s(<EfficiencySessionPage />)}</RequireAuth> },
          { path: '/exam/:id', element: <RequireAuth>{s(<ExamRunner />)}</RequireAuth> },
        ],
      },
      {
        element: (
          <RequireAuth>
            <Layout />
          </RequireAuth>
        ),
        children: [
          { path: '/', element: s(<DashboardPage />) },
          { path: '/typing', element: <Navigate to={localStorage.getItem(TYPING_LANG_KEY) === 'en' ? '/typing/en' : '/typing/hi'} replace /> },
          { path: '/typing/:lang', element: s(<TypingHub />) },
          { path: '/typing/:lang/drills', element: s(<DrillsPage />) },
          { path: '/typing/result/:id', element: s(<TypingResultPage />) },
          { path: '/practice', element: <PracticeIndex /> },
          { path: '/practice/:paper', element: s(<PracticePage />) },
          { path: '/word', element: <Navigate to="/practice/word" replace /> },
          { path: '/excel', element: <Navigate to="/practice/excel" replace /> },
          { path: '/efficiency/:id/result', element: s(<EfficiencyResultPage />) },
          { path: '/exam', element: s(<ExamHub />) },
          { path: '/exam/:id/result', element: s(<ExamResultPage />) },
          { path: '/papers', element: s(<LibraryPage />) },
          { path: '/papers/:slug', element: s(<PaperDetailPage />) },
          { path: '/learn', element: s(<LearnHome />) },
          { path: '/learn/lesson/:slug', element: s(<LessonPage />) },
          { path: '/learn/:track', element: s(<TrackPage />) },
          { path: '/analytics', element: s(<AnalyticsPage />) },
          { path: '/history', element: s(<HistoryPage />) },
          { path: '/settings', element: s(<SettingsPage />) },
          { path: '/profile', element: <Navigate to="/settings" replace /> },
          { path: '/about', element: s(<AboutPage />) },
          { path: '/admin/*', element: <RequireAdmin>{s(<AdminApp />)}</RequireAdmin> },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
], { basename: import.meta.env.BASE_URL.replace(/\/+$/, '') || '/' })

/** Points the offline outbox at the signed-in user's queue. */
function OutboxUser() {
  const { data } = useMe()
  const id = data?.authenticated ? data.id : null
  useEffect(() => setOutboxUser(id), [id])
  return null
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <OutboxUser />
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
