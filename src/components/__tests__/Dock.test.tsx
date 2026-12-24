// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Dock } from '../Dock'

const NAMES = ['key', 'solos', 'library', 'tune']
const WIDTH = 80
const BAR_TOP = 700
const centerOf = (name: string) => NAMES.indexOf(name) * WIDTH + WIDTH / 2

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn()
})
afterEach(cleanup)

/** jsdom lays nothing out, so the bar is given the geometry a phone would. */
function draw({ asBar = true } = {}) {
  const opened = vi.fn()
  render(
    <Dock>
      {NAMES.map((name) => (
        <button key={name} type="button" data-dock="item" onClick={() => opened(name)}>
          {name}
        </button>
      ))}
    </Dock>,
  )
  const buttons = NAMES.map((name) => screen.getByRole('button', { name }))
  buttons.forEach((el, i) => {
    el.getBoundingClientRect = () => ({ left: i * WIDTH, width: WIDTH }) as DOMRect
  })
  const bar = buttons[0].parentElement!
  bar.getBoundingClientRect = () => ({ left: 0, top: BAR_TOP, bottom: BAR_TOP + 60 }) as DOMRect
  const lens = bar.firstElementChild!
  lens.getClientRects = () => (asBar ? [{}] : []) as unknown as DOMRectList

  const touch = (type: string, from: string, clientX: number, clientY = BAR_TOP + 30) => {
    const event = new MouseEvent(type, { bubbles: true, clientX, clientY })
    Object.assign(event, { isPrimary: true, pointerId: 1 })
    fireEvent(screen.getByRole('button', { name: from }), event)
  }
  return { opened, bar, touch }
}

describe('sliding along the dock', () => {
  it('opens the tab the finger lifts from, not the one it landed on', () => {
    const { opened, touch } = draw()
    touch('pointerdown', 'key', centerOf('key'))
    touch('pointermove', 'key', centerOf('solos'))
    touch('pointermove', 'key', centerOf('library'))
    expect(opened).not.toHaveBeenCalled()
    touch('pointerup', 'key', centerOf('library'))
    expect(opened.mock.calls).toEqual([['library']])
  })

  it('marks the tab under the finger as it goes, and clears up after', () => {
    const { bar, touch } = draw()
    const under = () => bar.querySelector('[data-under]')?.textContent
    touch('pointerdown', 'key', centerOf('key'))
    expect(under()).toBe('key')
    touch('pointermove', 'key', centerOf('tune'))
    expect(under()).toBe('tune')
    touch('pointerup', 'key', centerOf('tune'))
    expect(under()).toBeUndefined()
    expect(bar).not.toHaveAttribute('data-sliding')
  })

  it('leaves a plain tap to the button itself, so it never opens twice', () => {
    const { opened, touch } = draw()
    touch('pointerdown', 'solos', centerOf('solos'))
    touch('pointermove', 'solos', centerOf('solos') + 3)
    touch('pointerup', 'solos', centerOf('solos') + 3)
    expect(opened).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'solos' }))
    expect(opened).toHaveBeenCalledOnce()
  })

  it('opens nothing when the finger is lifted well away from the bar', () => {
    const { opened, touch } = draw()
    touch('pointerdown', 'key', centerOf('key'))
    touch('pointermove', 'key', centerOf('library'), 400)
    touch('pointerup', 'key', centerOf('library'), 400)
    expect(opened).not.toHaveBeenCalled()
  })

  it('stays out of the way where the triggers are separate pills', () => {
    const { opened, bar, touch } = draw({ asBar: false })
    touch('pointerdown', 'key', centerOf('key'))
    touch('pointermove', 'key', centerOf('library'))
    touch('pointerup', 'key', centerOf('library'))
    expect(opened).not.toHaveBeenCalled()
    expect(bar).not.toHaveAttribute('data-sliding')
  })
})
