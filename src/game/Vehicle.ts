import { Quaternion, Vector3 } from 'three'

/**
 * The truck: a six degree-of-freedom rigid body on four sprung wheels, from Backcountry Run's buggy.
 * World axes: +x east, +z south, +y up. The truck's own axes: +z forward, +x to the driver's left.
 */
export const TUNING = {
  gravity: 9.81, restLength: 0.64, travel: 0.4, wheelRadius: 0.43, wheelX: 1.25, rearAxle: -2.2, frontAxle: 2.3,
  engineForce: 8000, brakeForce: 16000, drag: 32, rollingDrag: 0.013,
  lateralStiffness: 7.5, steerAngle: 0.9, grip: 1.08, turnScrub: 0.3, turnScrubMax: 1.8,
  skidSlip: 2.2, // sideways tyre speed (m/s) where cornering starts to mark the road
  // Footprint half sizes (m), restitution, share of the off-centre spin kept and its cap (rad/s), sliding friction.
  halfWidth: 1.5, halfLength: 3.75, hitBounce: 0.25, hitSpin: 0.5, hitSpinMax: 5, hitFriction: 0.12,
  /** Lampposts give way above this speed (m/s); below it they wobble and stop the truck. */
  breakSpeed: 4,
}
interface Load { mass: number; pitch: number; yaw: number; roll: number; spring: number; damping: number; rollCenter: number; height: number; sway: number }
// height: how far up the leaning load reaches (m). sway: the body is drawn, and hits lampposts, leaning this many times
// further than the suspension really rolls. Settings in between are blended by the number of boxes.
const EMPTY: Load = { mass: 1500, pitch: 7000, yaw: 8200, roll: 1500, spring: 17000, damping: 1300, rollCenter: 0.8, height: 2, sway: 2 }
const FULL: Load = { mass: 1900, pitch: 8500, yaw: 9500, roll: 2900, spring: 19000, damping: 1100, rollCenter: 1, height: 3.8, sway: 3 }
export const CAPACITY = 5

export interface DriveInput { steer: number; throttle: number; brake: number; handbrake: number }
/** A lamppost. `down` once it has been flattened; `wobble` is the speed of the last gentle knock, for drawing. */
export interface Post { x: number; z: number; r: number; dx: number; dz: number; down: boolean; wobble: number }
/** A solid edge: a capsule from (x0, z0) to (x1, z1) with radius r. Buildings and other vehicles are made of these. */
export interface Wall { x0: number; z0: number; x1: number; z1: number; r: number }
export interface Ground {
  heightAt(x: number, z: number): number
  postsNear(x: number, z: number): Post[]
  wallsNear(x: number, z: number): Wall[]
}
export interface Wheel { mount: Vector3; length: number; compression: number; grounded: boolean; point: Vector3; load: number; skid: number }
/** What happened in the last step. wall and post: closing speed (m/s). felled: lampposts knocked down. */
export interface VehicleEvents { wall: number; post: number; bump: number; felled: Post[] }

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Closest points between 2D segments p1-p2 and q1-q2 (x, z pairs): [on p, on q]. */
function closestOnSegments(p1x: number, p1z: number, p2x: number, p2z: number, q1x: number, q1z: number, q2x: number, q2z: number) {
  const d1x = p2x - p1x, d1z = p2z - p1z, d2x = q2x - q1x, d2z = q2z - q1z, rx = p1x - q1x, rz = p1z - q1z
  const a = d1x * d1x + d1z * d1z, e = d2x * d2x + d2z * d2z, b = d1x * d2x + d1z * d2z, c = d1x * rx + d1z * rz, f = d2x * rx + d2z * rz
  const denom = a * e - b * b
  // A round thing is a segment with no length: the nearest point to it can be anywhere along the other one.
  let s = denom > 1e-9 ? clamp((b * f - c * e) / denom, 0, 1) : e < 1e-9 && a > 1e-9 ? clamp(-c / a, 0, 1) : 0, t = e > 1e-9 ? (b * s + f) / e : 0
  if (t < 0) { t = 0; s = a > 1e-9 ? clamp(-c / a, 0, 1) : 0 } else if (t > 1) { t = 1; s = a > 1e-9 ? clamp((b - c) / a, 0, 1) : 0 }
  return [[p1x + d1x * s, p1z + d1z * s], [q1x + d2x * t, q1z + d2z * t]] as const
}
const cross = (a: Vector3, b: Vector3) => new Vector3().crossVectors(a, b)
const UP = new Vector3(0, 1, 0), FORWARD = new Vector3(0, 0, 1), LEFT = new Vector3(1, 0, 0)
/** Chassis and load corners that hold a toppling truck off the ground. */
const BODY_POINTS = [-0.3, 2.2].flatMap(y => [-1.4, 1.4].flatMap(x => [-3.4, 3.4].map(z => new Vector3(x, y, z))))

export class Vehicle {
  position = new Vector3(0, 0.92, 0)
  rotation = new Quaternion()
  velocity = new Vector3()
  angularVelocity = new Vector3()
  previousPosition = this.position.clone()
  previousRotation = this.rotation.clone()
  wheels: Wheel[] = [TUNING.rearAxle, TUNING.frontAxle].flatMap(z => [-1, 1].map(x => ({
    mount: new Vector3(x * TUNING.wheelX, -0.04, z), length: TUNING.restLength, compression: 0, grounded: false,
    point: new Vector3(), load: 0, skid: 0,
  })))
  events: VehicleEvents = { wall: 0, post: 0, bump: 0, felled: [] }
  grounded = 0
  /** Front wheel angle (rad), positive to the driver's right. */
  steerAngle = 0
  braking = false
  reversing = false
  load: Load = { ...EMPTY }
  boxes = 0
  private reverseTime = 0
  private force = new Vector3()
  private torque = new Vector3()

  get forward() { return FORWARD.clone().applyQuaternion(this.rotation) }
  get up() { return UP.clone().applyQuaternion(this.rotation) }
  /** Heading on the map: atan2(x, z) of the forward direction. */
  get yaw() { const f = this.forward; return Math.atan2(f.x, f.z) }
  get speed() { return Math.hypot(this.velocity.x, this.velocity.z) }
  get signedSpeed() { return this.velocity.dot(this.forward) }
  get skid() { return this.wheels.reduce((v, w) => Math.max(v, w.skid), 0) }
  /** Real suspension roll (rad), positive when leaning to the driver's left. */
  get roll() { return -Math.asin(clamp(LEFT.clone().applyQuaternion(this.rotation).y, -1, 1)) }
  /** The exaggerated lean that is drawn and that hits lampposts (rad). */
  get lean() { return this.roll * this.load.sway }
  /** How far the load hangs out over the side it leans to (m), positive to the left. */
  get overhang() { return this.load.height * Math.sin(this.lean) }

  setBoxes(n: number) {
    this.boxes = n
    for (const k of Object.keys(EMPTY) as (keyof Load)[]) this.load[k] = lerp(EMPTY[k], FULL[k], n / CAPACITY)
  }
  reset(x: number, z: number, yaw: number) {
    this.position.set(x, 0.92, z)
    this.rotation.setFromAxisAngle(UP, yaw)
    this.velocity.setScalar(0); this.angularVelocity.setScalar(0)
    this.previousPosition.copy(this.position); this.previousRotation.copy(this.rotation)
    this.reverseTime = 0
    for (const w of this.wheels) { w.length = TUNING.restLength; w.compression = 0; w.grounded = false; w.skid = 0 }
  }
  interpolated(alpha: number) {
    return { position: this.previousPosition.clone().lerp(this.position, alpha), rotation: this.previousRotation.clone().slerp(this.rotation, alpha) }
  }

  private apply(force: Vector3, offset: Vector3) { this.force.add(force); this.torque.add(cross(offset, force)) }
  private pointVelocity(offset: Vector3) { return this.velocity.clone().add(cross(this.angularVelocity, offset)) }
  private inverseInertia(v: Vector3) {
    const local = v.clone().applyQuaternion(this.rotation.clone().invert())
    local.x /= this.load.pitch; local.y /= this.load.yaw; local.z /= this.load.roll
    return local.applyQuaternion(this.rotation)
  }

  step(dt: number, input: DriveInput, world: Ground) {
    const { mass, spring, damping, rollCenter } = this.load
    this.previousPosition.copy(this.position); this.previousRotation.copy(this.rotation)
    this.events = { wall: 0, post: 0, bump: 0, felled: [] }
    this.force.set(0, -mass * TUNING.gravity, 0); this.torque.setScalar(0)
    const forward = this.forward, up = this.up, speed = this.velocity.dot(forward)
    this.steerAngle = input.steer * TUNING.steerAngle / (1 + Math.abs(speed) * 0.026)
    if (input.brake && speed < 0.65 && !input.throttle) this.reverseTime += dt
    else if (!input.brake || input.throttle) this.reverseTime = 0
    this.reversing = this.reverseTime > 0.25
    this.braking = !!input.brake && !this.reversing || !!input.handbrake
    this.grounded = 0
    for (const w of this.wheels) {
      const offset = w.mount.clone().applyQuaternion(this.rotation), mount = this.position.clone().add(offset)
      const ground = world.heightAt(mount.x, mount.z), separation = mount.y - ground
      w.length = clamp(separation - TUNING.wheelRadius, TUNING.restLength - TUNING.travel, TUNING.restLength + 0.13)
      w.compression = TUNING.restLength - w.length
      w.grounded = up.y > 0.15 && separation <= TUNING.restLength + TUNING.wheelRadius && separation > -0.2
      w.point.set(mount.x, ground, mount.z)
      w.load = w.skid = 0
      if (!w.grounded) continue
      this.grounded++
      const vn = this.pointVelocity(offset).y, stop = Math.max(0, w.compression - TUNING.travel * 0.8)
      w.load = Math.min(22000, Math.max(0, spring * Math.max(0, w.compression) - damping * vn) + stop * stop * 350000)
      if (stop > 0.02) this.events.bump = Math.max(this.events.bump, -vn)
    }
    this.wheels.forEach((w, i) => {
      if (!w.grounded) return
      const front = i > 1
      this.apply(UP.clone().multiplyScalar(w.load), w.mount.clone().applyQuaternion(this.rotation))
      const turn = front ? this.steerAngle : 0
      const tangent = forward.clone().multiplyScalar(Math.cos(turn)).addScaledVector(LEFT.clone().applyQuaternion(this.rotation), -Math.sin(turn))
      tangent.y = 0; tangent.normalize()
      const side = cross(UP, tangent), offset = w.point.clone().sub(this.position)
      const velocity = this.pointVelocity(offset), longitudinal = velocity.dot(tangent), lateral = velocity.dot(side)
      let drive = input.throttle * TUNING.engineForce / 4
      if (this.reversing) drive -= TUNING.engineForce * 0.55 * Math.max(0, 1 + Math.min(0, speed) / 6) / 4
      const braking = (input.brake && !this.reversing ? 1 : 0) + (front ? 0 : input.handbrake * 1.5)
      drive -= Math.sign(longitudinal) * Math.min(Math.abs(longitudinal) * mass / (4 * dt), braking * TUNING.brakeForce / 4)
      drive -= longitudinal * TUNING.rollingDrag * mass * TUNING.gravity / 20
      let push = -lateral * mass / 4 * TUNING.lateralStiffness
      const grip = w.load * TUNING.grip * (!front && input.handbrake ? 0.32 : 1), wanted = Math.hypot(drive, push)
      const slipping = wanted > grip
      if (slipping) { drive *= grip / wanted; push *= grip / wanted }
      w.skid = Math.max(slipping ? clamp((Math.abs(lateral) - TUNING.skidSlip) / 2, 0, 1) : 0,
        slipping && braking > 0 && Math.abs(longitudinal) > 4 ? 1 : 0, !front && input.handbrake && Math.abs(longitudinal) > 2 ? 1 : 0)
      const arm = offset.clone()
      arm.y = Math.max(arm.y, -rollCenter)
      this.apply(tangent.multiplyScalar(drive).addScaledVector(side, push), arm)
    })
    this.force.addScaledVector(this.velocity, -TUNING.drag * this.velocity.length())
    if (this.grounded) { // a hard turn drags the tyres: shed speed in proportion to the turn
      const flat = this.velocity.clone(); flat.y = 0
      this.force.addScaledVector(flat, -TUNING.turnScrub * Math.min(Math.abs(this.angularVelocity.y), TUNING.turnScrubMax) * mass)
    }
    for (const point of BODY_POINTS) {
      const offset = point.clone().applyQuaternion(this.rotation), p = this.position.clone().add(offset)
      const depth = world.heightAt(p.x, p.z) + 0.055 - p.y
      if (depth > 0) this.apply(UP.clone().multiplyScalar(clamp(depth * 85000 - this.pointVelocity(offset).y * 4500, 0, 45000)), offset)
    }
    this.velocity.addScaledVector(this.force, dt / mass)
    this.angularVelocity.add(this.inverseInertia(this.torque).multiplyScalar(dt))
    this.angularVelocity.multiplyScalar(Math.exp(-(this.grounded ? 1.1 : 0.3) * dt))
    const spin = new Quaternion(this.angularVelocity.x, this.angularVelocity.y, this.angularVelocity.z, 0).multiply(this.rotation)
    this.rotation.set(this.rotation.x + spin.x * dt / 2, this.rotation.y + spin.y * dt / 2,
      this.rotation.z + spin.z * dt / 2, this.rotation.w + spin.w * dt / 2).normalize()
    this.position.addScaledVector(this.velocity, dt)
    this.collide(world)
  }

  /**
   * Lampposts are cylinders against the truck's box, which is wider on the side it leans to. Buildings and vehicles are
   * capsules against the truck's own capsule. Overlaps are pushed out along the contact normal, then an impulse removes
   * the closing speed and turns the truck when it is off-centre. A step moves about 0.12 m, so nothing tunnels through.
   */
  private collide(world: Ground) {
    const f = this.forward, len = Math.hypot(f.x, f.z)
    if (len < 0.2) return
    const fx = f.x / len, fz = f.z / len, lx = fz, lz = -fx, { halfWidth: hw, halfLength: hl } = TUNING, over = this.overhang
    const left = hw + Math.max(0, over), right = -hw + Math.min(0, over)
    for (const c of world.postsNear(this.position.x, this.position.z)) {
      if (c.down) continue
      const dx = c.x - this.position.x, dz = c.z - this.position.z, across = dx * lx + dz * lz, along = dx * fx + dz * fz
      let cx = clamp(across, right, left), cz = clamp(along, -hl, hl), nx = across - cx, nz = along - cz, depth: number
      const dist = Math.hypot(nx, nz)
      if (dist >= c.r) continue
      if (dist > 1e-5) { nx /= dist; nz /= dist; depth = c.r - dist }
      else { // the post is inside the box: leave by the nearest face
        const ex = Math.min(left - across, across - right), ez = hl - Math.abs(along)
        if (ex < ez) { nx = left - across < across - right ? 1 : -1; nz = 0; cx = nx > 0 ? left : right; depth = c.r + ex }
        else { nx = 0; nz = Math.sign(along) || 1; cz = nz * hl; depth = c.r + ez }
      }
      if (this.speed > TUNING.breakSpeed) { // it falls, and the truck ploughs on: slower after a square hit than after a clip
        c.down = true; c.dx = this.velocity.x / this.speed; c.dz = this.velocity.z / this.speed
        this.events.felled.push(c); this.events.post = Math.max(this.events.post, this.speed)
        this.velocity.multiplyScalar(1 - 0.4 * Math.abs(nz) - 0.12 * Math.abs(nx))
        this.angularVelocity.y += clamp(cx * nz * 0.35, -0.6, 0.6)
        continue
      }
      const before = this.events.post
      this.impact(new Vector3(-(nx * lx + nz * fx), 0, -(nx * lz + nz * fz)), new Vector3(cx * lx + cz * fx, 0, cx * lz + cz * fz), depth, 'post')
      if (this.events.post > before) { c.wobble = this.events.post; c.dx = nx * lx + nz * fx; c.dz = nx * lz + nz * fz }
    }
    const reach = hl - hw // half the length of the truck's own capsule
    for (const w of world.wallsNear(this.position.x, this.position.z)) {
      const px = this.position.x, pz = this.position.z, ax = px - fx * reach, az = pz - fz * reach, bx = px + fx * reach, bz = pz + fz * reach
      const [ca, cw] = closestOnSegments(ax, az, bx, bz, w.x0, w.z0, w.x1, w.z1)
      let nx = ca[0] - cw[0], nz = ca[1] - cw[1], depth: number
      const dist = Math.hypot(nx, nz)
      if (dist >= hw + w.r) continue
      if (dist > 1e-5) { nx /= dist; nz /= dist; depth = hw + w.r - dist }
      else { // the centre line crosses the wall: leave by the side the truck's centre is on
        const dx = w.x1 - w.x0, dz = w.z1 - w.z0, l = Math.hypot(dx, dz) || 1, s = Math.sign((px - w.x0) * -dz + (pz - w.z0) * dx) || 1
        nx = -dz / l * s; nz = dx / l * s
        depth = hw + w.r - Math.min((ax - w.x0) * nx + (az - w.z0) * nz, (bx - w.x0) * nx + (bz - w.z0) * nz)
      }
      this.impact(new Vector3(nx, 0, nz), new Vector3(ca[0] - nx * hw - px, 0, ca[1] - nz * hw - pz), depth, 'wall')
    }
  }

  private impact(n: Vector3, offset: Vector3, depth: number, event: 'wall' | 'post') {
    this.position.addScaledVector(n, depth)
    const relative = this.pointVelocity(offset), vn = relative.dot(n)
    if (vn >= 0) return
    const arm = cross(offset, n), k = 1 / this.load.mass + cross(this.inverseInertia(arm), offset).dot(n)
    const j = -(1 + (vn < -2 ? TUNING.hitBounce : 0)) * vn / k
    const slide = relative.addScaledVector(n, -vn); slide.y = 0
    const sliding = slide.length(), impulse = n.clone().multiplyScalar(j)
    if (sliding > 1e-3) impulse.addScaledVector(slide, -Math.min(TUNING.hitFriction * j, sliding * this.load.mass * 0.5) / sliding)
    this.velocity.addScaledVector(impulse, 1 / this.load.mass)
    this.angularVelocity.add(this.inverseInertia(cross(offset, impulse)).multiplyScalar(TUNING.hitSpin))
    this.angularVelocity.y = clamp(this.angularVelocity.y, -TUNING.hitSpinMax, TUNING.hitSpinMax)
    this.events[event] = Math.max(this.events[event], -vn)
  }
}
