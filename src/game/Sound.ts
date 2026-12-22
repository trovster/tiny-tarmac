import type { Vehicle } from './Vehicle'

const MASTER = 0.75, IDLE = 31 // engine note at rest (Hz)
type Wave = OscillatorType

/** Everything is synthesised: a rattly diesel, tyres, a creaking load, horns, and one-shot effects. Never changes the game. */
export class Sound {
  private ctx: AudioContext
  private master: GainNode
  private drive: GainNode
  private noise: AudioBuffer
  private voices: { osc: OscillatorNode; scale: number }[]
  private rattle: OscillatorNode
  private engineGain: GainNode
  private engineFilter: BiquadFilterNode
  private road: GainNode
  private squeal: GainNode
  private screech: GainNode
  private creak: GainNode
  private creakOsc: OscillatorNode
  private horn: GainNode
  private sources: AudioScheduledSourceNode[] = []
  private beep = 0
  private wait: Record<string, number> = {}

  /** Construct inside a tap or key press, which iOS needs before it will play sound. */
  constructor(muted: boolean) {
    const ctx = this.ctx = new AudioContext()
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : MASTER; this.master.connect(ctx.destination)
    this.drive = this.gain(0, this.master)
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

    // Diesel: a low, harmonic-rich note, clipped, with a fast clatter on its volume.
    this.engineGain = this.gain(0.1, this.drive)
    this.engineFilter = this.filter('lowpass', 300, 0.8, this.engineGain)
    const clip = ctx.createWaveShaper(), curve = new Float32Array(512)
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 255.5 - 1) * 2.6)
    clip.curve = curve
    const clatter = this.gain(0.75, clip); clip.connect(this.engineFilter)
    const voice = (scale: number, level: number, type: Wave) => ({ osc: this.oscillator(type, IDLE * scale, this.gain(level, clatter)), scale })
    this.voices = [voice(1, 0.5, 'sawtooth'), voice(2.01, 0.35, 'sawtooth'), voice(0.5, 0.5, 'triangle')]
    this.rattle = this.oscillator('square', IDLE / 2, this.gain(0.22, clatter.gain))

    this.road = this.hiss('lowpass', 420, 0.8)
    this.squeal = this.hiss('bandpass', 1900, 1.4)
    this.screech = this.gain(0, this.drive)
    const scream = this.oscillator('sawtooth', 880, this.filter('bandpass', 1500, 2, this.screech))
    this.oscillator('sine', 8, this.gain(38, scream.frequency))
    this.creak = this.gain(0, this.drive)
    this.creakOsc = this.oscillator('sawtooth', 60, this.filter('bandpass', 720, 6, this.creak))
    this.horn = this.gain(0, this.drive)
    const brass = this.filter('lowpass', 1700, 0.7, this.horn)
    for (const f of [277, 349, 415]) this.oscillator('sawtooth', f, brass)
    void ctx.resume()
  }
  private gain(value: number, to: AudioNode | AudioParam) { const g = this.ctx.createGain(); g.gain.value = value; g.connect(to as AudioNode); return g }
  private filter(type: BiquadFilterType, frequency: number, q: number, to: AudioNode) { const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = frequency; f.Q.value = q; f.connect(to); return f }
  private oscillator(type: Wave, frequency: number, to: AudioNode) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = frequency; o.connect(to); o.start(); this.sources.push(o); return o }
  private hiss(type: BiquadFilterType, frequency: number, q: number) {
    const g = this.gain(0, this.drive), s = this.ctx.createBufferSource()
    s.buffer = this.noise; s.loop = true; s.connect(this.filter(type, frequency, q, g)); s.start(); this.sources.push(s)
    return g
  }

  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : MASTER, this.ctx.currentTime, 0.03) }
  setActive(active: boolean) { this.drive.gain.setTargetAtTime(active ? 1 : 0, this.ctx.currentTime, 0.12); if (active) void this.ctx.resume() }
  update(v: Vehicle, throttle: number, horn: boolean) {
    const t = this.ctx.currentTime, set = (p: AudioParam, value: number, ease = 0.08) => p.setTargetAtTime(value, t, ease)
    const speed = Math.min(1, v.speed / 14.5), gears = Math.min(0.999, speed) * 4, note = IDLE + Math.floor(gears) * 5 + (gears % 1) * 30 + throttle * 7
    for (const o of this.voices) set(o.osc.frequency, note * o.scale)
    set(this.rattle.frequency, note / 2); set(this.engineFilter.frequency, 260 + note * 4 + throttle * 380, 0.1); set(this.engineGain.gain, 0.1 + throttle * 0.07 + speed * 0.03, 0.1)
    set(this.road.gain, speed * 0.05); set(this.squeal.gain, v.skid * 0.11, 0.05); set(this.screech.gain, v.skid * 0.05, 0.05)
    const sway = Math.abs(v.angularVelocity.dot(v.forward)) * (0.35 + v.boxes * 0.13) // how fast the body is rolling
    set(this.creak.gain, Math.min(0.16, Math.max(0, sway - 0.12) * 0.32), 0.05); set(this.creakOsc.frequency, 45 + sway * 55 + Math.abs(v.lean) * 90)
    set(this.horn.gain, horn ? 0.11 : 0, 0.015)
    if (v.reversing && v.speed > 0.3 && t > this.beep) { this.beep = t + 0.85; this.tone('square', 1080, 1080, 0.36, 0.028) }
  }
  private tone(type: Wave, from: number, to: number, length: number, level: number, delay = 0) {
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain()
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + length)
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + 0.008); g.gain.setValueAtTime(level, t + Math.max(0.01, length * 0.35)); g.gain.exponentialRampToValueAtTime(0.0005, t + length)
    o.connect(g).connect(this.master); o.start(t); o.stop(t + length + 0.02)
  }
  private crunch(frequency: number, length: number, level: number, delay = 0, type: BiquadFilterType = 'lowpass') {
    const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain()
    s.buffer = this.noise; f.type = type; f.frequency.value = frequency
    g.gain.setValueAtTime(level, t); g.gain.exponentialRampToValueAtTime(0.0005, t + length)
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + length)
  }
  /** near: 0 (far away) to 1. */
  play(name: 'pickup' | 'full' | 'drop' | 'load' | 'done' | 'bump' | 'honk' | 'felled' | 'knock' | 'land' | 'star' | 'tap', power = 1, near = 1) {
    const t = this.ctx.currentTime
    if (t < (this.wait[name] ?? 0)) return
    this.wait[name] = t + (name === 'bump' ? 0.18 : 0.04)
    switch (name) {
      case 'pickup': this.crunch(500, 0.14, 0.4); this.tone('sine', 120, 60, 0.18, 0.4); this.tone('triangle', 440 * 2 ** (power / 6), 660 * 2 ** (power / 6), 0.16, 0.16, 0.05); break // rises with each box
      case 'full': [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.17, 0.12 + i * 0.09)); break
      case 'drop': this.crunch(420, 0.12, 0.35); this.tone('sine', 150, 70, 0.14, 0.35); this.tone('triangle', 700 - power * 60, 700 - power * 60, 0.09, 0.1, 0.03); break
      case 'load': [659, 784, 988].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.17, i * 0.1)); break
      case 'done': [523, 659, 784, 1047, 784, 1047].forEach((f, i) => { this.tone('triangle', f, f, i === 5 ? 0.6 : 0.17, 0.17, i * 0.12); this.tone('square', f / 2, f / 2, 0.14, 0.035, i * 0.12) }); break
      case 'bump': { const l = Math.min(0.5, power * 0.07); this.crunch(300, 0.2, l); this.tone('sine', 110, 45, 0.2, l); break }
      case 'knock': this.crunch(900, 0.25, 0.3); this.tone('triangle', 520, 130, 0.4, 0.15, 0.03); break
      case 'land': this.crunch(380, 0.16, 0.35); this.tone('sine', 130, 55, 0.18, 0.35); break
      case 'felled': // a clang, a creak and a crash
        for (const [f, l] of [[523, 0.09], [1244, 0.07], [1987, 0.05], [2793, 0.03]]) this.tone('sine', f, f * 0.985, 0.9, l)
        this.crunch(1400, 0.12, 0.35); this.crunch(500, 0.4, 0.3, 0.5); for (let i = 0; i < 5; i++) this.tone('sine', 2600 + Math.random() * 2600, 2400, 0.09, 0.035, 0.52 + i * 0.045); break
      case 'honk': for (const f of [392, 494]) this.tone('square', f, f, 0.26, 0.04 * near); for (const f of [392, 494]) this.tone('square', f, f, 0.34, 0.04 * near, 0.32); break
      case 'star': this.tone('triangle', 784 * 2 ** (power / 5), 1175 * 2 ** (power / 5), 0.3, 0.18); break
      case 'tap': this.tone('triangle', 520, 640, 0.07, 0.09); break
    }
  }
  dispose() { for (const s of this.sources) s.stop(); void this.ctx.close() }
}
