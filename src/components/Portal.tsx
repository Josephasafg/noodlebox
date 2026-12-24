// src/components/Portal.tsx
// Renders children into document.body so they escape ancestor stacking
// contexts (e.g. the side rail's backdrop-filter, which would otherwise
// trap a position:fixed drawer inside the rail's 56px column).

import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Outlasts the exit animations in styles/mobile.css. */
const EXIT_MS = 320

/**
 * Closing a sheet unmounts it at once, which leaves nothing on screen to
 * animate. A lifeless copy stands in for it and plays the way out instead, so
 * no component has to stay mounted past the moment it was closed.
 */
function playExit(host: HTMLElement): void {
  if (typeof host.animate !== 'function' || !host.querySelector('[data-sheet]')) return
  const ghost = host.cloneNode(true) as HTMLElement
  ghost.dataset.ghost = ''
  ghost.inert = true
  ghost.setAttribute('aria-hidden', 'true')
  for (const el of ghost.querySelectorAll('[role]')) el.removeAttribute('role')
  document.body.appendChild(ghost)

  // A clone starts scrolled to the top; put every list back where it was.
  const copies = ghost.querySelectorAll('*')
  host.querySelectorAll('*').forEach((el, i) => {
    if (el.scrollTop > 0) copies[i].scrollTop = el.scrollTop
  })
  window.setTimeout(() => ghost.remove(), EXIT_MS)
}

export function Portal({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)

  useEffect(() => {
    if (typeof document === 'undefined') return
    const el = document.createElement('div')
    el.dataset.portal = 'overlay'
    el.style.position = 'relative'
    el.style.zIndex = '1000'
    document.body.appendChild(el)
    setHost(el)
    return () => {
      document.body.removeChild(el)
    }
  }, [])

  // A layout effect, because its cleanup runs while the children are still in
  // the host; by the time the passive one above does, React has removed them.
  useLayoutEffect(() => {
    if (!host) return
    return () => playExit(host)
  }, [host])

  if (!host) return null
  return createPortal(children, host)
}
