// src/components/Tuner.tsx
//
// Trigger pill + drawer with:
//   - permission splash (mic gated behind a tap)
//   - live mic pitch detection (auto-detects which string is playing)
//   - radial-gauge needle meter (matches mock variant A)
//   - tuning picker on the left
//   - 6-string status row (active = highlighted, in-tune = green)
//   - reference-tone fallback (tap a string to hear it)
//
// Speaks the same visual language as ScaleMenu so the two feel like siblings.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SIGNAL_FLOOR, startPitchStream, type PitchStream, type PitchSample } from '../audio/pitch'
import { playReferenceTone, type ToneHandle } from '../audio/reference-tone'
import {
  TUNINGS,
  nearestString,
  tuningById,
  type TuningDef,
} from '../theory/tuning'
import { Sheet } from './Sheet'
import styles from './Tuner.module.css'

type Mode = 'idle' | 'requesting' | 'live' | 'denied' | 'reference'

interface LiveState {
  sample: PitchSample
  reading: Reading | null
  /** True while `reading` is the last lock being held, not a live one. */
  stale: boolean
}
const SILENT: LiveState = { sample: { freq: null, rms: 0, clarity: 0 }, reading: null, stale: false }

const SMOOTHING = 0.35           // EMA factor on cents (lower = smoother)
const IN_TUNE_CENTS = 5          // ±5¢ counts as in-tune
const STAY_IN_TUNE_MS = 600      // hold within band this long → mark string good
const STRING_GOOD_RESET_MS = 8000 // forget a "good" verdict after this idle
/**
 * How long the last lock stays on screen once the note stops being trackable.
 * A plucked string fades into the room within a couple of seconds, and blanking
 * the moment it does leaves nothing to read — the reading you wanted is gone
 * before you can look up from the tuning peg.
 */
const HOLD_MS = 1500

function useLandscapeMobile(): boolean {
  const query = '(max-height: 520px) and (orientation: landscape)'
  const [is, setIs] = useState(() =>
    typeof window === 'undefined' ? false : window.matchMedia(query).matches,
  )
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia(query)
    const onChange = (e: MediaQueryListEvent) => setIs(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return is
}

export function Tuner() {
  const [open, setOpen] = useState(false)
  const isLandscape = useLandscapeMobile()
  const [tuningId, setTuningId] = useState<string>('standard')
  const [mode, setMode] = useState<Mode>('idle')
  const [error, setError] = useState<string | null>(null)

  // Live pitch state — replaced wholesale by the mic callback at ~30fps.
  const [live, setLive] = useState<LiveState>(SILENT)
  const { sample, reading, stale } = live
  const inTuneSinceRef = useRef<number | null>(null)
  const [goodMap, setGoodMap] = useState<ReadonlyMap<number, number>>(() => new Map())
  const lastGoodRef = useRef<Map<number, number>>(new Map())

  const [micInfo, setMicInfo] = useState<{ deviceLabel: string; sampleRate: number } | null>(null)

  const streamRef = useRef<PitchStream | null>(null)
  const toneRef = useRef<ToneHandle | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  const tuning: TuningDef = useMemo(() => tuningById(tuningId), [tuningId])

  // The mic callback resolves the string and smooths the needle itself, so it
  // needs the tuning that is current at the moment a sample lands rather than
  // the one captured when the stream started.
  const tuningRef = useRef(tuning)
  useEffect(() => { tuningRef.current = tuning }, [tuning])
  const smoothRef = useRef<{ index: number; cents: number } | null>(null)
  const lastLockRef = useRef(0)

  const onSample = useCallback((pitch: PitchSample) => {
    const now = performance.now()
    if (!pitch.freq) {
      setLive((prev) => {
        const holding = prev.reading && now - lastLockRef.current < HOLD_MS
        return holding
          ? { sample: pitch, reading: prev.reading, stale: true }
          : { sample: pitch, reading: null, stale: false }
      })
      return
    }
    lastLockRef.current = now
    const r = nearestString(pitch.freq, tuningRef.current)
    // EMA on cents so the needle doesn't jitter, restarted whenever the
    // detected string changes — otherwise the needle sweeps the whole dial on
    // its way to a string you have only just started playing.
    const prev = smoothRef.current
    const cents =
      prev && prev.index === r.index
        ? prev.cents + SMOOTHING * (r.cents - prev.cents)
        : r.cents
    smoothRef.current = { index: r.index, cents }
    setLive({ sample: pitch, reading: { ...r, smoothCents: cents }, stale: false })
  }, [])

  // Track "in tune for STAY_IN_TUNE_MS" → mark string good + haptic
  useEffect(() => {
    if (!reading || stale) {
      inTuneSinceRef.current = null
      return
    }
    const inBand = Math.abs(reading.smoothCents) <= IN_TUNE_CENTS
    if (!inBand) {
      inTuneSinceRef.current = null
      return
    }
    if (inTuneSinceRef.current == null) {
      inTuneSinceRef.current = performance.now()
    } else if (performance.now() - inTuneSinceRef.current >= STAY_IN_TUNE_MS) {
      const now = performance.now()
      // Bookkeeping is kept alongside the state so the buzz can fire here,
      // outside the updater, which React is free to run more than once.
      if (now - (lastGoodRef.current.get(reading.index) ?? 0) > 500) {
        lastGoodRef.current.set(reading.index, now)
        if ('vibrate' in navigator) {
          try { navigator.vibrate(40) } catch { /* ignore */ }
        }
        setGoodMap((prev) => new Map(prev).set(reading.index, now))
      }
    }
  }, [reading, stale])

  // Periodically expire "good" verdicts so they don't stick forever
  useEffect(() => {
    if (mode !== 'live') return
    const id = window.setInterval(() => {
      const now = performance.now()
      for (const [k, t] of lastGoodRef.current) {
        if (now - t > STRING_GOOD_RESET_MS) lastGoodRef.current.delete(k)
      }
      setGoodMap((prev) => {
        const kept = new Map(prev)
        for (const [k, t] of prev) if (now - t > STRING_GOOD_RESET_MS) kept.delete(k)
        return kept.size === prev.size ? prev : kept
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [mode])

  // ===== open / close lifecycle
  const closeDrawer = useCallback(async () => {
    setOpen(false)
    if (streamRef.current) {
      await streamRef.current.stop()
      streamRef.current = null
    }
    toneRef.current?.stop()
    toneRef.current = null
    setMode('idle')
    setError(null)
    smoothRef.current = null
    lastLockRef.current = 0
    inTuneSinceRef.current = null
    setGoodMap(new Map())
    lastGoodRef.current.clear()
    setLive(SILENT)
    setMicInfo(null)
    triggerRef.current?.focus()
  }, [])

  // Esc closes
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        void closeDrawer()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, closeDrawer])

  // Cleanup on unmount
  useEffect(() => () => {
    void streamRef.current?.stop()
    toneRef.current?.stop()
  }, [])

  // ===== mic enable
  const enableMic = useCallback(async () => {
    setMode('requesting')
    setError(null)
    try {
      const s = await startPitchStream(onSample)
      streamRef.current = s
      setMicInfo({ deviceLabel: s.deviceLabel, sampleRate: s.sampleRate })
      setMode('live')
    } catch (err) {
      console.warn('mic start failed', err)
      setError(
        err instanceof Error
          ? err.message
          : 'Could not access the microphone.',
      )
      setMode('denied')
    }
  }, [onSample])

  const playStringTone = useCallback(async (idx: number) => {
    toneRef.current?.stop()
    try {
      const handle = await playReferenceTone(tuning.strings[idx])
      toneRef.current = handle
    } catch (err) {
      console.warn('reference tone failed', err)
    }
  }, [tuning])

  // ===== render helpers
  const goodSet = useMemo(() => new Set(goodMap.keys()), [goodMap])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        data-dock="item"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Open tuner"
      >
        <span className={styles.triggerIcon} data-dock="icon">
          <TuningForkIcon size={18} />
        </span>
        <span data-dock="label">tune</span>
      </button>

      {open && (
        <Sheet
          label="Guitar tuner"
          className={styles.drawer}
          scrimClassName={styles.scrim}
          onClose={() => void closeDrawer()}
          fullInLandscape
        >
          <button
            type="button"
            className={styles.close}
            onClick={() => void closeDrawer()}
            aria-label="Close"
          >
            ✕
          </button>

          {isLandscape ? (
            <LandscapeBody
              tuning={tuning}
              mode={mode}
              error={error}
              sample={sample}
              reading={reading}
              stale={stale}
              goodSet={goodSet}
              onEnable={() => void enableMic()}
              onUseReference={() => setMode('reference')}
              playStringTone={(i) => void playStringTone(i)}
            />
          ) : (
          <>
          {/* LEFT — tuning picker */}
          <div>
            <span className={styles.label}>Tuning</span>
            <div className={styles.tuningList} role="radiogroup" aria-label="Tuning">
              {TUNINGS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={t.id === tuningId}
                  className={`${styles.tuning} ${t.id === tuningId ? styles.tuningOn : ''}`}
                  onClick={() => {
                    setTuningId(t.id)
                    setGoodMap(new Map())
                    lastGoodRef.current.clear()
                    smoothRef.current = null
                  }}
                >
                  <span className={styles.tuningName}>{t.displayName}</span>
                  <span className={styles.tuningNotes}>
                    {t.strings.map((s) => s.name).join(' ')}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* RIGHT — meter or splash */}
          <div className={styles.main}>
            {mode === 'idle' || mode === 'requesting' || mode === 'denied' ? (
              <PermSplash
                mode={mode}
                error={error}
                onEnable={() => void enableMic()}
                onUseReference={() => setMode('reference')}
              />
            ) : (
              <>
                <div className={styles.modeRow}>
                  <span title={micInfo ? `${micInfo.deviceLabel || 'default input'} · ${micInfo.sampleRate} Hz` : undefined}>
                    {mode === 'live' ? `● ${micLabel(micInfo)}` : '· reference tones'}
                  </span>
                  <button
                    type="button"
                    className={styles.modeBtn}
                    onClick={() => {
                      if (mode === 'live') {
                        void streamRef.current?.stop().then(() => {
                          streamRef.current = null
                          setMode('reference')
                        })
                      } else {
                        void enableMic()
                      }
                    }}
                  >
                    {mode === 'live' ? 'switch to reference' : 'use mic instead'}
                  </button>
                </div>

                <Gauge cents={reading?.smoothCents ?? 0} active={!!reading && !stale} />

                <div className={`${styles.readout} ${stale ? styles.readoutHeld : ''}`}>
                  <div className={styles.note}>
                    {reading ? reading.target.name : '—'}
                  </div>
                  <div className={statusClass(reading?.smoothCents)}>
                    {centsLabel(reading?.smoothCents)}
                  </div>
                  <div className={styles.hz}>
                    {sample.freq
                      ? `${sample.freq.toFixed(1)} hz · target ${reading?.target.freq.toFixed(1)}`
                      : listeningHint(mode, sample.rms, stale)}
                  </div>
                  {mode === 'live' && (
                    <LevelMeter rms={sample.rms} locked={!!sample.freq} holding={stale} />
                  )}
                </div>

                <div className={styles.strings} role="list">
                  {tuning.strings.map((str, i) => {
                    const isActive = mode === 'live' && !stale && reading?.index === i
                    const isGood = goodSet.has(i)
                    const cls = `${styles.string} ${isActive ? styles.stringActive : ''} ${
                      isGood ? styles.stringGood : ''
                    }`
                    return (
                      <button
                        key={i}
                        type="button"
                        className={cls}
                        onClick={() => void playStringTone(i)}
                        aria-label={`Play reference tone for ${str.name} (${str.freq.toFixed(1)} Hz)`}
                      >
                        <span className={styles.stringName}>{str.name}</span>
                        <span className={styles.stringHz}>
                          {str.freq.toFixed(0)} Hz
                        </span>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>
          </>
          )}
        </Sheet>
      )}
    </>
  )
}

/* ============================================================================
   Permission splash
   ========================================================================= */

function PermSplash({
  mode,
  error,
  onEnable,
  onUseReference,
}: {
  mode: Mode
  error: string | null
  onEnable: () => void
  onUseReference: () => void
}) {
  const isDenied = mode === 'denied'
  const isRequesting = mode === 'requesting'

  const title = isDenied
    ? 'Mic blocked'
    : isRequesting
      ? 'Allow mic access'
      : 'Tap to enable mic'

  const body = isDenied
    ? "Mic access was denied. Open your browser’s site settings or the permissions icon in the address bar and re-allow the microphone, then try again."
    : isRequesting
      ? "Look for a permissions prompt in your browser’s address bar (or a system dialog on mobile) and tap “Allow”."
      : "The tuner listens for your guitar through the mic, then auto-detects which string you’re playing. Audio stays on this device."

  return (
    <div className={styles.permWrap}>
      <div className={styles.permIcon} aria-hidden="true">
        <TuningForkIcon size={26} />
      </div>
      <h3 className={styles.permTitle}>{title}</h3>
      <p className={styles.permBody}>{body}</p>
      {!isRequesting && (
        <button type="button" className={styles.permBtn} onClick={onEnable}>
          {isDenied ? 'try again' : 'enable microphone'}
        </button>
      )}
      {isRequesting && (
        <div className={styles.permWaiting} aria-live="polite">
          waiting for permission…
        </div>
      )}
      <button type="button" className={styles.permAlt} onClick={onUseReference}>
        or tune by ear with reference tones
      </button>
      {error && <div className={styles.permError}>{error}</div>}
    </div>
  )
}

/* ============================================================================
   Radial gauge (variant A)
   ========================================================================= */

const W = 400
const H = 200
const CX = 200
const CY = 180
const R = 150

function polar(r: number, deg: number) {
  const rad = (deg * Math.PI) / 180
  return { x: CX + r * Math.cos(rad), y: CY + r * Math.sin(rad) }
}

const ARC_PATH = (() => {
  const start = polar(R, -160)
  const end = polar(R, -20)
  return `M ${start.x} ${start.y} A ${R} ${R} 0 0 1 ${end.x} ${end.y}`
})()

const ZONE_PATH = (() => {
  const span = (IN_TUNE_CENTS / 50) * 70 // angular span at ±IN_TUNE_CENTS
  const a = polar(R - 8, -90 - span)
  const b = polar(R - 8, -90 + span)
  return `M ${a.x} ${a.y} A ${R - 8} ${R - 8} 0 0 1 ${b.x} ${b.y}`
})()

const TICK_LINES = (() => {
  const items: { key: number; x1: number; y1: number; x2: number; y2: number; major: boolean }[] = []
  for (let c = -50; c <= 50; c += 10) {
    const angle = -90 + (c / 50) * 70
    const major = c === 0 || Math.abs(c) === 50
    const inner = polar(R - (major ? 22 : 14), angle)
    const outer = polar(R - 4, angle)
    items.push({ key: c, x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y, major })
  }
  return items
})()

function Gauge({ cents, active }: { cents: number; active: boolean }) {
  const clamped = Math.max(-50, Math.min(50, cents))
  const angle = (clamped / 50) * 70
  const status = !active
    ? 'idle'
    : Math.abs(cents) < IN_TUNE_CENTS
      ? 'good'
      : Math.abs(cents) < 20
        ? 'warn'
        : 'bad'

  const color =
    status === 'good' ? 'var(--tune-good)' :
    status === 'warn' ? 'var(--tune-warn)' :
    status === 'bad'  ? 'var(--tune-flat)' :
    'var(--ink-muted)'

  const tip = polar(R - 18, -90 + angle)

  return (
    <div className={styles.meterWrap}>
      <svg viewBox={`0 0 ${W} ${H}`} className={styles.meterSvg} role="img" aria-label="Tuning meter">
        <defs>
          <linearGradient id="tuner-arc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%"   stopColor="var(--tune-flat)" stopOpacity="0.45" />
            <stop offset="50%"  stopColor="var(--tune-good)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="var(--tune-flat)" stopOpacity="0.45" />
          </linearGradient>
        </defs>
        <path d={ARC_PATH} stroke="url(#tuner-arc)" strokeWidth={3} fill="none" strokeLinecap="round" />
        <path d={ZONE_PATH} stroke="var(--tune-good)" strokeWidth={6} fill="none" strokeLinecap="round" opacity={0.7} />
        {TICK_LINES.map((t) => (
          <line key={t.key} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2}
            stroke={t.key === 0 ? 'var(--ink)' : 'var(--track)'}
            strokeWidth={t.major ? 2 : 1} />
        ))}
        {/* needle */}
        <line
          className={styles.needle}
          x1={CX} y1={CY} x2={tip.x} y2={tip.y}
          stroke={color} strokeWidth={3} strokeLinecap="round"
        />
        <circle cx={CX} cy={CY} r={9} fill={color} />
        <circle cx={CX} cy={CY} r={4} fill="var(--ink-on-accent)" />
        {/* labels */}
        <text {...labelPos(-160)} textAnchor="middle"
          fontFamily="var(--mono)" fontSize="11" fill="var(--ink-muted)">{'−50¢'}</text>
        <text {...labelPos(-90, -4)} textAnchor="middle"
          fontFamily="var(--mono)" fontSize="11" fill="var(--ink-pill)">0</text>
        <text {...labelPos(-20)} textAnchor="middle"
          fontFamily="var(--mono)" fontSize="11" fill="var(--ink-muted)">{'+50¢'}</text>
      </svg>
    </div>
  )
}

function labelPos(deg: number, dy = 4) {
  const p = polar(R + 14, deg)
  return { x: p.x, y: p.y + dy }
}

/* ============================================================================
   Helpers
   ========================================================================= */

function centsLabel(cents: number | undefined) {
  if (cents == null) return 'play any string'
  const sign = cents > 0 ? '+' : ''
  const abs = Math.abs(cents)
  const verb = abs < IN_TUNE_CENTS ? 'in tune' : cents < 0 ? 'flat' : 'sharp'
  return `${sign}${cents.toFixed(0)}¢ · ${verb}`
}

/**
 * A signal meter, so a silent tuner says which half is silent: no bar at all
 * means the browser handed us a mic that hears nothing (wrong input device is
 * the usual cause), while a moving bar that never locks means the sound is
 * getting in but is too noisy or too quiet to find a pitch in.
 */
function LevelMeter({ rms, locked, holding }: { rms: number; locked: boolean; holding?: boolean }) {
  const hasSignal = rms >= SIGNAL_FLOOR
  const label = locked ? 'locked' : holding ? 'holding' : hasSignal ? 'listening' : 'no input'
  const cls = [styles.levelFill, locked ? styles.levelFillLocked : '', hasSignal ? '' : styles.levelFillDead]
    .filter(Boolean)
    .join(' ')
  return (
    <div className={styles.level}>
      <div className={styles.levelTrack}>
        <div className={cls} style={{ width: `${Math.round(levelFraction(rms) * 100)}%` }} />
      </div>
      <span className={styles.levelLabel}>{label}</span>
    </div>
  )
}

/** Mic level in dB mapped onto the bar. Linear RMS spends its whole range in the
 *  bottom pixel or two, which is exactly where a quiet guitar lives. */
function levelFraction(rms: number): number {
  if (rms <= 0) return 0
  const db = 20 * Math.log10(rms)
  return Math.min(1, Math.max(0, (db + 60) / 60))
}

function listeningHint(mode: Mode, rms: number, holding: boolean): string {
  if (mode !== 'live') return 'play any string'
  if (holding) return 'last reading — play again'
  return rms >= SIGNAL_FLOOR ? 'listening — play a string' : 'no mic input — check input device'
}

function micLabel(info: { deviceLabel: string; sampleRate: number } | null): string {
  if (!info) return 'listening'
  // Labels are only populated once permission sticks, and can run long.
  const name = info.deviceLabel.replace(/\s*\(.*\)\s*$/, '').trim()
  return name ? name.slice(0, 22).toLowerCase() : 'listening'
}

function statusClass(cents: number | undefined) {
  if (cents == null) return styles.cents
  const abs = Math.abs(cents)
  if (abs < IN_TUNE_CENTS) return `${styles.cents} ${styles.centsGood}`
  if (abs < 20) return `${styles.cents} ${styles.centsWarn}`
  return `${styles.cents} ${styles.centsFlat}`
}

function TuningForkIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7.5 3v7.5a4.5 4.5 0 0 0 9 0V3" />
      <path d="M12 15v6.5" />
    </svg>
  )
}

/* ============================================================================
   Landscape phone layout (full-screen takeover)
   ========================================================================= */

interface Reading {
  index: number
  target: { name: string; freq: number }
  cents: number
  smoothCents: number
}

interface LandscapeBodyProps {
  tuning: TuningDef
  mode: Mode
  error: string | null
  sample: PitchSample
  reading: Reading | null
  stale: boolean
  goodSet: Set<number>
  onEnable: () => void
  onUseReference: () => void
  playStringTone: (idx: number) => void
}

function LandscapeBody({
  tuning,
  mode,
  error,
  sample,
  reading,
  stale,
  goodSet,
  onEnable,
  onUseReference,
  playStringTone,
}: LandscapeBodyProps) {
  const showSplash = mode === 'idle' || mode === 'requesting' || mode === 'denied'
  const liveReading = mode === 'live' || mode === 'reference' ? reading : null

  return (
    <>
      <header className={styles.head}>
        <div className={styles.headTitle}>{tuning.displayName}</div>
      </header>

      <div className={styles.body}>
        {showSplash ? (
          <SplashCard
            mode={mode}
            error={error}
            onEnable={onEnable}
            onUseReference={onUseReference}
          />
        ) : (
          <>
            <div className={`${styles.noteBig} ${stale ? styles.readoutHeld : ''}`}>
              {liveReading ? liveReading.target.name : '—'}
            </div>
            <div className={`${styles.readoutLandscape} ${stale ? styles.readoutHeld : ''}`}>
              <span className={styles.centsBig}>
                {centsValueOnly(liveReading?.smoothCents)}
              </span>
              <span className={styles.freq}>
                {sample.freq && liveReading
                  ? `${sample.freq.toFixed(1)} hz · ${liveReading.target.freq.toFixed(1)}`
                  : listeningHint(mode, sample.rms, stale)}
              </span>
            </div>
            {mode === 'live' && (
              <LevelMeter rms={sample.rms} locked={!!sample.freq} holding={stale} />
            )}
            <LinearGauge cents={liveReading?.smoothCents ?? 0} active={!!liveReading && !stale} />
            <div className={landscapeStatusClass(liveReading?.smoothCents)}>
              {landscapeStatusText(liveReading?.smoothCents)}
            </div>
          </>
        )}
      </div>

      <div className={styles.stringsRow} role="list">
        {tuning.strings.map((str, i) => {
          const isActive = mode === 'live' && !stale && reading?.index === i
          const isGood = goodSet.has(i)
          const cls = [
            styles.stringBtn,
            isActive ? styles.stringBtnActive : '',
            isGood ? styles.stringBtnTuned : '',
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <button
              key={i}
              type="button"
              className={cls}
              onClick={() => playStringTone(i)}
              aria-label={`Play reference tone for ${str.name}`}
            >
              {str.name}
            </button>
          )
        })}
      </div>
    </>
  )
}

function SplashCard({
  mode,
  error,
  onEnable,
  onUseReference,
}: {
  mode: Mode
  error: string | null
  onEnable: () => void
  onUseReference: () => void
}) {
  const isDenied = mode === 'denied'
  const isRequesting = mode === 'requesting'

  let title: ReactNode
  if (isDenied) {
    title = (
      <>
        Mic <span className={styles.splashAccent}>blocked</span>
      </>
    )
  } else if (isRequesting) {
    title = (
      <>
        Allow <span className={styles.splashAccent}>microphone</span>
      </>
    )
  } else {
    title = (
      <>
        Listen with the <span className={styles.splashAccent}>microphone</span>
      </>
    )
  }

  const copy = isDenied
    ? "Mic access was denied. Open your browser's site settings and re-allow the microphone."
    : isRequesting
      ? 'Look for a permissions prompt and tap Allow.'
      : 'The tuner listens through the mic and auto-detects which string you’re playing.'

  return (
    <div className={styles.splash}>
      <div className={styles.splashEyebrow}>Tuner</div>
      <h2 className={styles.splashTitle}>{title}</h2>
      <p className={styles.splashCopy}>{copy}</p>
      {!isRequesting && (
        <button type="button" className={styles.micBtn} onClick={onEnable}>
          {isDenied ? 'Try again' : 'Enable microphone'}
        </button>
      )}
      <div className={styles.splashAlt}>
        or{' '}
        <button type="button" className={styles.splashAltLink} onClick={onUseReference}>
          tune by ear with reference tones
        </button>
      </div>
      {error && <div className={styles.splashError}>{error}</div>}
    </div>
  )
}

function LinearGauge({ cents, active }: { cents: number; active: boolean }) {
  const W = 500
  const H = 48
  const margin = 16
  const trackY = H / 2
  const clamped = Math.max(-50, Math.min(50, cents))
  const ratio = (clamped + 50) / 100
  const markerX = margin + ratio * (W - margin * 2)
  const inTune = Math.abs(cents) < IN_TUNE_CENTS
  const color = !active
    ? 'var(--ink-muted)'
    : inTune
      ? 'var(--tune-good)'
      : Math.abs(cents) < 20
        ? 'var(--tune-warn)'
        : 'var(--tune-flat)'

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={styles.gauge} role="img" aria-label="Tuning gauge">
      <line
        x1={margin}
        y1={trackY}
        x2={W - margin}
        y2={trackY}
        stroke="var(--track)"
        strokeWidth={3}
        strokeLinecap="round"
      />
      <line
        x1={W / 2 - 18}
        y1={trackY}
        x2={W / 2 + 18}
        y2={trackY}
        stroke="var(--tune-good)"
        strokeWidth={5}
        strokeLinecap="round"
        opacity={0.85}
      />
      <line
        x1={W / 2}
        y1={trackY - 12}
        x2={W / 2}
        y2={trackY + 12}
        stroke="var(--ink-muted)"
        strokeWidth={1.5}
      />
      {[-50, -25, 25, 50].map((c) => {
        const r = (c + 50) / 100
        const x = margin + r * (W - margin * 2)
        return (
          <line
            key={c}
            x1={x}
            y1={trackY - 6}
            x2={x}
            y2={trackY + 6}
            stroke="var(--track)"
            strokeWidth={1}
          />
        )
      })}
      {active && (
        <>
          <circle cx={markerX} cy={trackY} r={9} fill={color} opacity={0.25} />
          <circle cx={markerX} cy={trackY} r={5} fill={color} />
        </>
      )}
    </svg>
  )
}

function centsValueOnly(cents: number | undefined): string {
  if (cents == null) return '—'
  const sign = cents > 0 ? '+' : cents < 0 ? '' : ''
  return `${sign}${cents.toFixed(0)}¢`
}

function landscapeStatusText(cents: number | undefined): string {
  if (cents == null) return ''
  const abs = Math.abs(cents)
  if (abs < IN_TUNE_CENTS) return 'In tune'
  return cents < 0 ? 'Flat — tune up' : 'Sharp — tune down'
}

function landscapeStatusClass(cents: number | undefined): string {
  const base = styles.status
  if (cents == null) return base
  const abs = Math.abs(cents)
  if (abs < IN_TUNE_CENTS) return `${base} ${styles.statusGood}`
  if (abs < 20) return `${base} ${styles.statusWarn}`
  return `${base} ${styles.statusFlat}`
}
