// Single, short amplitude and frequency envelopes. No samples or soundtrack.
const effects = {
  shot: [670, 155, .058, .027, 'triangle'],
  hit: [245, 70, .04, .035, 'square'],
  loot: [980, 1610, .09, .055, 'sine'],
  hurt: [150, 51, .16, .06, 'sawtooth'],
  boom: [108, 28, .23, .11, 'triangle'],
  power: [310, 1380, .25, .077, 'sine'],
  win: [190, 1550, .51, .088, 'triangle'],
  lose: [420, 45, .48, .078, 'triangle']
} as const
export type Effect = keyof typeof effects

export class SoundBank {
  private context?: AudioContext
  private last = new Map<Effect, number>()

  unlock() {
    try {
      const audio = this.context ??= new AudioContext()
      if (audio.state === 'suspended') void audio.resume().catch(() => {})
    } catch { /* Sound is optional on devices without Web Audio. */ }
  }

  play(name: Effect) {
    const audio = this.context
    if (audio?.state !== 'running') return
    const now = audio.currentTime
    // Coalesce simultaneous hits and cap rapid-fire effects.
    if (now - (this.last.get(name) ?? -1) < (name === 'shot' ? .105 : .065)) return
    this.last.set(name, now)
    const [start, end, length, volume, type] = effects[name]
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(start, now)
    oscillator.frequency.exponentialRampToValueAtTime(end, now + length)
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(volume, now + .004)
    gain.gain.exponentialRampToValueAtTime(.0001, now + length)
    oscillator.connect(gain).connect(audio.destination)
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
    oscillator.start(now)
    oscillator.stop(now + length)
  }

  close() {
    void this.context?.close().catch(() => {})
    this.context = undefined
    this.last.clear()
  }
}
