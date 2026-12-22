import { dirOf, exits, lane, route, tileAt } from '../town/Town'
import type { Point } from '../town/Town'
import type { Shift } from './Shift'
import { clamp } from './Vehicle'
import type { DriveInput } from './Vehicle'

const OFFSET = 1.5 // metres left of the middle of the road: any less and oncoming traffic stops for it, any more and it clips corners

/** Drives a shift carefully. It proves every shift can be finished, sets the par times and drives behind the title screen. */
export class Bot {
  private line: Point[] = []
  private corners: Point[] = []
  private goal = ''
  private i = 0
  private slow = 0
  private back = 0
  private shift: Shift
  constructor(shift: Shift) { this.shift = shift }

  private plan() {
    const v = this.shift.vehicle, { x, z } = this.shift.target, from = tileAt(v.position.x, v.position.z), to = tileAt(x, z)
    const facing = dirOf(v.yaw), states = route(from, to, facing) ?? route(from, to, exits(from)[0] ?? 0) ?? []
    this.line = lane(states, OFFSET); this.i = 0
    this.corners = states.flatMap(([t, into], i) => i < states.length - 1 && states[i + 1][1] !== into ? [{ x: t[0] * 10, z: t[1] * 10 }] : [])
  }
  input(dt: number): DriveInput {
    const { vehicle: v, target, town } = this.shift, p = v.position, goal = `${target.kind}${target.x},${target.z}`
    const from = (q: Point) => Math.hypot(q.x - p.x, q.z - p.z)
    if (goal !== this.goal || !this.line.length || from(this.line[this.i]) > 7) { this.goal = goal; this.plan() }
    while (this.i < this.line.length - 1 && from(this.line[this.i + 1]) <= from(this.line[this.i])) this.i++
    if (this.i >= this.line.length - 1 && target.kind === 'box') this.plan()
    let k = this.i
    const look = 4.5 + v.speed * 0.25
    while (k < this.line.length - 1 && from(this.line[k]) < look) k++
    const aim = this.line[k] ?? target, yaw = v.yaw, turn = Math.atan2(aim.x - p.x, aim.z - p.z) - yaw
    const error = Math.atan2(Math.sin(turn), Math.cos(turn)) // positive to the left
    let want = 12
    for (const c of this.corners) {
      const ahead = (c.x - p.x) * Math.sin(yaw) + (c.z - p.z) * Math.cos(yaw)
      if (ahead > -3 && from(c) < 40) want = Math.min(want, Math.sqrt(25 + 10 * Math.max(0, from(c) - 6)))
    }
    if (Math.abs(error) > 0.6) want = Math.min(want, 4.5)
    if (target.kind === 'depot') want = Math.min(want, this.shift.inBay && from(target) < 2 ? 0 : Math.sqrt(8 * Math.max(0.3, from(target) - 1.5)))
    // Anything in the way within braking distance?
    let blocked = false
    for (let j = this.i, d = 0; j < this.line.length - 1 && d < 6 + v.speed * 1.1; j++) {
      const q = this.line[j]; d = from(q)
      if (d > 3 && town.movers.some(w => Math.hypot(q.x - clamp(q.x, Math.min(w.x0, w.x1), Math.max(w.x0, w.x1)), q.z - clamp(q.z, Math.min(w.z0, w.z1), Math.max(w.z0, w.z1))) < 1.7 + w.r)) {
        want = Math.min(want, Math.sqrt(8 * Math.max(0, d - 6))); blocked = d < 9; break
      }
    }
    // Stuck against something: back up for a moment with the wheels turned the other way.
    this.slow = v.speed < 0.4 && this.shift.running && !this.shift.unloading && want > (blocked ? -1 : 0.5) ? this.slow + dt : 0
    if (this.slow > (blocked ? 5 : 1)) { this.back = 1.8; this.slow = 0 }
    if ((this.back -= dt) > 0) return { steer: Math.sign(error), throttle: 0, brake: 1, handbrake: 0 }
    const speed = v.signedSpeed
    return { steer: clamp(-error * 2.2, -1, 1), throttle: speed < want ? 1 : 0, brake: speed > want + 1 || !want && speed > 0.3 ? 1 : 0, handbrake: want ? 0 : 1 }
  }
}
