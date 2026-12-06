import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react'
import { createBrowserRouter, Link, Navigate, RouterProvider, useRouteError } from 'react-router'
import { BareLayout, Layout } from './app/Layout.tsx'
import { ApiError } from './lib/api.ts'
import { setOutboxUser } from './lib/outbox.ts'
import { Loading } from './ui/primitives.tsx'

const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => count < 1 && !(err instanceof ApiError),
    },
  },
})

// There is one candidate per browser: the save queue always belongs to them.
setOutboxUser('local')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function page<T extends ComponentType<any>>(loader: () => Promise<{ default: T }>): LazyExoticComponent<T> {
  return lazy(loader)
}

const DashboardPage = page(() => import('./features/analytics/DashboardPage.tsx'))
const AnalyticsPage = page(() => import('./features/analytics/AnalyticsPage.tsx'))
const HistoryPage = page(() => import('./features/analytics/HistoryPage.tsx'))
const SettingsPage = page(() => import('./pages/SettingsPage.tsx'))
const AboutPage = page(() => import('./pages/AboutPage.tsx'))
const TypingHub = page(() => import('./features/typing/TypingHub.tsx'))
const DrillsPage = page(() => import('./features/typing/DrillsPage.tsx'))
const TypingSessionPage = page(() => import('./features/typing/TypingSessionPage.tsx'))
const TypingResultPage = page(() => import('./features/typing/TypingResultPage.tsx'))
const EfficiencyHub = page(() => import('./features/efficiency/EfficiencyHub.tsx'))
const EfficiencySessionPage = page(() => import('./features/efficiency/EfficiencySessionPage.tsx'))
const EfficiencyResultPage = page(() => import('./features/efficiency/EfficiencyResultPage.tsx'))
const ExamHub = page(() => import('./features/exam/ExamHub.tsx'))
const ExamRunner = page(() => import('./features/exam/ExamRunner.tsx'))
const ExamResultPage = page(() => import('./features/exam/ExamResultPage.tsx'))
const LibraryPage = page(() => import('./features/library/LibraryPage.tsx'))
const PaperDetailPage = page(() => import('./features/library/PaperDetailPage.tsx'))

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
          Dashboard
        </Link>
      </div>
    </div>
  )
}

function NotFound() {
  return (
    <div className="mx-auto max-w-lg p-10 text-center">
      <p className="text-lg font-semibold text-ink">Page not found</p>
      <Link to="/" className="mt-4 inline-block text-sm text-brand hover:underline">
        Go to the dashboard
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
          // Focused screens: no site navigation while a timed paper is open.
          { path: '/typing/session/:id', element: s(<TypingSessionPage />) },
          { path: '/efficiency/:id', element: s(<EfficiencySessionPage />) },
          { path: '/exam/:id', element: s(<ExamRunner />) },
        ],
      },
      {
        element: <Layout />,
        children: [
          { path: '/', element: s(<DashboardPage />) },
          { path: '/typing', element: <Navigate to="/typing/hi" replace /> },
          { path: '/typing/:lang', element: s(<TypingHub />) },
          { path: '/typing/:lang/drills', element: s(<DrillsPage />) },
          { path: '/typing/result/:id', element: s(<TypingResultPage />) },
          { path: '/word', element: s(<EfficiencyHub application="word" />) },
          { path: '/excel', element: s(<EfficiencyHub application="excel" />) },
          { path: '/efficiency/:id/result', element: s(<EfficiencyResultPage />) },
          { path: '/exam', element: s(<ExamHub />) },
          { path: '/exam/:id/result', element: s(<ExamResultPage />) },
          { path: '/papers', element: s(<LibraryPage />) },
          { path: '/papers/:slug', element: s(<PaperDetailPage />) },
          { path: '/analytics', element: s(<AnalyticsPage />) },
          { path: '/history', element: s(<HistoryPage />) },
          { path: '/settings', element: s(<SettingsPage />) },
          { path: '/profile', element: <Navigate to="/settings" replace /> },
          { path: '/about', element: s(<AboutPage />) },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
], { basename: import.meta.env.BASE_URL.replace(/\/+$/, '') || '/' })

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
