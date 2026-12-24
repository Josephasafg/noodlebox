import { useEffect, useRef, type ReactNode } from 'react'

const ITEMS = '[data-dock="item"]'
/** Further than this and a press has become a slide. */
const SLIDE_PX = 8
/** Let go this far above or below the bar and nothing opens. */
const ESCAPE_PX = 70
/** Long enough to outlast the click a browser may add after a slide. */
const STRAY_CLICK_MS = 400

interface Slide {
  startX: number
  moved: boolean
  items: { el: HTMLElement; center: number }[]
  under: HTMLElement
}

/**
 * The row of triggers that forms the bottom bar on a phone. A finger can press
 * anywhere on it and slide along, with a glass lens following, and the tab it
 * lifts from is the one that opens. Tapping still goes through the buttons
 * themselves, so nothing here is needed to use them.
 *
 * The listeners are native because the sheets these triggers open are rendered
 * inside them: React would bubble every touch in a sheet up to this bar.
 */
export function Dock({ children }: { children: ReactNode }) {
  const barRef = useRef<HTMLDivElement | null>(null)
  const lensRef = useRef<HTMLSpanElement | null>(null)

  useEffect(() => {
    const bar = barRef.current
    const lens = lensRef.current
    if (!bar || !lens) return

    let slide: Slide | null = null
    let ignoreClicksUntil = 0

    const moveLens = (center: number) => {
      const left = center - bar.getBoundingClientRect().left - bar.clientLeft
      lens.style.translate = `${left - lens.offsetWidth / 2}px 0`
    }

    const nearest = ({ items }: Slide, x: number) =>
      items.reduce((a, b) => (Math.abs(b.center - x) < Math.abs(a.center - x) ? b : a))

    const onDown = (e: PointerEvent) => {
      // The lens is only drawn where the triggers form a bar.
      if (!e.isPrimary || lens.getClientRects().length === 0) return
      const items = [...bar.querySelectorAll<HTMLElement>(ITEMS)].map((el) => {
        const { left, width } = el.getBoundingClientRect()
        return { el, center: left + width / 2, width }
      })
      if (items.length === 0) return
      slide = { startX: e.clientX, moved: false, items, under: items[0].el }
      const start = nearest(slide, e.clientX)
      slide.under = start.el
      start.el.dataset.under = ''
      lens.style.width = `${items[0].width}px`
      moveLens(start.center)
      bar.dataset.sliding = ''
    }

    const onMove = (e: PointerEvent) => {
      if (!slide || !e.isPrimary) return
      if (!slide.moved) {
        if (Math.abs(e.clientX - slide.startX) < SLIDE_PX) return
        slide.moved = true
        bar.setPointerCapture(e.pointerId)
      }
      const first = slide.items[0].center
      const last = slide.items[slide.items.length - 1].center
      moveLens(Math.min(last, Math.max(first, e.clientX)))
      const { el } = nearest(slide, e.clientX)
      if (el === slide.under) return
      delete slide.under.dataset.under
      el.dataset.under = ''
      slide.under = el
    }

    const settle = () => {
      if (!slide) return
      const { under, items } = slide
      const home = items.find(({ el }) => el === under)
      if (home) moveLens(home.center)
      delete under.dataset.under
      delete bar.dataset.sliding
      slide = null
    }

    const onUp = (e: PointerEvent) => {
      if (!slide || !e.isPrimary) return
      const { moved, under } = slide
      const { top, bottom } = bar.getBoundingClientRect()
      settle()
      if (!moved) return
      ignoreClicksUntil = performance.now() + STRAY_CLICK_MS
      if (e.clientY > top - ESCAPE_PX && e.clientY < bottom + ESCAPE_PX) under.click()
    }

    // The browser's own click after a slide would land on the tab it began on.
    const onClick = (e: MouseEvent) => {
      if (!e.isTrusted || performance.now() > ignoreClicksUntil) return
      e.stopPropagation()
      e.preventDefault()
    }

    bar.addEventListener('pointerdown', onDown)
    bar.addEventListener('pointermove', onMove)
    bar.addEventListener('pointerup', onUp)
    bar.addEventListener('pointercancel', settle)
    bar.addEventListener('click', onClick, true)
    return () => {
      bar.removeEventListener('pointerdown', onDown)
      bar.removeEventListener('pointermove', onMove)
      bar.removeEventListener('pointerup', onUp)
      bar.removeEventListener('pointercancel', settle)
      bar.removeEventListener('click', onClick, true)
    }
  }, [])

  return (
    <div className="app__tabs" ref={barRef}>
      <span className="app__lens" ref={lensRef} aria-hidden="true" />
      {children}
    </div>
  )
}
