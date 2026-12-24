/**
 * Report what the tuner's detector sees, frame by frame, in a capture made by
 * mic-check.html. Answers the only question that matters when the tuner stays
 * silent: is the signal too quiet to gate through, too muddled to find a period
 * in, or fine all along.
 *
 *   node scripts/analyze-capture.mjs ~/Downloads/guitar-capture.wav
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const path = process.argv[2]
if (!path) {
  console.error('usage: node scripts/analyze-capture.mjs <capture.wav>')
  process.exit(1)
}

function readWav(file) {
  const b = readFileSync(file)
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('not a RIFF/WAVE file')
  }
  let off = 12, fmt = null, data = null
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4)
    const size = b.readUInt32LE(off + 4)
    const body = off + 8
    if (id === 'fmt ') {
      fmt = {
        format: b.readUInt16LE(body),
        channels: b.readUInt16LE(body + 2),
        rate: b.readUInt32LE(body + 4),
        bits: b.readUInt16LE(body + 14),
      }
    } else if (id === 'data') {
      data = b.subarray(body, body + size)
    }
    off = body + size + (size % 2)
  }
  if (!fmt || !data) throw new Error('missing fmt or data chunk')

  const frames = data.length / (fmt.bits / 8) / fmt.channels
  const out = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    const j = i * fmt.channels * (fmt.bits / 8)
    out[i] = fmt.format === 3 ? data.readFloatLE(j)
      : fmt.bits === 16 ? data.readInt16LE(j) / 32768
      : data.readInt32LE(j) / 2147483648
  }
  return { samples: out, ...fmt }
}

const { samples, rate, channels, bits, format } = readWav(path)
const { detectPitch } = await import(
  pathToFileURL(new URL('../src/audio/pitch.ts', import.meta.url).pathname).href
)

const NOTES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B']
const noteOf = (f) => {
  const m = Math.round(12 * Math.log2(f / 440) + 69)
  return `${NOTES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`
}
const centsOf = (f) => {
  const m = 12 * Math.log2(f / 440) + 69
  return (m - Math.round(m)) * 100
}

const N = 4096
const HOP = 2048
let peak = 0
for (const v of samples) peak = Math.max(peak, Math.abs(v))

console.log(`file        ${path}`)
console.log(`format      ${format === 3 ? 'float' : 'pcm'}${bits} · ${channels}ch · ${rate} Hz`)
console.log(`length      ${(samples.length / rate).toFixed(2)}s (${samples.length} samples)`)
console.log(`peak ampl.  ${peak.toFixed(5)}${peak > 0.99 ? '   <-- CLIPPING' : ''}`)
console.log()
console.log('  time     rms      clarity  detected        verdict')

const buf = new Float32Array(N)
const stats = { total: 0, quiet: 0, unclear: 0, ok: 0 }
const clarities = []
for (let start = 0; start + N <= samples.length; start += HOP) {
  buf.set(samples.subarray(start, start + N))
  const r = detectPitch(buf, rate)
  stats.total++
  let verdict
  if (r.rms < 0.002) { verdict = 'below signal floor'; stats.quiet++ }
  else if (!r.freq) { verdict = 'no clear period'; stats.unclear++; clarities.push(r.clarity) }
  else { verdict = ''; stats.ok++; clarities.push(r.clarity) }

  console.log(
    `  ${(start / rate).toFixed(2)}s   ${r.rms.toFixed(5)}  ${r.clarity.toFixed(3)}    ` +
    `${(r.freq ? `${r.freq.toFixed(1)} Hz ${noteOf(r.freq)} ${centsOf(r.freq) >= 0 ? '+' : ''}${centsOf(r.freq).toFixed(0)}c` : '—').padEnd(15)} ${verdict}`,
  )
}

const above = clarities.sort((a, b) => b - a)
console.log()
console.log(`frames                 ${stats.total}`)
console.log(`  detected             ${stats.ok}`)
console.log(`  below signal floor   ${stats.quiet}`)
console.log(`  no clear period      ${stats.unclear}`)
if (above.length) {
  console.log(`clarity of loud frames  best ${above[0].toFixed(3)} · median ${above[Math.floor(above.length / 2)].toFixed(3)}`)
  for (const t of [0.9, 0.8, 0.75, 0.7, 0.6, 0.5]) {
    console.log(`  would pass at ${t}:  ${above.filter((c) => c >= t).length}/${above.length}`)
  }
}
