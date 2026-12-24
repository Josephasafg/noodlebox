import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const loaded = vi.fn<() => Promise<void>>()
vi.mock('smplr', () => ({
  Soundfont: class {
    loaded = loaded
  },
}))

const resume = vi.fn(async () => {})
const audioSession = { type: 'auto' }

beforeEach(() => {
  vi.resetModules()
  loaded.mockReset().mockResolvedValue(undefined)
  resume.mockClear()
  audioSession.type = 'auto'
  vi.stubGlobal('navigator', { audioSession })
  vi.stubGlobal('window', {
    AudioContext: class {
      state = 'suspended'
      resume = resume
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('readyInstrument', () => {
  it('wakes the audio context within the tap, before the samples arrive', async () => {
    const { readyInstrument } = await import('../instrument')
    const ready = readyInstrument()
    expect(resume).toHaveBeenCalledOnce()
    await ready
  })

  it('tries again after a failed download', async () => {
    const { readyInstrument } = await import('../instrument')
    loaded.mockRejectedValueOnce(new Error('offline'))
    await expect(readyInstrument()).rejects.toThrow('offline')
    await expect(readyInstrument()).resolves.toBeDefined()
  })

  it('plays through the silent switch, except while the tuner is listening', async () => {
    const { readyInstrument } = await import('../instrument')
    const { beginCapture, endCapture } = await import('../session')
    beginCapture()
    await readyInstrument()
    expect(audioSession.type).toBe('auto')
    endCapture()
    await readyInstrument()
    expect(audioSession.type).toBe('playback')
  })
})
