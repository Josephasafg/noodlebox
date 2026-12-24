// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ThemeToggle } from '../ThemeToggle'
import { THEME_STORAGE_KEY } from '../../hooks/useTheme'

/** jsdom has no matchMedia; this one is switchable so 'system' can be driven. */
function stubMatchMedia(dark: boolean) {
  const listeners = new Set<() => void>()
  const query = {
    matches: dark,
    addEventListener: (_: string, fn: () => void) => void listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => void listeners.delete(fn),
  }
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  )
  return {
    setDark(next: boolean) {
      query.matches = next
      act(() => listeners.forEach((fn) => fn()))
    },
  }
}

function theme(): string | undefined {
  return document.documentElement.dataset.theme
}

function chrome(): string | null | undefined {
  return document.querySelector('meta[name="theme-color"]')?.getAttribute('content')
}

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
  document.head.innerHTML = '<meta name="theme-color" content="#fef3ec" />'
  stubMatchMedia(false)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ThemeToggle', () => {
  it('follows the system preference until the user picks a theme', () => {
    stubMatchMedia(true)
    render(<ThemeToggle />)
    expect(theme()).toBe('dark')
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Theme: system')
  })

  it('steps light, dark, then back to system', () => {
    render(<ThemeToggle />)
    const button = screen.getByRole('button')
    expect(theme()).toBe('light')

    fireEvent.click(button)
    expect(button).toHaveAttribute('title', 'Theme: light')
    expect(theme()).toBe('light')

    fireEvent.click(button)
    expect(button).toHaveAttribute('title', 'Theme: dark')
    expect(theme()).toBe('dark')

    fireEvent.click(button)
    expect(button).toHaveAttribute('title', 'Theme: system')
    expect(theme()).toBe('light')
  })

  it('remembers the choice across mounts', () => {
    render(<ThemeToggle />)
    fireEvent.click(screen.getByRole('button')) // light
    fireEvent.click(screen.getByRole('button')) // dark
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')

    cleanup()
    delete document.documentElement.dataset.theme
    render(<ThemeToggle />)
    expect(theme()).toBe('dark')
  })

  it('repaints when the system flips while following it', () => {
    const media = stubMatchMedia(false)
    render(<ThemeToggle />)
    expect(theme()).toBe('light')

    media.setDark(true)
    expect(theme()).toBe('dark')
  })

  it('ignores a system flip once the user has overridden it', () => {
    const media = stubMatchMedia(false)
    render(<ThemeToggle />)
    fireEvent.click(screen.getByRole('button')) // pinned to light

    media.setDark(true)
    expect(theme()).toBe('light')
  })

  it('matches the browser chrome to the theme', () => {
    render(<ThemeToggle />)
    expect(chrome()).toBe('#fef3ec')

    fireEvent.click(screen.getByRole('button')) // light
    fireEvent.click(screen.getByRole('button')) // dark
    expect(chrome()).toBe('#1b1526')
  })

  it('still applies a theme when storage is unavailable', () => {
    const denied = () => {
      throw new Error('denied')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(denied)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied)

    render(<ThemeToggle />)
    expect(theme()).toBe('light')
    fireEvent.click(screen.getByRole('button'))
    fireEvent.click(screen.getByRole('button'))
    expect(theme()).toBe('dark')

    vi.restoreAllMocks()
  })

  it('names the theme it would switch to, for a screen reader', () => {
    render(<ThemeToggle />)
    expect(screen.getByRole('button')).toHaveAccessibleName('Switch to light theme')

    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('button')).toHaveAccessibleName('Switch to dark theme')
  })
})
