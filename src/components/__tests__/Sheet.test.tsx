// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Sheet } from '../Sheet'

/** jsdom has neither pointer capture nor pointer coordinates. */
beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn()
})
afterEach(cleanup)

function pointer(type: string, clientY: number, timeStamp: number): Event {
  const event = new MouseEvent(type, { bubbles: true, clientY })
  Object.defineProperty(event, 'timeStamp', { value: timeStamp })
  return event
}

function open(onClose?: () => void) {
  render(
    <Sheet label="Test sheet" className="panel" scrimClassName="scrim" onClose={onClose}>
      <p>inside</p>
    </Sheet>,
  )
  const panel = screen.getByRole('dialog', { name: 'Test sheet' })
  return { panel, grabber: panel.querySelector<HTMLElement>('[data-sheet="grabber"]') }
}

/** Not zero: React reads a falsy timestamp as "now". */
const START_MS = 1000

function dragBy(grabber: HTMLElement, distance: number, ms: number) {
  fireEvent(grabber, pointer('pointerdown', 100, START_MS))
  fireEvent(grabber, pointer('pointermove', 100 + distance, START_MS + ms))
  fireEvent(grabber, pointer('pointerup', 100 + distance, START_MS + ms))
}

describe('Sheet', () => {
  it('closes when dragged well down', () => {
    const onClose = vi.fn()
    dragBy(open(onClose).grabber!, 200, 1000)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('closes on a short, fast flick', () => {
    const onClose = vi.fn()
    dragBy(open(onClose).grabber!, 60, 50)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('springs back from a small, slow drag', () => {
    const onClose = vi.fn()
    const { panel, grabber } = open(onClose)
    dragBy(grabber!, 40, 1000)
    expect(onClose).not.toHaveBeenCalled()
    expect(panel.style.translate).toBe('')
  })

  it('offers no way to wave away a sheet that must be answered', () => {
    expect(open().grabber).toBeNull()
  })
})
