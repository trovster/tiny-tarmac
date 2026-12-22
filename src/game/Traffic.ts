import { DIRS, exits, lane, LANE, TILE } from '../town/Town'
import type { Point, Tile } from '../town/Town'
import { clamp } from './Vehicle'
import type { Vehicle, Wall } from './Vehicle'

export type Kind = 'bus' | 'bin' | 'ice' | 'car'
export const KINDS: Record<Kind, { length: number; width: number; axle: number; cruise: number; load: number }> = {
  bus: { length: 8.6, width: 2.6, axle: 2.4, cruise: 6.5, load: 1.3 },
  bin: { length: 7, width: 2.6, axle: 1.9, cruise: 6, load: 1.1 },
  ice: { length: 5.4, width: 2.3, axle: 1.5, cruise: 6, load: 1.5 },
  car: { length: 3.9, width: 2.1, axle: 1.1, cruise: 7.5, load: 0.8 },
}
/** Round trips through the town, as their corner tiles in driving order, and who drives them. The first two are the quietest. */
const LOOPS: { kind: Kind; colour: number; corners: Tile[] }[] = [
  { kind: 'ice', colour: 0xf3a6b8, corners: [[1, 1], [9, 1], [9, 4], [1, 4]] },
  { kind: 'bus', colour: 0x2f7d6b, corners: [[14, 4], [14, 7], [13, 7], [13, 10], [19, 10], [19, 4]] },
  { kind: 'bin', colour: 0x5f7f4a, corners: [[1, 10], [1, 13], [8, 13], [8, 10]] },
  { kind: 'car', colour: 0x3f86b5, corners: [[11, 1], [11, 4], [19, 4], [19, 1]] },
  { kind: 'car', colour: 0xe9e0cc, corners: [[1, 4], [6, 4], [6, 10], [1, 10]] },
  { kind: 'car', colour: 0x8a6fae, corners: [[11, 10], [15, 10], [15, 13], [11, 13]] },
]
const FAR = 38 // metres from the truck where a vehicle is off screen

class Path {
  points: Point[]
  length = 0
  junctions: { from: number; to: number; key: number }[] = []
  private along: number[] = []
  constructor(corners: Tile[]) {
    const steps: [Tile, number][] = []
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length], n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))
      const d = DIRS.findIndex(([x, z]) => x === Math.sign(b[0] - a[0]) && z === Math.sign(b[1] - a[1]))
      for (let k = 1; k <= n; k++) steps.push([[a[0] + DIRS[d][0] * k, a[1] + DIRS[d][1] * k], d])
    })
    this.points = lane(steps, LANE, true)
    this.points.forEach((p, i) => {
      this.along.push(this.length)
      const q = this.points[(i + 1) % this.points.length]
      this.length += Math.hypot(q.x - p.x, q.z - p.z)
    })
    steps.forEach(([t], i) => {
      if (exits(t).length > 2) this.junctions.push({ from: this.along[i * 6], to: this.along[(i + 1) * 6] ?? this.length, key: t[1] * 100 + t[0] })
    })
  }
  wrap(s: number) { return ((s % this.length) + this.length) % this.length }
  at(s: number): Point {
    s = this.wrap(s)
    let lo = 0, hi = this.along.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.along[mid] <= s) lo = mid; else hi = mid - 1 }
    const p = this.points[lo], q = this.points[(lo + 1) % this.points.length], t = (s - this.along[lo]) / (Math.hypot(q.x - p.x, q.z - p.z) || 1)
    return { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t }
  }
}

export class Mover {
  x = 0; z = 0; yaw = 0; v = 0
  /** Body roll (rad), positive to the driver's left. */
  lean = 0
  leanSpeed = 0
  /** Seconds spent standing still behind something. */
  blocked = 0
  honk = 0
  wall: Wall
  path: Path
  /** Distance round the loop (m). */
  s: number
  readonly kind: Kind
  readonly colour: number
  readonly size
  constructor(kind: Kind, colour: number, corners: Tile[], s: number) {
    this.kind = kind; this.colour = colour; this.s = s
    this.path = new Path(corners); this.size = KINDS[kind]
    this.wall = { x0: 0, z0: 0, x1: 0, z1: 0, r: this.size.width / 2 }
    this.place(0)
  }
  /** Both axles follow the lane, so long vehicles cut their corners like real ones. */
  place(dt: number) {
    const { axle, length, width, load } = this.size, a = this.path.at(this.s - axle), b = this.path.at(this.s + axle), old = this.yaw
    this.x = (a.x + b.x) / 2; this.z = (a.z + b.z) / 2; this.yaw = Math.atan2(b.x - a.x, b.z - a.z)
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), h = (length - width) / 2
    Object.assign(this.wall, { x0: this.x - fx * h, z0: this.z - fz * h, x1: this.x + fx * h, z1: this.z + fz * h })
    if (!dt) return
    const turn = Math.atan2(Math.sin(this.yaw - old), Math.cos(this.yaw - old)) / dt // positive turning left
    this.leanSpeed += ((clamp(-turn * this.v * 0.045 * load, -0.22, 0.22) - this.lean) * 34 - this.leanSpeed * 2.2) * dt
    this.lean += this.leanSpeed * dt
  }
}

const toSegment = (p: Point, w: Wall) => {
  const dx = w.x1 - w.x0, dz = w.z1 - w.z0, t = clamp(((p.x - w.x0) * dx + (p.z - w.z0) * dz) / (dx * dx + dz * dz || 1), 0, 1)
  return Math.hypot(p.x - w.x0 - dx * t, p.z - w.z0 - dz * t)
}

/** Vehicles on fixed loops. They keep left, take turns at junctions, and stop and honk for anything in the way. */
export class Traffic {
  movers: Mover[]
  honks: Mover[] = []
  private claims = new Map<number, Mover>()
  private truck: Wall = { x0: 0, z0: 0, x1: 0, z1: 0, r: 1.5 }

  constructor(count: number) {
    this.movers = LOOPS.slice(0, count).map(({ kind, colour, corners }, i) => new Mover(kind, colour, corners, i * 3 * TILE + 5))
  }
  step(dt: number, truck: Vehicle) {
    this.honks = []
    const { x, z } = truck.position, fx = Math.sin(truck.yaw) * 2.25, fz = Math.cos(truck.yaw) * 2.25
    Object.assign(this.truck, { x0: x - fx, z0: z - fz, x1: x + fx, z1: z + fz })
    for (const m of this.movers) {
      const front = m.size.length / 2, stuck = m.blocked > 8 // after a long wait, stop being polite to other traffic
      let gap = Infinity, truckAhead = false
      for (let d = 0.5; d < 5 + m.v * m.v / 8; d += 1) {
        const p = m.path.at(m.s + front + d)
        if (toSegment(p, this.truck) < m.size.width / 2 + this.truck.r + 0.2) { gap = d; truckAhead = true; break }
        if (!stuck && this.movers.some(o => o !== m && toSegment(p, o.wall) < (m.size.width + o.size.width) / 2 + 0.3)) { gap = d; break }
      }
      for (const j of m.path.junctions) {
        const owner = this.claims.get(j.key), ahead = m.path.wrap(j.from - m.s - front), inside = m.path.wrap(m.s + front - j.from) < j.to - j.from + 2 * front
        if (inside) { if (!owner) this.claims.set(j.key, m) } else if (ahead < 5) {
          if (!owner) this.claims.set(j.key, m)
          else if (owner !== m && !stuck) gap = Math.min(gap, ahead + 1.5)
        } else if (owner === m) this.claims.delete(j.key)
      }
      const a = m.path.at(m.s + 2), b = m.path.at(m.s + 5), c = m.path.at(m.s + 9)
      const bend = Math.abs(Math.sin(Math.atan2(b.x - a.x, b.z - a.z) - Math.atan2(c.x - b.x, c.z - b.z)))
      const want = Math.min(bend > 0.2 ? 4 : m.size.cruise, gap === Infinity ? 99 : Math.sqrt(10 * Math.max(0, gap - 2.5)))
      m.v = Math.max(0, m.v + clamp(want - m.v, -9 * dt, 3 * dt))
      if (m.v < 0.1 && want < 0.5) m.blocked += dt; else if (m.v > 0.5) m.blocked = 0
      m.honk -= dt
      if (truckAhead && m.blocked > 1 && m.honk <= 0) { m.honk = 2.8; this.honks.push(m) }
      m.s = m.path.wrap(m.s + m.v * dt)
      m.place(dt)
      if (m.blocked > 5 && Math.hypot(m.x - x, m.z - z) > FAR) this.relocate(m, x, z)
    }
  }
  /** Moves a stuck vehicle to a clear spot further round its loop, out of sight. */
  private relocate(m: Mover, x: number, z: number) {
    for (let k = 1; k < m.path.length / TILE; k++) {
      const s = m.path.wrap(m.s + k * TILE), p = m.path.at(s)
      if (Math.hypot(p.x - x, p.z - z) < FAR || this.movers.some(o => o !== m && Math.hypot(o.x - p.x, o.z - p.z) < 14)) continue
      for (const [key, owner] of this.claims) if (owner === m) this.claims.delete(key)
      m.s = s; m.blocked = 0; m.place(0); return
    }
  }
}
