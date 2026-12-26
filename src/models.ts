import { Group, Mesh, MeshBasicMaterial } from 'three'
import type { BufferGeometry, Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { KINDS } from './game/Traffic'
import type { Kind, Mover } from './game/Traffic'
import { clamp, CAPACITY, TUNING } from './game/Vehicle'
import type { Vehicle } from './game/Vehicle'
import { Batch, flat, shade } from './town/Shapes'

const RED = 0xdf3b30, DARK = 0x26272d, STEEL = 0x8f949c, CREAM = 0xf3ead6, GLASS = 0x2c3f4d, YELLOW = 0xffbe3d
/** How far the bed and cab stand above the chassis (m), and the underside of the bed in the body's own frame. */
const RAISE = 0.4, UNDER = 0.85, WHEEL = 0.52
const paint = flat() // shared by everything that moves
/** Moving things are lifted and warmed at night, so the truck and its boxes still stand out. */
export const vehicleMood = (glow: number) => { paint.color.setRGB(1 + glow * 2.4, 1 + glow * 1.5, 1 + glow * 0.5) }
const lamps = { head: new MeshBasicMaterial({ color: 0xfff2cf }), tail: new MeshBasicMaterial({ color: 0x7a1d1a }) }
const solid = (b: Batch) => b.mesh(paint)

function wheel(r: number, w: number, hub: number) {
  const b = new Batch()
  b.cylinder(DARK, r, w, { x: -w / 2, rz: -Math.PI / 2 }, 14).cylinder(hub, r * 0.55, w + 0.05, { x: -w / 2 - 0.025, rz: -Math.PI / 2 }, 8).box(STEEL, w + 0.08, r * 0.9, 0.12, { y: -r * 0.45 })
  return b.geometry()
}
/** Where each box sits on the bed: [x, y, z, size, turn]. Bigger ones at the bottom, so all five show from above. */
const SLOTS: [number, number, number, number, number][] = [
  [0, 1.12, -2.45, 2.15, 0.02], [0, 1.12, -0.15, 2.15, -0.03], [0.08, 2.3, -2.2, 1.72, 0.2], [-0.05, 2.3, -0.3, 1.66, -0.16], [0.02, 3.3, -1.25, 1.36, 0.42],
]
const LAYER = [0, 0, 1, 1, 2]
export const boxSize = (i: number) => SLOTS[clamp(i, 0, CAPACITY - 1)][3]

// Every box is drawn both ways in one geometry, and only one of the two is shown.
const boxes = new Map<number, BufferGeometry>()
let wrapped = false
const show = (g: BufferGeometry) => { const { start, count } = g.groups[wrapped ? 1 : 0]; g.setDrawRange(start, count) }
/** Turns every box into a present, or back into cardboard. */
export const wrapBoxes = (on: boolean) => { wrapped = on; boxes.forEach(show) }
/** A box, `size` across: cardboard with yellow tape both ways, or a present in green paper with a red bow. */
export function boxMesh(size: number) {
  let g = boxes.get(size)
  if (!g) {
    const b = new Batch(), p = new Batch(), h = size * 0.55, t = size * 0.17
    b.box(0xb98a57, size, h, size).box(0xa67a4a, size * 0.02, 0.02, size, { y: h })
    b.box(YELLOW, t, h + 0.03, size + 0.03).box(YELLOW, size + 0.03, h + 0.025, t)
    b.box(0x8d6238, size * 0.2, 0.03, size * 0.13, { x: size * 0.3, y: h + 0.01, z: size * 0.32 }) // label
    p.box(0x14713c, size, h, size).box(0xc22a22, t * 0.7, h + 0.03, size + 0.03).box(0xc22a22, size + 0.03, h + 0.025, t * 0.7)
    p.offset = { y: h, ry: Math.PI / 4 } // the bow sits across the ribbon
    for (const s of [-1, 1]) p.cone(RED, size * 0.17, size * 0.36, { x: s * size * 0.36, y: size * 0.07, rz: s * Math.PI / 2, sx: 0.5 }, 7).box(shade(RED, 0.8), size * 0.09, 0.05, size * 0.34, { x: s * size * 0.1, z: size * 0.18, ry: s * 0.5 })
    p.blob(shade(RED, 0.8), size * 0.08, { y: size * 0.08 })
    boxes.set(size, g = mergeGeometries([b.geometry(), p.geometry()], true)); show(g)
  }
  const m = new Mesh(g, paint)
  m.castShadow = m.receiveShadow = true
  return m
}

export class Truck {
  readonly root = new Group()
  private body = new Group()
  private wheels: Object3D[] = []
  private boxes: Mesh[]
  private beacons: Mesh
  private head: Mesh
  private tail: Mesh
  private spin = 0
  /** Extra lean of each layer of boxes (rad) and its speed: each follows the one below. */
  private stack = [0, 0, 0]
  private rate = [0, 0, 0]

  constructor() {
    const base = new Batch(), b = new Batch(), head = new Batch(), tail = new Batch(), lift = -0.92
    // Chassis: stays with the wheels while the body sways above it.
    base.box(DARK, 1.5, 0.3, 7, { y: 0.45 }).box(DARK, 2.7, 0.34, 0.3, { y: 0.4, z: 3.55 }).box(STEEL, 0.5, 0.45, 1.2, { x: 1.1, y: 0.35, z: 0.2 }).box(STEEL, 0.5, 0.45, 1.2, { x: -1.1, y: 0.35, z: 0.2 })
    // Bed: planks, side rails and a headboard.
    b.box(0x9b3029, 2.9, 0.22, 5.3, { y: 0.85, z: -1.1 })
    for (let i = 0; i < 9; i++) b.box(shade(0x9a7550, 0.9 + (i % 3) * 0.08), 0.29, 0.06, 5.1, { x: -1.24 + i * 0.31, y: 1.06, z: -1.1 })
    for (const s of [-1, 1]) {
      b.box(RED, 0.12, 0.5, 5.3, { x: s * 1.44, y: 1.05, z: -1.1 }).box(shade(RED, 0.72), 0.16, 0.08, 5.3, { x: s * 1.44, y: 1.55, z: -1.1 })
      for (let i = 0; i < 5; i++) b.box(shade(RED, 0.72), 0.17, 0.5, 0.14, { x: s * 1.45, y: 1.05, z: -3.6 + i * 1.25 })
    }
    b.box(RED, 2.9, 0.5, 0.12, { y: 1.05, z: -3.7 }).box(CREAM, 1.6, 0.26, 0.06, { y: 1.16, z: -3.78 })
    b.box(shade(RED, 0.8), 2.9, 1.5, 0.14, { y: 1.05, z: 1.5 })
    // Cab: a fat, round-shouldered box with a big windscreen.
    b.taper(RED, 2.94, 1.15, 2.1, 2.94, 2.1, { y: 0.7, z: 2.68 }).taper(GLASS, 2.84, 0.78, 2.1, 2.5, 1.0, { y: 1.85, z: 2.58 })
    b.taper(0x7fa3b0, 2.3, 0.64, 2.14, 2.06, 1.16, { y: 1.93, z: 2.62 }) // sky in the windscreen
    b.taper(RED, 2.58, 0.24, 1.24, 2.4, 1.02, { y: 2.6, z: 2.42 }).box(CREAM, 0.5, 0.03, 0.96, { y: 2.83, z: 2.42 }).box(CREAM, 2.96, 0.16, 2.12, { y: 1.5, z: 2.68 })
    for (const s of [-1, 1]) {
      b.box(RED, 0.12, 0.85, 0.12, { x: s * 1.32, y: 1.84, z: 3.52, rx: -0.6 }).box(RED, 0.12, 0.85, 0.12, { x: s * 1.3, y: 1.84, z: 1.75 })
      b.box(DARK, 0.4, 0.07, 0.07, { x: s * 1.62, y: 2.1, z: 3.3 }).box(DARK, 0.1, 0.5, 0.34, { x: s * 1.78, y: 1.8, z: 3.3 })
      head.box(0xffffff, 0.5, 0.3, 0.1, { x: s * 1.02, y: 0.98, z: 3.72 })
      tail.box(0xffffff, 0.42, 0.18, 0.08, { x: s * 1.15, y: 0.88, z: -3.78 })
    }
    b.box(DARK, 1.3, 0.42, 0.08, { y: 0.88, z: 3.73 }).cylinder(STEEL, 0.13, 2.1, { x: -1.22, y: 1.1, z: 1.68 }, 8).cylinder(DARK, 0.16, 0.2, { x: -1.22, y: 3.2, z: 1.68 }, 8)
    b.box(DARK, 1.5, 0.08, 0.34, { y: 2.84, z: 2.08 })
    b.box(DARK, 2, RAISE, 6.6, { y: UNDER - RAISE, z: -0.2 }) // the frame, never taller than the bed's floor
    const lights = new Batch()
    for (const s of [-1, 1]) lights.cylinder(0xff9d2e, 0.17, 0.2, { x: s * 0.55, y: 2.92, z: 2.08 }, 8)
    this.beacons = lights.mesh(new MeshBasicMaterial({ vertexColors: true }), false)
    this.head = head.mesh(lamps.head.clone(), false); this.tail = tail.mesh(lamps.tail.clone(), false)
    this.boxes = SLOTS.map(([, , , size]) => boxMesh(size))
    this.body.add(solid(b), this.head, this.tail, this.beacons, ...this.boxes)
    const chassis = solid(base), g = wheel(WHEEL, 0.44, CREAM)
    this.wheels = [[-1, TUNING.rearAxle], [1, TUNING.rearAxle], [-1, TUNING.frontAxle], [1, TUNING.frontAxle]].map(([s, z]) => {
      const pivot = new Group(), m = new Mesh(g, paint)
      m.castShadow = true; pivot.add(m); pivot.position.set(s * TUNING.wheelX, 0, z); return pivot
    })
    chassis.position.y = lift; this.body.position.y = lift + RAISE
    this.root.add(chassis, this.body, ...this.wheels)
  }
  /** World position of a box slot, for boxes hopping on and off. */
  slot(i: number) {
    const [x, y, z] = SLOTS[i]
    this.root.updateMatrixWorld()
    return this.body.localToWorld(this.root.position.clone().set(x, y, z))
  }
  /** Headlamps on or off. */
  lights(on: boolean) { (this.head.material as MeshBasicMaterial).color.set(on ? 0xfff2cf : 0x8f8b80) }
  /**
   * The highest a wheel's middle can be drawn: just under the bed as it leans. A hard sway would carry the wheels up through
   * the planks, so past this they sink into the road instead, which can't be seen from above. See "wheels" in tests/sim.test.mjs.
   */
  private ceiling(x: number) {
    const a = this.body.rotation.z, low = x - Math.sign(a) * 0.25 // the edge of the tyre that the bed comes down on
    return this.body.position.y + UNDER * Math.cos(a) + (low + UNDER * Math.sin(a)) * Math.tan(a) - WHEEL - 0.02
  }
  update(v: Vehicle, alpha: number, dt: number, shown: number, time: number) {
    const { position, rotation } = v.interpolated(alpha)
    this.root.position.copy(position); this.root.quaternion.copy(rotation)
    const extra = v.lean - v.roll
    this.body.rotation.z = -extra
    this.stack.forEach((_, i) => { // each layer chases the one below: further, and a little later
      const goal = (i ? this.stack[i - 1] : 0) + v.lean * 0.3
      this.rate[i] += ((goal - this.stack[i]) * 90 - this.rate[i] * 7) * dt
      this.stack[i] += this.rate[i] * dt
    })
    this.boxes.forEach((m, i) => {
      const [x, y, z, , turn] = SLOTS[i], tilt = this.stack[LAYER[i]]
      m.visible = i < shown
      m.position.set(x + Math.sin(tilt) * (0.5 + LAYER[i] * 1.1), y, z)
      m.rotation.set(0, turn, -tilt * 0.8)
    })
    this.spin += v.signedSpeed * dt / WHEEL
    this.wheels.forEach((w, i) => {
      w.position.y = Math.min(v.wheels[i].mount.y - v.wheels[i].length + 0.09, this.ceiling(w.position.x))
      w.rotation.set(0, i > 1 ? -v.steerAngle : 0, 0); w.children[0].rotation.x = this.spin
    })
    ;(this.tail.material as MeshBasicMaterial).color.set(v.reversing ? 0xffffff : v.braking ? 0xff4a3a : 0x7a1d1a)
    ;(this.beacons.material as MeshBasicMaterial).color.setScalar(v.boxes === CAPACITY || v.reversing ? 0.55 + 0.6 * Math.max(0, Math.sin(time * 9)) : 0.6)
  }
}

type Build = (b: Batch, colour: number) => void
const windows = (b: Batch, w: number, l: number, y: number, h: number) => { for (const s of [-1, 1]) for (let z = -l / 2 + 0.6; z < l / 2 - 0.3; z += 1.15) b.box(GLASS, 0.06, h, 0.85, { x: s * w / 2, y, z }) }
const BODIES: Record<Kind, Build> = {
  bus(b, c) {
    b.box(c, 2.6, 1.3, 8.6, { y: 0.5 }).box(CREAM, 2.6, 1.7, 8.5, { y: 1.8 }).taper(shade(CREAM, 0.96), 2.6, 0.22, 8.5, 2.2, 8, { y: 3.5 })
    windows(b, 2.62, 8, 2.05, 0.95)
    b.box(GLASS, 2.3, 1.1, 0.08, { y: 1.8, z: 4.27 }).box(DARK, 1.7, 0.36, 0.1, { y: 3.05, z: 4.25 }).box(YELLOW, 1.2, 0.2, 0.12, { y: 3.13, z: 4.25 })
    for (const z of [-2.6, 0.4]) b.box(shade(CREAM, 0.8), 1.3, 0.14, 1.3, { y: 3.72, z }).box(shade(CREAM, 0.65), 0.9, 0.03, 0.9, { y: 3.86, z })
    b.box(c, 0.5, 0.02, 7.9, { x: 0.78, y: 3.72 }).box(c, 0.5, 0.02, 7.9, { x: -0.78, y: 3.72 }).box(DARK, 1.6, 0.2, 0.9, { y: 3.7, z: 3 })
  },
  bin(b, c) {
    b.box(c, 2.5, 2.3, 1.7, { y: 0.55, z: 2.55 }).box(GLASS, 2.2, 0.85, 0.08, { y: 1.75, z: 3.4 }).box(shade(c, 1.2), 2.1, 0.12, 1.3, { y: 2.85, z: 2.55 })
    b.taper(shade(CREAM, 0.88), 2.6, 2.6, 4.1, 2.2, 3.9, { y: 0.7, z: -0.4 })
    for (let i = 0; i < 4; i++) b.box(shade(CREAM, 0.7), 2.5, 2.62, 0.12, { y: 0.7, z: -2 + i * 1.1 })
    b.taper(c, 2.6, 1.9, 1.3, 2.3, 0.6, { y: 0.7, z: -2.95 }).box(DARK, 2.1, 0.6, 0.3, { y: 0.9, z: -3.5 }).box(YELLOW, 1.1, 0.12, 0.25, { y: 2.98, z: 2.2 })
    b.box(shade(c, 0.8), 0.9, 0.04, 2.6, { y: 3.32, z: -0.4 })
  },
  ice(b, c) {
    b.taper(c, 2.3, 1, 5.3, 2.3, 5.3, { y: 0.45 }).box(CREAM, 2.3, 1.25, 3.7, { y: 1.45, z: -0.75 }).taper(GLASS, 2.2, 0.85, 1.3, 1.9, 0.8, { y: 1.45, z: 1.55 })
    b.taper(c, 2.34, 0.2, 4.6, 2, 4.2, { y: 2.7, z: -0.35 }).box(GLASS, 0.08, 0.75, 1.6, { x: 1.15, y: 1.6, z: -0.6 })
    for (let i = 0; i < 5; i++) b.box(i % 2 ? 0xffffff : 0x6fb7b0, 0.65, 0.06, 0.4, { x: 1.4, y: 2.42, z: -1.4 + i * 0.4, rz: -0.35 })
    // A giant cornet lying on the roof, pointing forwards.
    b.cone(0xd39a55, 0.55, 1.7, { y: 3.3, z: -0.1, rx: Math.PI / 2 }, 9).blob(0xfdf6e6, 0.68, { y: 3.4, z: -0.45 }).blob(0xf7cdd6, 0.5, { y: 3.55, z: -1 }).blob(0xfdf6e6, 0.3, { y: 3.62, z: -1.45 }).box(0x5a3b2a, 0.18, 0.18, 1.1, { x: 0.35, y: 3.85, z: -0.8, ry: 0.4 })
  },
  car(b, c) {
    b.taper(c, 2.1, 0.75, 3.9, 1.98, 3.7, { y: 0.35 }).taper(GLASS, 1.86, 0.55, 2.3, 1.45, 1.45, { y: 1.1, z: -0.25 }).taper(c, 1.5, 0.14, 1.5, 1.25, 1.2, { y: 1.64, z: -0.25 })
    b.box(shade(c, 0.85), 0.05, 0.03, 0.9, { x: 0.45, y: 1.1, z: 1.35 }).box(shade(c, 0.85), 0.05, 0.03, 0.9, { x: -0.45, y: 1.1, z: 1.35 })
    b.box(STEEL, 2, 0.2, 0.16, { y: 0.4, z: 1.97 }).box(STEEL, 2, 0.2, 0.16, { y: 0.4, z: -1.97 })
    b.box(0x8a6b4c, 0.95, 0.4, 0.62, { x: 0.05, y: 1.8, z: -0.3, ry: 0.15 }).box(0x5b6f86, 0.7, 0.3, 0.5, { x: -0.1, y: 2.2, z: -0.25, ry: -0.2 }) // luggage
  },
}
/** The other vehicles: oversized, and they sway too. */
export class TrafficModel {
  readonly root = new Group()
  private body = new Group()
  private wheels: Mesh[] = []
  private brakes: Mesh
  private spin = 0
  constructor(m: Mover) {
    const { length, width, axle } = KINDS[m.kind], b = new Batch(), head = new Batch(), tail = new Batch(), g = wheel(m.kind === 'car' ? 0.4 : 0.48, 0.34, STEEL)
    BODIES[m.kind](b, m.colour)
    for (const s of [-1, 1]) {
      head.box(0xffffff, 0.42, 0.24, 0.08, { x: s * (width / 2 - 0.36), y: 0.72, z: length / 2 + 0.02 })
      tail.box(0xffffff, 0.34, 0.2, 0.08, { x: s * (width / 2 - 0.3), y: 0.75, z: -length / 2 - 0.02 })
      for (const z of [-axle, axle]) { const w = new Mesh(g, paint); w.position.set(s * (width / 2 - 0.2), m.kind === 'car' ? 0.4 : 0.48, z); w.castShadow = true; this.wheels.push(w) }
    }
    this.brakes = tail.mesh(lamps.tail.clone(), false)
    this.body.add(solid(b), head.mesh(lamps.head, false), this.brakes)
    this.root.add(this.body, ...this.wheels)
  }
  update(m: Mover, dt: number) {
    this.root.position.set(m.x, 0, m.z); this.root.rotation.y = m.yaw
    this.body.rotation.z = -m.lean
    this.spin += m.v * dt / 0.48
    for (const w of this.wheels) w.rotation.x = this.spin
    ;(this.brakes.material as MeshBasicMaterial).color.set(m.v < 0.3 ? 0xff4a3a : 0x7a1d1a)
  }
}
