import { useEffect, useLayoutEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { PAPER_KEYS, PAPERS } from '../features/practice/levels.ts'
import { put } from '../lib/api.ts'
import { useAppearance } from '../lib/appearance.ts'
import { isAdmin, useLogout, useMe, useProfileTheme } from '../lib/auth.tsx'
import { countdownText, parseExamWindow, windowLabel, windowStatus } from '../lib/examWindow.ts'
import { useExamCycle } from '../lib/queries.ts'
import { applyTheme, useThemeChoice, watchSystemTheme, type ThemeChoice } from '../lib/theme.ts'
import { Icon, type IconName } from '../ui/icons.tsx'
import { cx } from '../ui/primitives.tsx'
import { OnlineStatus } from './OnlineStatus.tsx'

interface NavItem {
  to: string
  label: string
  icon: IconName
  /** Paths that count as this section (defaults to the link itself and everything below it). */
  match?: (path: string) => boolean
}

const isPractice = (p: string) => p.startsWith('/practice') || p === '/word' || p === '/excel'

const primary: NavItem[] = [
  { to: '/', label: 'Home', icon: 'home', match: (p) => p === '/' },
  { to: '/practice', label: 'Practice', icon: 'practice', match: isPractice },
  { to: '/typing', label: 'Typing tests', icon: 'keyboard', match: (p) => p.startsWith('/typing') },
  { to: '/exam', label: 'Mock exam', icon: 'exam' },
]

const secondary: NavItem[] = [
  { to: '/analytics', label: 'Progress', icon: 'progress' },
  { to: '/history', label: 'History', icon: 'history' },
  { to: '/learn', label: 'Lessons', icon: 'lessons' },
  { to: '/papers', label: 'Paper library', icon: 'library' },
]

const settingsItem: NavItem = { to: '/settings', label: 'Settings', icon: 'settings', match: (p) => p.startsWith('/settings') || p.startsWith('/profile') }
const adminItem: NavItem = { to: '/admin', label: 'Admin', icon: 'admin' }

const practiceLinks = PAPER_KEYS.map((k) => ({ to: `/practice/${k}`, label: PAPERS[k].name, number: PAPERS[k].number }))

function useActive() {
  const { pathname } = useLocation()
  return (item: NavItem) => (item.match ? item.match(pathname) : pathname === item.to || pathname.startsWith(item.to + '/'))
}

function useTheme() {
  const { dark } = useThemeChoice()
  const set = (c: ThemeChoice) => {
    applyTheme(c)
    put('/profile', { theme: c }).catch(() => undefined)
  }
  return { dark, set }
}

/** Touch-only devices: the examination is taken on a physical keyboard, so say so up front. */
function useTouchOnly() {
  const [touchOnly] = useState(() => matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches)
  return touchOnly
}

function useSignOut() {
  const logout = useLogout()
  const navigate = useNavigate()
  return () => logout.mutate(undefined, { onSettled: () => navigate('/login') })
}

export function Layout() {
  const { data: me } = useMe()
  const appearance = useAppearance()
  const location = useLocation()
  // The menu belongs to the page it was opened on, so following a link closes it.
  const [menuPath, setMenuPath] = useState<string | null>(null)
  const menuOpen = menuPath === location.pathname
  useProfileTheme()

  useEffect(() => watchSystemTheme(), [])

  const admin = isAdmin(me)
  const sidebar = appearance.nav === 'sidebar'

  return (
    <div className={cx('min-h-full', sidebar && 'lg:flex lg:items-start')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      {sidebar && <Sidebar admin={admin} />}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <TopBar sidebar={sidebar} admin={admin} menuOpen={menuOpen} onMenu={() => setMenuPath(menuOpen ? null : location.pathname)} />
        {menuOpen && <MobileMenu admin={admin} sidebar={sidebar} />}
        <KeyboardNotice />
        <main id="main" className="w-full flex-1 px-[clamp(1rem,3vw,3rem)] py-6 lg:py-8">
          <Outlet />
        </main>
        <footer className={cx('border-t border-line px-[clamp(1rem,3vw,3rem)] py-4 text-xs text-ink-3', sidebar && 'lg:hidden')}>
          <p>
            LDC Practice Lab is an independent practice tool. It is <strong>not affiliated with, endorsed by or connected to</strong> the Rajasthan Staff Selection Board (RSSB). Always
            follow the board's official notifications and instructions.{' '}
            <NavLink to="/about" className="underline hover:text-ink">
              Sources &amp; exam rules
            </NavLink>
          </p>
        </footer>
      </div>
    </div>
  )
}

function Brand({ onDark }: { onDark?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5">
      <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-8 w-8 shrink-0" />
      <span className="min-w-0 leading-tight">
        <span className={cx('block font-semibold', onDark ? 'text-side-ink' : 'text-ink')}>LDC Practice Lab</span>
        <span className={cx('block text-xs', onDark ? 'text-side-muted' : 'text-ink-3')}>Phase-II skill test practice</span>
      </span>
    </Link>
  )
}

/** Sticky, screen-height sidebar (large screens only; smaller screens get the top bar and menu). */
function Sidebar({ admin }: { admin: boolean }) {
  const active = useActive()
  const { pathname } = useLocation()
  const link = (item: NavItem) => {
    const on = active(item)
    return (
      <li key={item.to}>
        <NavLink
          to={item.to}
          aria-current={on ? 'page' : undefined}
          className={cx(
            'relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium',
            on ? 'bg-side-active text-side-ink before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[3px] before:rounded-full before:bg-side-accent' : 'text-side-text hover:bg-side-hover hover:text-side-ink',
          )}
        >
          <span className={on ? 'text-side-accent' : 'text-side-muted'}>
            <Icon name={item.icon} />
          </span>
          {item.label}
        </NavLink>
      </li>
    )
  }

  return (
    <aside aria-label="Sidebar" className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col overflow-y-auto bg-side px-3 py-5 lg:flex">
      <div className="px-2">
        <Brand onDark />
      </div>

      <nav aria-label="Main" className="mt-7 flex-1">
        <ul className="space-y-0.5">
          {primary.map((item) =>
            item.to === '/practice' ? (
              <li key={item.to}>
                <ul className="space-y-0.5">
                  {link(item)}
                  {practiceLinks.map((p) => {
                    const on = pathname === p.to
                    return (
                      <li key={p.to}>
                        <NavLink
                          to={p.to}
                          aria-current={on ? 'page' : undefined}
                          className={cx(
                            'ml-8 flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-[13px]',
                            on ? 'font-medium text-side-ink' : 'text-side-text hover:bg-side-hover hover:text-side-ink',
                          )}
                        >
                          <span className="truncate">{p.label}</span>
                          <span className={cx('text-[11px] tabular-nums', on ? 'text-side-accent' : 'text-side-muted')}>P{p.number}</span>
                        </NavLink>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ) : (
              link(item)
            ),
          )}
        </ul>

        <p className="mt-6 mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-side-muted uppercase">More</p>
        <ul className="space-y-0.5">{secondary.map(link)}</ul>

        <ul className="mt-6 space-y-0.5 border-t border-side-line pt-4">
          {link(settingsItem)}
          {admin && link(adminItem)}
        </ul>
      </nav>

      <div className="mt-6 space-y-3">
        <ExamWindowCard />
        <UserRow />
        <p className="px-2 text-[11px] leading-relaxed text-side-muted">
          Independent practice tool. Not affiliated with RSSB.{' '}
          <Link to="/about" className="underline hover:text-side-ink">
            Sources &amp; rules
          </Link>
        </p>
      </div>
    </aside>
  )
}

/** Exam window from the cycle configuration, with a countdown when the dates can be read. */
function ExamWindowCard({ compact }: { compact?: boolean }) {
  const { data } = useExamCycle()
  const [now] = useState(() => new Date())
  const text = data?.config.examDates
  if (!text) return null
  const w = parseExamWindow(text)
  const status = w ? windowStatus(w, now) : null
  if (compact)
    return (
      <span className="hidden items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-xs text-ink-2 md:inline-flex" title={`Exam dates: ${text}`}>
        <Icon name="calendar" className="h-3.5 w-3.5" />
        {status ? countdownText(status) : text}
      </span>
    )
  return (
    <div className="rounded-lg border border-side-line bg-side-hover px-3 py-2.5" title={`Exam dates: ${text}`}>
      <p className="text-[11px] font-semibold tracking-wider text-side-muted uppercase">Exam window</p>
      <p className="mt-0.5 text-sm font-medium text-side-ink">{w ? windowLabel(w) : text}</p>
      {status && <p className={cx('text-xs', status.state === 'before' && status.days <= 7 ? 'text-side-accent' : 'text-side-text')}>{countdownText(status)}</p>}
    </div>
  )
}

function UserRow() {
  const { data: me } = useMe()
  const theme = useTheme()
  const signOut = useSignOut()
  const user = me?.authenticated ? me : null
  if (!user) return null
  const btn = 'rounded-md p-1.5 text-side-muted hover:bg-side-hover hover:text-side-ink'
  return (
    <div className="flex items-center gap-2 px-1">
      <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-side-active text-sm font-semibold text-side-ink">
        {user.displayName.trim().charAt(0).toUpperCase() || '?'}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-side-ink" title={user.email}>
        {user.displayName}
      </span>
      <OnlineStatus />
      <button type="button" className={btn} onClick={() => theme.set(theme.dark ? 'light' : 'dark')} aria-label={theme.dark ? 'Switch to light theme' : 'Switch to dark theme'} title={theme.dark ? 'Light theme' : 'Dark theme'}>
        <Icon name={theme.dark ? 'sun' : 'moon'} className="h-4.5 w-4.5" />
      </button>
      <button type="button" className={btn} onClick={signOut} aria-label="Sign out" title="Sign out">
        <Icon name="signout" className="h-4.5 w-4.5" />
      </button>
    </div>
  )
}

/** Top bar: the whole navigation when "Top bar" is chosen; otherwise only on screens too small for the sidebar. */
function TopBar({ sidebar, admin, menuOpen, onMenu }: { sidebar: boolean; admin: boolean; menuOpen: boolean; onMenu: () => void }) {
  const active = useActive()
  const theme = useTheme()
  const signOut = useSignOut()
  const { data: me } = useMe()
  const user = me?.authenticated ? me : null
  const items = [...primary, ...secondary, settingsItem, ...(admin ? [adminItem] : [])]
  return (
    <header className={cx('sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur', sidebar && 'lg:hidden')}>
      <div className="flex h-15 items-center gap-3 px-[clamp(1rem,3vw,3rem)]">
        <Brand />
        {!sidebar && (
          <nav aria-label="Main" className="ml-6 hidden flex-1 items-center gap-1 xl:flex">
            {items.map((item) => {
              const on = active(item)
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  aria-current={on ? 'page' : undefined}
                  className={cx('rounded-md px-2.5 py-1.5 text-sm font-medium whitespace-nowrap', on ? 'bg-brand-soft text-brand' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}
                >
                  {item.label}
                </NavLink>
              )
            })}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <ExamWindowCard compact />
          <OnlineStatus />
          {!sidebar && user && (
            <div className="hidden items-center gap-1 xl:flex">
              <button
                type="button"
                className="rounded-md p-2 text-ink-2 hover:bg-surface-2 hover:text-ink"
                onClick={() => theme.set(theme.dark ? 'light' : 'dark')}
                aria-label={theme.dark ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme.dark ? 'Light theme' : 'Dark theme'}
              >
                <Icon name={theme.dark ? 'sun' : 'moon'} />
              </button>
              <button type="button" className="rounded-md px-2.5 py-1.5 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink" onClick={signOut} title={user.email}>
                Sign out
              </button>
            </div>
          )}
          <button
            type="button"
            className={cx('rounded-md p-2 text-ink-2 hover:bg-surface-2', sidebar ? 'lg:hidden' : 'xl:hidden')}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            aria-label="Menu"
            onClick={onMenu}
          >
            <Icon name={menuOpen ? 'close' : 'menu'} />
          </button>
        </div>
      </div>
    </header>
  )
}

function MobileMenu({ admin, sidebar }: { admin: boolean; sidebar: boolean }) {
  const active = useActive()
  const theme = useTheme()
  const signOut = useSignOut()
  const { pathname } = useLocation()
  const { data: me } = useMe()
  const linkClass = (on: boolean) => cx('flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm', on ? 'bg-brand-soft font-medium text-brand' : 'text-ink-2 hover:bg-surface-2')
  const row = (item: NavItem) => (
    <NavLink key={item.to} to={item.to} className={linkClass(active(item))}>
      <Icon name={item.icon} className="h-4.5 w-4.5" />
      {item.label}
    </NavLink>
  )
  return (
    <nav id="mobile-nav" aria-label="Main" className={cx('border-b border-line bg-surface px-[clamp(1rem,3vw,3rem)] py-3', sidebar ? 'lg:hidden' : 'xl:hidden')}>
      <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2 md:grid-cols-3">
        <div className="space-y-1">
          {primary.map((item) =>
            item.to === '/practice' ? (
              <div key={item.to} className="space-y-1">
                {row(item)}
                <div className="ml-7 grid gap-0.5">
                  {practiceLinks.map((p) => (
                    <NavLink key={p.to} to={p.to} className={cx('rounded-md px-3 py-1.5 text-sm', pathname === p.to ? 'font-medium text-brand' : 'text-ink-2 hover:bg-surface-2')}>
                      {p.label} <span className="text-xs text-ink-3">· P{p.number}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            ) : (
              row(item)
            ),
          )}
        </div>
        <div className="space-y-1">{secondary.map(row)}</div>
        <div className="space-y-1">
          {row(settingsItem)}
          {admin && row(adminItem)}
          <button type="button" className={linkClass(false) + ' w-full'} onClick={() => theme.set(theme.dark ? 'light' : 'dark')}>
            <Icon name={theme.dark ? 'sun' : 'moon'} className="h-4.5 w-4.5" />
            {theme.dark ? 'Light theme' : 'Dark theme'}
          </button>
          {me?.authenticated && (
            <button type="button" className={linkClass(false) + ' w-full'} onClick={signOut}>
              <Icon name="signout" className="h-4.5 w-4.5" />
              Sign out
            </button>
          )}
        </div>
      </div>
    </nav>
  )
}

function KeyboardNotice() {
  const touchOnly = useTouchOnly()
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('ldc.kbNotice') === '1')
  if (!touchOnly || hidden) return null
  return (
    <div className="border-b border-warn/30 bg-warn-soft px-[clamp(1rem,3vw,3rem)] py-2 text-sm text-ink">
      <div className="flex items-start justify-between gap-3">
        <p>
          <strong>A physical keyboard is needed.</strong> The RSSB tests are taken on a computer keyboard (DevLys 010 for Hindi). Lessons and results work on this device,
          but timed typing and Word/Excel tests should be practised on a computer.
        </p>
        <button
          type="button"
          className="shrink-0 text-ink-2 underline"
          onClick={() => {
            sessionStorage.setItem('ldc.kbNotice', '1')
            setHidden(true)
          }}
        >
          Dismiss
        </button>
      </div>
    </div>
  )
}

/**
 * Bare layout for sign-in pages and full-screen exam screens. These screens keep the default text size and spacing
 * (data-focus on <html>), so a practice paper looks like the real one whatever the appearance settings are.
 */
export function BareLayout() {
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.focus = ''
    return () => {
      delete root.dataset.focus
    }
  }, [])
  return (
    <div className="flex min-h-full flex-col">
      <main id="main" className="flex-1">
        <Outlet />
      </main>
    </div>
  )
}
