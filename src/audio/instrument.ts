import { claimPlayback, wake } from './session'

export type Soundfont = {
  context: AudioContext
  loaded: () => Promise<Soundfont>
  start: (opts: {
    note: string
    time?: number
    duration?: number
    velocity?: number
  }) => (time?: number) => void
  stop: () => void
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

export function midiToNoteName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1
  return `${NOTE_NAMES[midi % 12]}${octave}`
}

/** Bundled with the app, so it sounds without a connection. */
const GUITAR_SAMPLES = `${import.meta.env.BASE_URL}sounds/acoustic_guitar_steel-mp3.js`

let context: AudioContext | null = null
let loading: Promise<Soundfont> | null = null

function getContext(): AudioContext {
  if (!context) {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    context = new AC()
  }
  return context
}

async function load(ctx: AudioContext): Promise<Soundfont> {
  const { Soundfont: SoundfontCtor } = await import('smplr')
  const guitar = new SoundfontCtor(ctx, {
    instrumentUrl: GUITAR_SAMPLES,
  }) as unknown as Soundfont
  await guitar.loaded()
  return guitar
}

/**
 * The guitar, loaded and audible. Shared by the transport and the tuner so the
 * samples are only fetched once.
 *
 * Call it directly from the tap: iOS only lets a context start inside a user
 * gesture, and that has lapsed by the time the samples have downloaded, so the
 * wake-up is asked for before anything is awaited.
 */
export async function readyInstrument(): Promise<{ guitar: Soundfont; context: AudioContext }> {
  claimPlayback()
  const ctx = getContext()
  const awake = wake(ctx)
  loading ??= load(ctx).catch((problem: unknown) => {
    // One failed load must not leave the app silent until it is reloaded.
    loading = null
    throw problem
  })
  const [guitar] = await Promise.all([loading, awake])
  return { guitar, context: ctx }
}

/** Fetch the player ahead of the first tap. Safe before a user gesture. */
export function preloadGuitar(): void {
  import('smplr').catch(() => {
    /* ignore — will retry on click */
  })
}
