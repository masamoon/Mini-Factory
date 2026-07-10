export class SoundManager {
  private context?: AudioContext
  private lastBeat = -1

  private ctx(): AudioContext | undefined {
    try { this.context ??= new AudioContext(); return this.context } catch { return undefined }
  }

  beat(beat: number): void {
    if (beat === this.lastBeat) return
    this.lastBeat = beat
    const context = this.ctx(); if (!context) return
    const oscillator = context.createOscillator(); const gain = context.createGain()
    oscillator.type = 'triangle'; oscillator.frequency.value = 520
    gain.gain.setValueAtTime(0.025, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.045)
    oscillator.connect(gain).connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.05)
  }

  event(kind: 'place' | 'victory' | 'leak' | 'stall'): void {
    const context = this.ctx(); if (!context) return
    const frequencies = { place: 240, victory: 660, leak: 130, stall: 180 }
    const oscillator = context.createOscillator(); const gain = context.createGain()
    oscillator.type = kind === 'victory' ? 'sine' : 'triangle'; oscillator.frequency.value = frequencies[kind]
    gain.gain.setValueAtTime(kind === 'victory' ? 0.08 : 0.035, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + (kind === 'victory' ? 0.5 : 0.12))
    oscillator.connect(gain).connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + (kind === 'victory' ? 0.55 : 0.14))
  }
}
