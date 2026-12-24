type AudioSessionType = 'auto' | 'playback'

/** Safari's Audio Session API, which TypeScript's DOM types do not carry yet. */
interface AudioSessionNavigator {
  audioSession?: { type: AudioSessionType }
}

let capturing = false

function setSession(type: AudioSessionType): void {
  const session = (navigator as AudioSessionNavigator).audioSession
  if (session) session.type = type
}

/**
 * Sound like a music app rather than a web page: without this an iPhone mutes
 * Web Audio whenever the ringer switch is on silent. A 'playback' session
 * cannot record, so it gives way while the tuner is listening.
 */
export function claimPlayback(): void {
  if (!capturing) setSession('playback')
}

export function beginCapture(): void {
  capturing = true
  setSession('auto')
}

export function endCapture(): void {
  capturing = false
}

/** iOS parks a context as 'interrupted' after a call or a lock, not 'suspended'. */
export async function wake(context: AudioContext): Promise<void> {
  if (context.state !== 'running') await context.resume()
}
