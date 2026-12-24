import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

/**
 * What the user picked. 'system' follows the OS, which is the default — the
 * resolved theme is what actually lands on <html data-theme>.
 */
export type ThemeChoice = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

/** Mirrored by the pre-paint bootstrap in index.html. Keep the two in step. */
export const THEME_STORAGE_KEY = 'noodlebox:theme'

const DARK_QUERY = '(prefers-color-scheme: dark)'

/** Matches --bg-gradient's first stop, so the browser chrome blends in. */
const BROWSER_CHROME: Record<ResolvedTheme, string> = {
  light: '#fef3ec',
  dark: '#1b1526',
}

const CHOICES: readonly ThemeChoice[] = ['light', 'dark', 'system']

function isChoice(value: unknown): value is ThemeChoice {
  return typeof value === 'string' && (CHOICES as readonly string[]).includes(value)
}

/** Private browsing and locked-down storage both throw on access. */
export function readStoredChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    return isChoice(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

function storeChoice(choice: ThemeChoice): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, choice)
  } catch {
    // A preference we cannot persist still applies for this session.
  }
}

export function systemTheme(): ResolvedTheme {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
    ? 'dark'
    : 'light'
}

function subscribeToSystem(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(DARK_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/**
 * Writes the resolved theme where CSS can see it. Every token block keys off
 * `data-theme`, so this one attribute repaints the whole app.
 */
export function applyTheme(theme: ResolvedTheme): void {
  document.documentElement.dataset.theme = theme
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', BROWSER_CHROME[theme])
}

export interface ThemeState {
  choice: ThemeChoice
  resolved: ResolvedTheme
  setChoice: (choice: ThemeChoice) => void
  /** Steps light → dark → system, for a single-button toggle. */
  cycle: () => void
}

export function useTheme(): ThemeState {
  const [choice, setChoiceState] = useState<ThemeChoice>(readStoredChoice)
  // The OS preference is an external store, so an overnight switch to dark
  // repaints a page left open under 'system' without a reload.
  const system = useSyncExternalStore<ResolvedTheme>(
    subscribeToSystem,
    systemTheme,
    () => 'light',
  )
  const resolved: ResolvedTheme = choice === 'system' ? system : choice

  const setChoice = useCallback((next: ThemeChoice) => {
    setChoiceState(next)
    storeChoice(next)
  }, [])

  const cycle = useCallback(() => {
    setChoice(CHOICES[(CHOICES.indexOf(choice) + 1) % CHOICES.length])
  }, [choice, setChoice])

  useEffect(() => {
    applyTheme(resolved)
  }, [resolved])

  return { choice, resolved, setChoice, cycle }
}
