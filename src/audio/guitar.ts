import type { FretNote } from '../theory/fretboard'
import { type ResolvedLickNote } from '../theory/licks'
import { midiToNoteName, readyInstrument } from './instrument'

export { preloadGuitar } from './instrument'

const TUNING_MIDI = [40, 45, 50, 55, 59, 64] as const

function midiOf(note: FretNote): number {
  return TUNING_MIDI[note.stringIdx] + note.fret
}

export interface ScalePlayback {
  stop: () => void
  durationMs: number
  visualStartPerf: number
}

const LOOKAHEAD_S = 0.08

export async function playScaleAudio(
  sequence: FretNote[],
  stepSeconds = 0.26,
): Promise<ScalePlayback> {
  const { guitar, context } = await readyInstrument()

  const audioStart = context.currentTime + LOOKAHEAD_S
  const visualStartPerf = performance.now() + LOOKAHEAD_S * 1000
  const stoppers: Array<(time?: number) => void> = []

  sequence.forEach((n, i) => {
    const name = midiToNoteName(midiOf(n))
    const stop = guitar.start({
      note: name,
      time: audioStart + i * stepSeconds,
      duration: stepSeconds * 1.2,
      velocity: 90,
    })
    if (stop) stoppers.push(stop)
  })

  const durationMs = sequence.length * stepSeconds * 1000

  return {
    stop: () => {
      const fadeAt = context.currentTime + 0.02
      stoppers.forEach((s) => {
        try {
          s(fadeAt)
        } catch {
          /* ignore */
        }
      })
    },
    durationMs,
    visualStartPerf,
  }
}

export interface ScheduledNote {
  midi: number
  /** Seconds after playback start. */
  offsetSeconds: number
  durationSeconds: number
  velocity: number
  /** Index of the notated note this attack came from. */
  noteIndex: number
}

/**
 * Turn notated notes into the exact attacks to schedule — one per note, at the
 * pitch its printed fret number produces, so what you hear always matches what
 * the tab shows.
 *
 * Bends are notated but not sounded. The soundfont cannot glide pitch, and
 * faking one by retriggering the bent-to pitch would sound a note the tab never
 * printed, which is precisely the mismatch this function exists to prevent.
 */
export function lickSchedule(
  notes: readonly ResolvedLickNote[],
  bpm: number,
  /** Semitones to detune every string by, for tabs written in a lower tuning. */
  semitoneShift = 0,
): ScheduledNote[] {
  const secPerBeat = 60 / bpm
  return notes.map((n, i) => ({
    midi: midiOf(n) + semitoneShift,
    offsetSeconds: n.beat * secPerBeat,
    durationSeconds: Math.max(0.08, n.length * secPerBeat * 1.1),
    // Legato marks are quieter — they are not picked.
    velocity: n.art === 'hammer' || n.art === 'pull' ? 72 : 92,
    noteIndex: n.noteIndex ?? i,
  }))
}

/** Play a lick using its own rhythm rather than a fixed step. */
export async function playLickAudio(
  notes: readonly ResolvedLickNote[],
  bpm: number,
  semitoneShift = 0,
): Promise<ScalePlayback> {
  const { guitar, context } = await readyInstrument()

  const schedule = lickSchedule(notes, bpm, semitoneShift)
  const audioStart = context.currentTime + LOOKAHEAD_S
  const visualStartPerf = performance.now() + LOOKAHEAD_S * 1000
  const stoppers: Array<(time?: number) => void> = []

  for (const s of schedule) {
    const stop = guitar.start({
      note: midiToNoteName(s.midi),
      time: audioStart + s.offsetSeconds,
      duration: s.durationSeconds,
      velocity: s.velocity,
    })
    if (stop) stoppers.push(stop)
  }

  const secPerBeat = 60 / bpm
  const totalBeats = notes.reduce((max, n) => Math.max(max, n.beat + n.length), 0)

  return {
    stop: () => {
      const fadeAt = context.currentTime + 0.02
      stoppers.forEach((s) => {
        try {
          s(fadeAt)
        } catch {
          /* ignore */
        }
      })
    },
    durationMs: totalBeats * secPerBeat * 1000,
    visualStartPerf,
  }
}
