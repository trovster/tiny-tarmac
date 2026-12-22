import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { Batch, snowy } from '../town/Shapes'
import { KERB_HEIGHT } from '../town/Town'
import type { Post, Vehicle } from './Vehicle'

const m4 = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), axis = new Vector3()

/** Ring buffer of tyre marks: the oldest are overwritten. */
const MARKS = 1400
export class SkidMarks {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>
  private positions = new Float32Array(MARKS * 12)
  private next = 0
  private trails = new Map<number, { x: number; z: number; sx: number; sz: number }>()
  constructor() {
    const g = new BufferGeometry(), index: number[] = []
    for (let i = 0; i < MARKS; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    g.setIndex(index); g.setAttribute('position', new BufferAttribute(this.positions, 3))
    this.mesh = new Mesh(g, new MeshBasicMaterial({ color: 0x17171c, transparent: true, opacity: 0.62, depthWrite: false, side: DoubleSide }))
    this.mesh.frustumCulled = false
  }
  update(v: Vehicle) {
    v.wheels.forEach((w, key) => {
      if (!w.grounded || w.skid < 0.2) { this.trails.delete(key); return }
      const { x, z } = w.point, y = w.point.y + 0.024, last = this.trails.get(key)
      if (!last) { this.trails.set(key, { x, z, sx: 0, sz: 0 }); return }
      const dx = x - last.x, dz = z - last.z, d = Math.hypot(dx, dz)
      if (d < 0.3) return
      const sx = -dz / d * 0.19, sz = dx / d * 0.19, px = last.sx || sx, pz = last.sz || sz
      if (d < 3) {
        this.positions.set([last.x - px, y, last.z - pz, last.x + px, y, last.z + pz, x + sx, y, z + sz, x - sx, y, z - sz], this.next * 12)
        this.next = (this.next + 1) % MARKS
        this.mesh.geometry.attributes.position.needsUpdate = true
      }
      this.trails.set(key, { x, z, sx, sz })
    })
  }
  clear() { this.positions.fill(0); this.trails.clear(); this.mesh.geometry.attributes.position.needsUpdate = true }
}

/** Chunky round puffs: tyre smoke, dust and sparks. */
const PUFFS = 120
export class Puffs {
  readonly mesh = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshLambertMaterial({ flatShading: true, emissive: 0xffffff, emissiveIntensity: 0.12 }), PUFFS)
  private list = Array.from({ length: PUFFS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 9, life: 1, size: 0, fall: 0 }))
  private next = 0
  private colour = new Color()
  constructor() { this.mesh.frustumCulled = false; this.mesh.castShadow = true; for (let i = 0; i < PUFFS; i++) this.mesh.setColorAt(i, this.colour.set(0xffffff)); this.update(0) }
  add(x: number, y: number, z: number, colour: number, size: number, life: number, vx = 0, vy = 0.6, vz = 0, fall = 0) {
    const i = this.next; this.next = (i + 1) % PUFFS
    Object.assign(this.list[i], { x, y, z, vx, vy, vz, age: 0, life, size, fall })
    this.mesh.setColorAt(i, this.colour.set(colour)); this.mesh.instanceColor!.needsUpdate = true
  }
  burst(x: number, y: number, z: number, colours: number[], n: number, size: number, speed: number, fall = 9) {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.8); this.add(x, y, z, colours[i % colours.length], size * (0.5 + Math.random()), 0.45 + Math.random() * 0.45, Math.cos(a) * v, 1 + Math.random() * speed * 0.7, Math.sin(a) * v, fall) }
  }
  update(dt: number) {
    this.list.forEach((o, i) => {
      o.age += dt
      const t = o.age / o.life
      if (t < 1) {
        o.x += o.vx * dt; o.y = Math.max(0.05, o.y + o.vy * dt); o.z += o.vz * dt; o.vy -= o.fall * dt
        if (!o.fall) { o.vx *= 1 - 2 * dt; o.vz *= 1 - 2 * dt }
      }
      const r = t < 1 ? o.size * (o.fall ? 1 - t * 0.7 : Math.sin(Math.PI * Math.min(1, t * 0.82 + 0.18))) : 0
      this.mesh.setMatrixAt(i, m4.compose(p.set(o.x, o.y, o.z), q.identity(), s.setScalar(r)))
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

/** A picture made from a brightness (0 to 1) for each point (0 to 1 across and down), added to whatever it is drawn over. */
function glow(w: number, h: number, colour: number, level: (u: number, v: number) => number) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, image = ctx.createImageData(w, h)
  canvas.width = w; canvas.height = h
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = level((x + 0.5) / w, (y + 0.5) / h) * 255; image.data.set([v, v, v, 255], (y * w + x) * 4) }
  ctx.putImageData(image, 0, 0)
  return new MeshBasicMaterial({ map: new CanvasTexture(canvas), color: colour, transparent: true, blending: AdditiveBlending, depthWrite: false })
}

/** Every lamppost: they wobble when nudged, and topple when hit hard. */
export class Lampposts {
  readonly root = new Group()
  private posts: Post[]
  private poles: InstancedMesh
  private heads: InstancedMesh
  private pools: InstancedMesh
  private state: { tilt: number; speed: number; yaw: number }[]
  private lit = 0
  constructor(posts: Post[]) {
    this.posts = posts
    const b = new Batch(), h = new Batch() // the arm reaches out over the road, along +z
    b.cylinder(0x3b4048, 0.24, 0.5, {}, 8).cylinder(0x4a515c, 0.12, 4.9, { y: 0.4 }, 8, 0.09).box(0x4a515c, 0.12, 0.12, 1.5, { y: 5.2, z: 0.62 }).taper(0x3b4048, 0.62, 0.24, 1.05, 0.4, 0.8, { y: 5.22, z: 1.5 })
    for (let i = 0; i < 3; i++) b.cylinder(i % 2 ? 0xe9e2d2 : 0x3b4048, 0.145, 0.32, { y: 0.55 + i * 0.32 }, 8)
    h.box(0xffffff, 0.5, 0.1, 0.9, { y: 5.12, z: 1.5 })
    this.poles = new InstancedMesh(b.geometry(), snowy(), posts.length)
    this.heads = new InstancedMesh(h.geometry(), new MeshBasicMaterial({ color: 0xd9d4c8 }), posts.length)
    this.pools = new InstancedMesh(new PlaneGeometry(17, 17).rotateX(-Math.PI / 2), glow(128, 128, 0xffa03c, (u, v) => 0.8 * Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.5) * 2) ** 1.8), posts.length)
    this.poles.castShadow = true
    for (const m of [this.poles, this.heads, this.pools]) m.frustumCulled = false
    // Face the road: each post stands 4 m from the middle of its tile.
    this.state = posts.map(o => ({ tilt: 0, speed: 0, yaw: Math.atan2(Math.round(o.x / 10) * 10 - o.x, Math.round(o.z / 10) * 10 - o.z) }))
    this.root.add(this.poles, this.heads, this.pools)
    this.update(0, true)
  }
  /** glow: 0 by day, 1 at night. */
  mood(glow: number) {
    this.lit = glow; this.pools.visible = glow > 0
    ;(this.heads.material as MeshBasicMaterial).color.set(glow ? 0xffe3a6 : 0xd9d4c8);(this.pools.material as MeshBasicMaterial).opacity = glow ** 2 // snow is bright already
    this.update(0, true)
  }
  update(dt: number, all = false) {
    let changed = all
    this.posts.forEach((o, i) => {
      const t = this.state[i]
      if (o.wobble) { t.speed += Math.min(3, o.wobble); o.wobble = 0 }
      if (!all && !o.down && !t.tilt && !t.speed) return
      if (o.down) { // over it goes, with one bounce
        if (t.tilt < 1.5 || t.speed < 0) {
          t.speed += (5 + 16 * Math.sin(Math.min(1.5, t.tilt))) * dt; t.tilt += t.speed * dt
          if (t.tilt > 1.5) { t.tilt = 1.5; t.speed = t.speed > 2 ? -t.speed * 0.28 : 0 }
        }
      } else {
        t.speed += (-t.tilt * 260 - t.speed * 3.2) * dt; t.tilt += t.speed * dt
        if (Math.abs(t.tilt) + Math.abs(t.speed) < 0.004) t.tilt = t.speed = 0
      }
      changed = true
      q.setFromAxisAngle(axis.set(0, 1, 0), t.yaw)
      const lean = new Quaternion().setFromAxisAngle(axis.set(o.dz, 0, -o.dx).normalize(), o.dx || o.dz ? t.tilt : 0)
      m4.compose(p.set(o.x, KERB_HEIGHT, o.z), lean.multiply(q), s.setScalar(1))
      this.poles.setMatrixAt(i, m4); this.heads.setMatrixAt(i, o.down ? m4.clone().scale(s.setScalar(0)) : m4)
      m4.compose(p.set(o.x + Math.sin(t.yaw) * 1.7, KERB_HEIGHT + 0.03, o.z + Math.cos(t.yaw) * 1.7), q.identity(), s.setScalar(o.down || !this.lit ? 0 : 1))
      this.pools.setMatrixAt(i, m4)
    })
    if (changed) for (const m of [this.poles, this.heads, this.pools]) m.instanceMatrix.needsUpdate = true
  }
}

/** A fan of light on the road ahead of the truck. */
export function headlights() {
  const beam = (x: number, far: number) => { const spread = 0.05 + far * 0.2, across = Math.abs(x) / spread; return Math.exp(-across * across) }
  const material = glow(128, 256, 0xffdf9e, (u, v) => { const far = 1 - v; return Math.min(1, 0.42 * (beam(u - 0.44 + far * 0.08, far) + beam(u - 0.56 - far * 0.08, far)) * (1 - far) ** 1.5 * Math.min(1, far * 8)) })
  const m = new Mesh(new PlaneGeometry(17, 18).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.14, 12.6), material)
  return m
}
