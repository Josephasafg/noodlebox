// src/audio/pitch.ts
// Live pitch detection using the McLeod pitch method (MPM).
// Streams frequency estimates from a microphone via Web Audio.

import { beginCapture, endCapture, wake } from './session'

export interface PitchSample {
  /** Detected fundamental in Hz, or null if no clear pitch. */
  freq: number | null
  /** RMS of the analysis frame (0..1-ish), useful for "is anything playing?" */
  rms: number
  /** Confidence 0..1; we only emit values when reasonably confident. */
  clarity: number
}

export interface PitchStream {
  stop: () => Promise<void>
  /** The rate the mic actually runs at. Handy when a reading looks wrong. */
  sampleRate: number
  /** The input device the browser gave us, when it says. */
  deviceLabel: string
}

/** 4096 @ 48kHz is ~85ms — enough of a window to see several periods of low E. */
const BUFFER_SIZE = 4096
/**
 * Only an early-out for frames with nothing in them — the clarity gate is what
 * actually rejects noise, and it does so at every room-tone level tested. Set
 * low so a decaying note stays tracked as it fades rather than cutting out a
 * second after the pluck. Exported so the UI can tell "the mic is dead" apart
 * from "nothing locked yet".
 */
export const SIGNAL_FLOOR = 0.0005
const MIN_RMS = SIGNAL_FLOOR
const MIN_CLARITY = 0.75
/**
 * A peak this close to the strongest one is treated as the true period. Peaks at
 * exact multiples of the period score just as high as the period itself, so
 * "strongest wins" reports the note an octave (or two) down; "earliest good one
 * wins" is what makes MPM octave-safe.
 */
const PEAK_PICK_RATIO = 0.9
/**
 * Below the lowest note any tuning here uses (D2 = 73.4, in Drop D and friends)
 * with room to be flat, but above 60 Hz mains hum — which is periodic enough to
 * lock at 0.97 clarity if the range is allowed to reach it.
 */
const MIN_FREQ = 68
const MAX_FREQ = 1200  // well above e1 fret 24 stuff
/** The detector is far cheaper than it is useful at 60fps; a needle only needs 30. */
const DETECT_INTERVAL_MS = 33

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  // All three reshape the signal to flatter speech, which is the opposite of
  // what a pitch detector wants.
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
}

async function openMic(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS, video: false })
  } catch (err) {
    // Some devices reject the processing constraints outright rather than
    // ignoring them. A plain mic still tunes fine, so it beats failing.
    if (err instanceof Error && (err.name === 'OverconstrainedError' || err.name === 'NotReadableError')) {
      return navigator.mediaDevices.getUserMedia({ audio: true, video: false })
    }
    throw err
  }
}

/**
 * Start the mic and call `onSample` ~30×/sec with the latest pitch estimate.
 * Throws if the user denies mic access.
 */
export async function startPitchStream(
  onSample: (s: PitchSample) => void,
): Promise<PitchStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      throw new Error(
        'Microphone access requires HTTPS. Open the published site (https://…) on this device, or use Safari/Chrome on the same machine running localhost.',
      )
    }
    throw new Error('Microphone API not available in this browser.')
  }
  beginCapture()
  const stream = await openMic().catch((problem: unknown) => {
    endCapture()
    throw problem
  })

  const AC = window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  // Deliberately no sampleRate here. Pinning a rate the input device does not
  // run at makes Safari hand back a silent MediaStreamSource, and costs a
  // resample everywhere else; `ctx.sampleRate` is what the maths uses anyway.
  const ctx = new AC()
  await wake(ctx)

  const source = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = BUFFER_SIZE
  analyser.smoothingTimeConstant = 0
  source.connect(analyser)

  const buf = new Float32Array(analyser.fftSize)
  let raf = 0
  let stopped = false
  let lastRun = 0

  const tick = () => {
    if (stopped) return
    raf = requestAnimationFrame(tick)
    const now = performance.now()
    if (now - lastRun < DETECT_INTERVAL_MS) return
    lastRun = now
    analyser.getFloatTimeDomainData(buf)
    onSample(detectPitch(buf, ctx.sampleRate))
  }
  raf = requestAnimationFrame(tick)

  return {
    sampleRate: ctx.sampleRate,
    deviceLabel: stream.getAudioTracks()[0]?.label ?? '',
    stop: async () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream.getTracks().forEach((t) => t.stop())
      endCapture()
      source.disconnect()
      try {
        await ctx.close()
      } catch {
        /* ignore */
      }
    },
  }
}

/**
 * McLeod pitch detector. Returns frequency in Hz, or null if the signal is too
 * quiet or has no clear period.
 *
 * Builds the normalized square difference function over the lag range a guitar
 * can occupy (E2≈82 Hz to E5≈660 Hz), then picks the period by MPM's rule —
 * see PEAK_PICK_RATIO. Good to a couple of cents without pulling in a worklet.
 */
export function detectPitch(buf: Float32Array, sampleRate: number): PitchSample {
  const n = buf.length

  // RMS gate — the cheap way to skip a frame with nothing in it.
  let sumSq = 0
  for (let i = 0; i < n; i++) sumSq += buf[i] * buf[i]
  const rms = Math.sqrt(sumSq / n)
  if (rms < MIN_RMS) return { freq: null, rms, clarity: 0 }

  const minLag = Math.max(1, Math.floor(sampleRate / MAX_FREQ))
  const maxLag = Math.min(n - 2, Math.floor(sampleRate / MIN_FREQ))
  if (maxLag <= minLag) return { freq: null, rms, clarity: 0 }

  // Correlate over a window that does not change with the lag. A window of
  // `n - lag` would shrink as the lag grows, tilting the NSDF upward and
  // dragging the peak off the true period.
  const window = Math.min(n - maxLag, 2048)
  if (window < minLag * 2) return { freq: null, rms, clarity: 0 }

  const nsdf = new Float32Array(maxLag + 2)
  for (let lag = minLag; lag <= maxLag; lag++) {
    let acf = 0
    let norm = 0
    for (let i = 0; i < window; i++) {
      const a = buf[i]
      const b = buf[i + lag]
      acf += a * b
      norm += a * a + b * b
    }
    nsdf[lag] = norm > 0 ? (2 * acf) / norm : 0
  }

  const chosen = pickPeriod(nsdf, minLag, maxLag)
  if (chosen < 0) return { freq: null, rms, clarity: 0 }

  const clarity = nsdf[chosen]
  if (clarity < MIN_CLARITY) return { freq: null, rms, clarity }

  const freq = sampleRate / interpolatePeak(nsdf, chosen)
  if (!isFinite(freq) || freq < MIN_FREQ || freq > MAX_FREQ) {
    return { freq: null, rms, clarity }
  }
  return { freq, rms, clarity }
}

/**
 * MPM peak picking: the highest point of each positive lobe is a candidate, and
 * the first candidate within PEAK_PICK_RATIO of the best one wins. Returns the
 * lag, or -1 if the NSDF never rises.
 */
function pickPeriod(nsdf: Float32Array, minLag: number, maxLag: number): number {
  let lag = minLag
  // The lobe running down from lag 0 is not a period; skip past its zero crossing.
  while (lag <= maxLag && nsdf[lag] > 0) lag++

  const peaks: number[] = []
  while (lag <= maxLag) {
    if (nsdf[lag] <= 0) {
      lag++
      continue
    }
    let best = lag
    while (lag <= maxLag && nsdf[lag] > 0) {
      if (nsdf[lag] > nsdf[best]) best = lag
      lag++
    }
    peaks.push(best)
  }
  if (peaks.length === 0) return -1

  let maxVal = 0
  for (const p of peaks) if (nsdf[p] > maxVal) maxVal = nsdf[p]
  const cutoff = PEAK_PICK_RATIO * maxVal
  for (const p of peaks) if (nsdf[p] >= cutoff) return p
  return peaks[0]
}

/** Parabola through the peak and its neighbours, for sub-sample accuracy. */
function interpolatePeak(nsdf: Float32Array, lag: number): number {
  if (lag < 1 || lag + 1 >= nsdf.length) return lag
  const a = nsdf[lag - 1]
  const b = nsdf[lag]
  const c = nsdf[lag + 1]
  const denom = a - 2 * b + c
  if (Math.abs(denom) < 1e-9) return lag
  const shift = (0.5 * (a - c)) / denom
  if (!isFinite(shift) || Math.abs(shift) > 1) return lag
  return lag + shift
}
