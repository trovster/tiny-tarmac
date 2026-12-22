import { centre, DEPOT, dirOf, DIRS, exits, straights, tileAt, Town } from '../town/Town'
import type { Point } from '../town/Town'
import { Traffic } from './Traffic'
import { CAPACITY, TUNING, Vehicle } from './Vehicle'
import type { DriveInput } from './Vehicle'

export interface ShiftDef { id: 'morning' | 'rush' | 'night' | 'christmas'; name: string; loads: number; traffic: number; seed: number; par: number }
/** par: the bot's time (s), checked by tests/shift.test.mjs. Beat it for the second star. */
export const SHIFTS: ShiftDef[] = [
  { id: 'morning', name: 'Morning', loads: 1, traffic: 2, seed: 11, par: 115 },
  { id: 'rush', name: 'Rush Hour', loads: 2, traffic: 6, seed: 22, par: 280 },
  { id: 'night', name: 'Night', loads: 3, traffic: 4, seed: 33, par: 415 },
  { id: 'christmas', name: 'Christmas', loads: 3, traffic: 6, seed: 12, par: 385 },
]
export const KNOCK_SPEED = 4 // a hit harder than this (m/s) throws off the top box
const GRACE = 1 // seconds before another box can be lost
const LAND = 0.9 // seconds a dropped box spends in the air
const FAR_APART = 5 // tiles between one box and the next
export const BAY = { x: 3.6, z: 2.6 } // how far from the middle of the bay the truck may stop (m)

export interface Box extends Point { id: number; age: number; from?: Point }
export type ShiftEvent = { type: 'pickup' | 'full' | 'drop' | 'load' | 'done' | 'bump' | 'honk' | 'felled' | 'knock'; at: Point; power?: number; box?: Box }

const random = (seed: number) => () => { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
}
/** Every box of a shift, in order: always the same, and always a proper drive from the last one and back to the depot. */
export function boxList(def: ShiftDef): Point[] {
  const next = random(def.seed), list: Point[] = []
  let last = DEPOT
  for (let i = 0; i < def.loads * CAPACITY; i++) {
    const far = (a: readonly number[], b: readonly number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) >= FAR_APART
    const choice = straights.filter(t => far(t, last) && (i % CAPACITY < CAPACITY - 1 || far(t, DEPOT)))
    const tile = choice[Math.floor(next() * choice.length)]
    list.push(centre(tile)); last = i % CAPACITY === CAPACITY - 1 ? DEPOT : tile
  }
  return list
}
export const starsFor = (def: ShiftDef, time: number, felled: number) => [true, time <= def.par, felled === 0]

/** One shift: the whole game without any drawing. */
export class Shift {
  readonly town: Town
  readonly vehicle = new Vehicle()
  readonly traffic: Traffic
  events: ShiftEvent[] = []
  time = 0
  running = false
  done = false
  unloading = false
  load = 0
  box?: Box
  dropped: Box[] = []
  felled = 0
  lost = 0
  private queue: Point[]
  private grace = 0
  private wait = 0
  private toppled = 0
  private ids = 0

  readonly def: ShiftDef

  constructor(def: ShiftDef) {
    this.def = def
    this.town = new Town(def.id === 'christmas')
    this.traffic = new Traffic(def.traffic)
    this.town.movers = this.traffic.movers.map(m => m.wall)
    this.queue = boxList(def)
    const c = centre(DEPOT)
    this.vehicle.reset(c.x, c.z, -Math.PI / 2)
    this.next()
  }
  get onboard() { return this.vehicle.boxes }
  /** Where the arrow points: a dropped box first, then the next box, then the depot. */
  get target(): Point & { kind: 'box' | 'depot' } {
    const box = this.dropped[0] ?? this.box
    return box ? { x: box.x, z: box.z, kind: 'box' } : { ...centre(DEPOT), kind: 'depot' }
  }
  get inBay() {
    const c = centre(DEPOT), p = this.vehicle.position
    return Math.abs(p.x - c.x) < BAY.x && Math.abs(p.z - c.z) < BAY.z
  }
  private next() {
    if (this.box || this.onboard + this.dropped.length >= CAPACITY) return
    const p = this.queue.shift()
    if (p) this.box = { ...p, id: ++this.ids, age: 0 }
  }
  private emit(type: ShiftEvent['type'], more: Partial<ShiftEvent> = {}) {
    this.events.push({ type, at: { x: this.vehicle.position.x, z: this.vehicle.position.z }, ...more })
  }

  step(dt: number, input: DriveInput) {
    const v = this.vehicle
    if (this.unloading || this.done) input = { steer: 0, throttle: 0, brake: 0, handbrake: 1 }
    else if (input.throttle || input.brake) this.running = true
    if (this.running && !this.done) this.time += dt
    v.step(dt, input, this.town)
    this.traffic.step(dt, v)
    for (const m of this.traffic.honks) this.emit('honk', { at: { x: m.x, z: m.z } })
    this.toppled = v.up.y < 0.4 ? this.toppled + dt : 0
    if (this.toppled > 1.5 || !Number.isFinite(v.position.x)) this.recover()
    this.grace -= dt
    for (const b of [this.box, ...this.dropped]) if (b) b.age += dt
    if (this.done) return

    const { wall, post, bump, felled } = v.events
    for (const p of felled) { this.felled++; this.emit('felled', { at: p, power: post }) }
    if (wall > 1) {
      this.emit('bump', { power: wall })
      for (const m of this.traffic.movers) if (Math.hypot(m.x - v.position.x, m.z - v.position.z) < 8) m.leanSpeed += wall * 0.12
    } else if (post > 1 && !felled.length) this.emit('bump', { power: post })
    else if (bump > 0.8) this.emit('bump', { power: bump * 0.5 })
    if (felled.length || wall > KNOCK_SPEED) this.knock()

    this.collect()
    if (this.onboard === CAPACITY && !this.unloading && this.inBay && v.speed < 1.2) { this.unloading = true; this.wait = 0.5 }
    if (this.unloading && (this.wait -= dt) <= 0) {
      this.wait = 0.32
      v.setBoxes(this.onboard - 1); this.emit('drop')
      if (!this.onboard) {
        this.unloading = false; this.load++
        this.done = this.load === this.def.loads
        this.emit(this.done ? 'done' : 'load')
        if (!this.done) this.next()
      }
    }
  }
  private collect() {
    const v = this.vehicle, f = v.forward
    for (const b of [...this.dropped, this.box]) {
      if (!b || b.from && b.age < LAND || this.onboard === CAPACITY) continue
      const dx = b.x - v.position.x, dz = b.z - v.position.z
      if (Math.abs(dx * f.x + dz * f.z) > TUNING.halfLength + 0.9 || Math.abs(dx * f.z - dz * f.x) > TUNING.halfWidth + 0.9) continue
      if (b === this.box) this.box = undefined; else this.dropped.splice(this.dropped.indexOf(b), 1)
      v.setBoxes(this.onboard + 1); this.emit('pickup', { box: b })
      this.next()
      if (this.onboard === CAPACITY) this.emit('full')
    }
  }
  /** Throws the top box onto a nearby street, clear of the truck and of other boxes. */
  private knock() {
    if (this.grace > 0 || !this.onboard || this.unloading) return
    const { x, z } = this.vehicle.position
    const spot = this.town.streetNear(x, z, 6.5, p => ![this.box, ...this.dropped].some(b => b && Math.hypot(b.x - p.x, b.z - p.z) < 3))
    const box = { ...spot, id: ++this.ids, age: 0, from: { x, z } }
    this.dropped.push(box)
    this.vehicle.setBoxes(this.onboard - 1)
    this.grace = GRACE; this.lost++
    this.emit('knock', { box })
  }
  /** Puts the truck back in the middle of the nearest street, facing along it. */
  recover() {
    const v = this.vehicle, p = this.town.streetNear(v.position.x || 0, v.position.z || 0), yaw = v.yaw || 0
    const ways = exits(tileAt(p.x, p.z)).map(d => Math.atan2(DIRS[d][0], DIRS[d][1]))
    v.reset(p.x, p.z, ways.find(a => dirOf(a) === dirOf(yaw)) ?? ways.reduce((a, b) => Math.cos(b - yaw) > Math.cos(a - yaw) ? b : a))
    this.toppled = 0
  }
}
