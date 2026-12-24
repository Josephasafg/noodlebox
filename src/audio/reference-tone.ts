// src/audio/reference-tone.ts
// Plays a sustained guitar reference tone for a given target string.

import type { TargetString } from '../theory/tuning'
import { midiToNoteName, readyInstrument } from './instrument'

export interface ToneHandle {
  stop: () => void
}

export async function playReferenceTone(
  target: TargetString,
  durationSec = 2.4,
): Promise<ToneHandle> {
  const { guitar, context } = await readyInstrument()
  const stop = guitar.start({
    note: midiToNoteName(target.midi),
    time: context.currentTime + 0.02,
    duration: durationSec,
    velocity: 100,
  })
  return {
    stop: () => {
      try {
        stop?.(context.currentTime + 0.02)
      } catch {
        /* ignore */
      }
    },
  }
}
