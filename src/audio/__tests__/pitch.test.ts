import { describe, expect, it } from 'vitest'
import { SIGNAL_FLOOR, detectPitch } from '../pitch'

/**
 * The detector is the one part of the tuner that can be wrong without looking
 * wrong, so these pin the properties a tuner is actually judged on: it reads the
 * right note (not one an octave down), it reads it accurately enough to trust
 * the needle, it hears a guitar at the level a laptop mic really delivers, and
 * it says nothing at all when nothing is being played.
 *
 * Both rates are covered because the mic runs at whatever the device runs at —
 * 48 kHz on most Macs and phones, 44.1 kHz elsewhere.
 */

const N = 4096
const RATES = [44100, 48000]
const STRINGS: [string, number][] = [
  ['E2', 82.41], ['A2', 110.0], ['D3', 146.83],
  ['G3', 196.0], ['B3', 246.94], ['E4', 329.63],
]

/** A freshly plucked string: fundamental plus a full harmonic series. */
function pluck(freq: number, amp: number, sampleRate: number, noise = 0.002): Float32Array {
  const buf = new Float32Array(N)
  const weights = [0.6, 1.0, 0.7, 0.5, 0.35, 0.2, 0.15, 0.1]
  for (let i = 0; i < N; i++) {
    const t = i / sampleRate
    let v = 0
    weights.forEach((w, k) => { v += w * Math.sin(2 * Math.PI * freq * (k + 1) * t) })
    buf[i] = amp * v + noise * (Math.random() * 2 - 1)
  }
  return buf
}

/**
 * A note a second or two after the pluck: the harmonics have died away and left
 * a near-sine. This is what makes a naive autocorrelator report the octave down,
 * because the correlation at twice the period is then just as strong.
 */
function ringing(freq: number, amp: number, sampleRate: number, noise = 0.002): Float32Array {
  const buf = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const t = i / sampleRate
    buf[i] = amp * (Math.sin(2 * Math.PI * freq * t) + 0.12 * Math.sin(4 * Math.PI * freq * t))
      + noise * (Math.random() * 2 - 1)
  }
  return buf
}

/** Mains hum: below the guitar range, but rich in harmonics and very periodic. */
function mainsHum(freq: number, amp: number, sampleRate: number): Float32Array {
  const buf = new Float32Array(N)
  const partials = [1, 0.5, 0.35, 0.25, 0.15, 0.1]
  for (let i = 0; i < N; i++) {
    const t = i / sampleRate
    let v = 0
    partials.forEach((w, k) => { v += w * Math.sin(2 * Math.PI * freq * (k + 1) * t) })
    buf[i] = amp * v + 0.001 * (Math.random() * 2 - 1)
  }
  return buf
}

function noiseOnly(amp: number): Float32Array {
  const buf = new Float32Array(N)
  for (let i = 0; i < N; i++) buf[i] = amp * (Math.random() * 2 - 1)
  return buf
}

const centsOff = (got: number, want: number) => Math.abs(1200 * Math.log2(got / want))

describe('detectPitch', () => {
  describe.each(RATES)('at %i Hz', (rate) => {
    it.each(STRINGS)('reads a plucked %s within 10 cents', (_name, freq) => {
      const r = detectPitch(pluck(freq, 0.1, rate), rate)
      expect(r.freq).not.toBeNull()
      expect(centsOff(r.freq!, freq)).toBeLessThan(10)
    })

    // Picking the strongest correlation peak instead of the earliest strong one
    // reads G3, B3 and E4 an octave or two down here, at every one of these
    // levels. The wrong string lights up, so the error is not a subtle one.
    it.each(STRINGS)('reads a ringing %s as itself, not the octave below', (_name, freq) => {
      for (const amp of [0.1, 0.05, 0.01]) {
        const r = detectPitch(ringing(freq, amp, rate), rate)
        expect(r.freq, `amp ${amp}`).not.toBeNull()
        expect(centsOff(r.freq!, freq), `amp ${amp}`).toBeLessThan(15)
      }
    })
  })

  it('resolves a detuned string to the offset you have to correct', () => {
    for (const off of [-45, -20, -5, 5, 20, 45]) {
      const freq = 110 * Math.pow(2, off / 1200)
      const r = detectPitch(pluck(freq, 0.08, 48000), 48000)
      expect(r.freq).not.toBeNull()
      expect(1200 * Math.log2(r.freq! / 110)).toBeCloseTo(off, -0.5)
    }
  })

  it('hears a guitar at the level a built-in mic really delivers', () => {
    // A mic across a desk with automatic gain switched off lands well under the
    // 0.01 RMS that an earlier gate demanded; anything above the signal floor
    // must still resolve.
    for (const [name, freq] of STRINGS) {
      const r = detectPitch(pluck(freq, 0.004, 48000, 0.0015), 48000)
      expect(r.rms, name).toBeGreaterThan(SIGNAL_FLOOR)
      expect(r.freq, name).not.toBeNull()
      expect(centsOff(r.freq!, freq), name).toBeLessThan(25)
    }
  })

  it('keeps tracking a note as it decays', () => {
    // Roughly 3 seconds of decay, by when the string is very quiet indeed.
    for (const amp of [0.2, 0.05, 0.012, 0.004]) {
      const r = detectPitch(pluck(82.41, amp, 48000), 48000)
      expect(r.freq, `amp ${amp}`).not.toBeNull()
      expect(centsOff(r.freq!, 82.41), `amp ${amp}`).toBeLessThan(25)
    }
  })

  it('stays quiet on silence and on room tone', () => {
    for (const amp of [0, 0.0005, 0.003, 0.02, 0.08]) {
      for (let i = 0; i < 20; i++) {
        expect(detectPitch(noiseOnly(amp), 48000).freq, `noise ${amp}`).toBeNull()
      }
    }
  })

  // 60 Hz sat exactly on the old lower bound and locked at 0.97 clarity, so a
  // laptop near a power supply tuned itself to the mains.
  it.each([50, 60])('ignores %i Hz mains hum at any level', (freq) => {
    for (const amp of [0.001, 0.004, 0.02, 0.08]) {
      for (const rate of RATES) {
        expect(detectPitch(mainsHum(freq, amp, rate), rate).freq, `${amp} @ ${rate}`).toBeNull()
      }
    }
  })

  it('still reaches the lowest note any tuning uses', () => {
    // Drop D, Open G, Open D and DADGAD all bottom out at D2, and it has to
    // still read when it is flat enough to need tuning up.
    for (const freq of [73.42, 71, 69]) {
      for (const rate of RATES) {
        const r = detectPitch(pluck(freq, 0.1, rate), rate)
        expect(r.freq, `${freq} @ ${rate}`).not.toBeNull()
        expect(centsOff(r.freq!, freq), `${freq} @ ${rate}`).toBeLessThan(15)
      }
    }
  })

  it('reports RMS even when it cannot find a pitch, so the UI can say why', () => {
    const r = detectPitch(noiseOnly(0.05), 48000)
    expect(r.freq).toBeNull()
    expect(r.rms).toBeGreaterThan(SIGNAL_FLOOR)
  })

  it('survives degenerate buffers', () => {
    expect(detectPitch(new Float32Array(0), 48000).freq).toBeNull()
    expect(detectPitch(new Float32Array(16), 48000).freq).toBeNull()
    expect(detectPitch(pluck(110, 0.1, 48000), 0).freq).toBeNull()
  })
})
