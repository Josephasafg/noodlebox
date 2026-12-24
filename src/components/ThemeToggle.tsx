import { useTheme, type ThemeChoice } from '../hooks/useTheme'
import styles from './ThemeToggle.module.css'

const NEXT_LABEL: Record<ThemeChoice, string> = {
  light: 'Switch to dark theme',
  dark: 'Match the system theme',
  system: 'Switch to light theme',
}

const TITLE: Record<ThemeChoice, string> = {
  light: 'Theme: light',
  dark: 'Theme: dark',
  system: 'Theme: system',
}

/**
 * One pill that steps light → dark → system. A tri-state control needs no
 * popover, and "system" stays reachable after the user has overridden it.
 */
export function ThemeToggle() {
  const { choice, cycle } = useTheme()

  return (
    <button
      type="button"
      className={styles.trigger}
      onClick={cycle}
      title={TITLE[choice]}
      aria-label={NEXT_LABEL[choice]}
    >
      {choice === 'light' ? <SunIcon /> : choice === 'dark' ? <MoonIcon /> : <AutoIcon />}
    </button>
  )
}

function SunIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      className={styles.icon}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
    </svg>
  )
}

function MoonIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      className={styles.icon}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
    </svg>
  )
}

/** Half-filled disc: the shared "follows the system" glyph. */
function AutoIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      className={styles.icon}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" />
    </svg>
  )
}
