import type { ReactNode } from 'react'

interface IconProps {
  size?: number
}

/** Drawn rather than typed: iOS swaps glyphs like ▶ for emoji or a fallback font. */
function Icon({ size = 18, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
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
      {children}
    </svg>
  )
}

export function SolosIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 18V6l11-2.5V15" />
      <circle cx="6.5" cy="18" r="2.6" />
      <circle cx="17.5" cy="15" r="2.6" />
    </Icon>
  )
}

export function LibraryIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 4v16M9.5 4v16" />
      <path d="M14 5.2l4.6 14.4" />
    </Icon>
  )
}

export function PlayIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7.5 4.8v14.4L19 12z" fill="currentColor" />
    </Icon>
  )
}

export function StopIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
    </Icon>
  )
}

export function LoadingIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3.5a8.5 8.5 0 1 1-8.5 8.5">
        <animateTransform
          attributeName="transform"
          type="rotate"
          from="0 12 12"
          to="360 12 12"
          dur="0.9s"
          repeatCount="indefinite"
        />
      </path>
    </Icon>
  )
}
