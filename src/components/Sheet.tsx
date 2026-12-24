import { useRef, type PointerEvent, type ReactNode } from 'react'
import { Portal } from './Portal'

/** Far enough down, or fast enough, that letting go means "put it away". */
const DISMISS_PX = 110
const DISMISS_PX_PER_MS = 0.6

interface Props {
  label: string
  className: string
  scrimClassName: string
  /** Leave out for a sheet that must be answered rather than waved away. */
  onClose?: () => void
  /** Covers a landscape phone edge to edge instead of docking to its side. */
  fullInLandscape?: boolean
  children: ReactNode
}

/**
 * A modal over the page: a centred dialog on a large screen, a glass sheet on a
 * phone, where it can also be dragged down to dismiss. `styles/mobile.css` lays
 * out the phone forms from the `data-sheet` attributes.
 */
export function Sheet({
  label,
  className,
  scrimClassName,
  onClose,
  fullInLandscape = false,
  children,
}: Props) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ y: number; at: number } | null>(null)

  const grab = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { y: e.clientY, at: e.timeStamp }
    if (panelRef.current) panelRef.current.style.transition = 'none'
  }

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || !panelRef.current) return
    const dy = Math.max(0, e.clientY - dragRef.current.y)
    panelRef.current.style.translate = `0 ${dy}px`
  }

  const settle = () => {
    dragRef.current = null
    if (!panelRef.current) return
    panelRef.current.style.transition = ''
    panelRef.current.style.translate = ''
  }

  const release = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    const dy = e.clientY - dragRef.current.y
    const speed = dy / Math.max(1, e.timeStamp - dragRef.current.at)
    if (dy > DISMISS_PX || (dy > 24 && speed > DISMISS_PX_PER_MS)) {
      dragRef.current = null
      onClose?.()
      return
    }
    settle()
  }

  return (
    <Portal>
      <div className={scrimClassName} data-sheet="scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className={className}
        data-sheet="panel"
        data-full={fullInLandscape || undefined}
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        {onClose && (
          <div
            data-sheet="grabber"
            aria-hidden="true"
            onPointerDown={grab}
            onPointerMove={drag}
            onPointerUp={release}
            onPointerCancel={settle}
          />
        )}
        {children}
      </div>
    </Portal>
  )
}
