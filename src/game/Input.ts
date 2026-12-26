import { clamp } from './Vehicle'
import type { DriveInput } from './Vehicle'

export type Control = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake' | 'horn' | 'reset' | 'pause' | 'mute' | 'lights'
const KEYS: Record<string, Control> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'throttle', KeyW: 'throttle', ArrowDown: 'brake', KeyS: 'brake',
  Space: 'handbrake', KeyH: 'horn', KeyR: 'reset', KeyP: 'pause', Escape: 'pause', KeyM: 'mute', KeyL: 'lights',
}

/**
 * Thumbstick driving: push the way you want to go and the truck steers itself round. Pull back against the way it is
 * facing and it brakes, then reverses. x and z are the push on the map, up to 1 long.
 */
export function stickDrive(x: number, z: number, yaw: number, wasBack = false): DriveInput & { back: boolean } {
  const push = Math.min(1, Math.hypot(x, z))
  if (push < 0.18) return { steer: 0, throttle: 0, brake: 0, handbrake: 0, back: false }
  const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), error = angle(Math.atan2(x, z) - yaw) // positive to the left
  const back = Math.abs(error) > (wasBack ? 1.9 : 2.5)
  if (back) return { steer: clamp(angle(error + Math.PI) * 1.8, -1, 1), throttle: 0, brake: push, handbrake: 0, back }
  return { steer: clamp(-error * 1.8, -1, 1), throttle: push * (Math.abs(error) > 1 ? 0.6 : 1), brake: 0, handbrake: 0, back }
}

/** Keys and pointers are separate sources, so releasing one finger never releases another. */
export class Input implements DriveInput {
  private held = new Map<Control, Set<string>>()
  private actions = new Set<Control>()
  private controller = new AbortController()
  private back = false
  /** Thumbstick position, or undefined while nobody is touching it. */
  stick?: { x: number; z: number }
  steer = 0
  throttle = 0
  brake = 0
  handbrake = 0

  constructor(listen = true) {
    if (!listen) return
    const options = { signal: this.controller.signal }
    addEventListener('keydown', e => {
      const c = KEYS[e.code]
      if (!c || e.metaKey || e.ctrlKey || e.altKey || e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return
      e.preventDefault()
      if (!e.repeat) this.press(c, 'key:' + e.code)
    }, options)
    addEventListener('keyup', e => { const c = KEYS[e.code]; if (c) this.release(c, 'key:' + e.code) }, options)
    addEventListener('blur', () => this.clear(), options)
    document.addEventListener('visibilitychange', () => document.hidden && this.clear(), options)
  }
  bind(el: HTMLElement, control: Control) {
    const up = (e: PointerEvent) => { this.release(control, 'ptr:' + e.pointerId); el.classList.toggle('pressed', this.isHeld(control)) }
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); this.press(control, 'ptr:' + e.pointerId); el.classList.add('pressed') })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, up)
    el.addEventListener('contextmenu', e => e.preventDefault())
  }
  /** Turns an element into a thumbstick; its first child is the knob. */
  bindStick(el: HTMLElement) {
    const knob = el.firstElementChild as HTMLElement
    let id = -1
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      const r = el.getBoundingClientRect(), reach = r.width * 0.36
      let x = (e.clientX - r.left - r.width / 2) / reach, z = (e.clientY - r.top - r.height / 2) / reach
      const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l }
      this.stick = { x, z }; knob.style.translate = `${x * reach}px ${z * reach}px`
    }
    const up = (e: PointerEvent) => { if (e.pointerId === id) { id = -1; this.stick = undefined; knob.style.translate = '' } }
    el.addEventListener('pointerdown', e => { e.preventDefault(); if (id >= 0) return; id = e.pointerId; el.setPointerCapture(id); move(e) })
    el.addEventListener('pointermove', move)
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, up)
    el.addEventListener('contextmenu', e => e.preventDefault())
  }
  press(c: Control, source: string) {
    if (!this.isHeld(c)) this.actions.add(c)
    let set = this.held.get(c)
    if (!set) this.held.set(c, set = new Set())
    set.add(source)
  }
  release(c: Control, source: string) { this.held.get(c)?.delete(source) }
  isHeld(c: Control) { return (this.held.get(c)?.size ?? 0) > 0 }
  consume(c: Control) { const pressed = this.actions.has(c); this.actions.delete(c); return pressed }
  clear() {
    this.held.clear(); this.actions.clear(); this.stick = undefined; this.steer = this.throttle = this.brake = this.handbrake = 0
    if (typeof document !== 'undefined') document.querySelectorAll('.pressed').forEach(el => el.classList.remove('pressed'))
  }
  /** Call once per step. Steering eases towards the held key, and faster back to the middle. */
  update(dt: number, yaw: number) {
    this.handbrake = this.isHeld('handbrake') ? 1 : 0
    let target: number, eager = 1
    if (this.stick) {
      const d = stickDrive(this.stick.x, this.stick.z, yaw, this.back)
      this.back = d.back; this.throttle = d.throttle; this.brake = d.brake; target = d.steer; eager = 1.6
    } else {
      this.throttle = this.isHeld('throttle') ? 1 : 0; this.brake = this.isHeld('brake') ? 1 : 0
      target = (this.isHeld('right') ? 1 : 0) - (this.isHeld('left') ? 1 : 0)
    }
    const rate = (target === 0 || Math.sign(target) !== Math.sign(this.steer) ? 7 : 4) * eager
    this.steer += Math.sign(target - this.steer) * Math.min(Math.abs(target - this.steer), rate * dt)
  }
  dispose() { this.controller.abort(); this.clear() }
}
