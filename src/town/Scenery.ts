import { CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import type { Material } from 'three'
import { at, centre, COLS, DEPOT, DIRS, exits, KERB, KERB_HEIGHT, open, ROWS, SQUARE, straights, TILE, tiles, TREE } from './Town'
import type { Tile } from './Town'
import { Batch, flat, Grid, seeded, shade, snowy } from './Shapes'
import type { Colour } from './Shapes'

export const YELLOW = 0xffbe3d, INK = 0x24262c
const TARMAC = 0x4b4c57, PAVING = 0xa39a90, KERBSTONE = 0xc4bbae, PAINT = 0xd8d2c4, GRASS = 0x87964f, HEDGE = 0x5f7440
const ROOFS = [0x8a6d60, 0x7a6158, 0x6d6670, 0x5d6472, 0x8f7c68, 0x6b6064], WALLS = [0xe6d9c0, 0xd8c3a0, 0xcdbfb2, 0xb9886a, 0xdccfc4]
const FELT = [0x6b6d75, 0x7b766f, 0x8c8478, 0x5f6670], AWNINGS = [0x3f8f86, 0x4b6fa5, 0xc98a3c, 0x7a6aa8, 0x5b8f52]
/** Height of the depot's loading dock (m). */
export const DOCK = 0.9
const OUT = 4 // tiles of countryside drawn round the edge

type Pick = <T>(list: readonly T[]) => T
interface Kit { solid: Grid; leaves: Grid; glass: Grid; rand: () => number; pick: Pick }

/** Everything that stands still. Colours are neutral: the shift's light sets the mood. */
export class Scenery {
  readonly root = new Group()
  private leafMaterial = snowy()
  private glassMaterial = new MeshLambertMaterial({ vertexColors: true })

  constructor() {
    const rand = seeded(4711), pick: Pick = list => list[Math.floor(rand() * list.length)]
    const ground = new Grid(), kit: Kit = { solid: new Grid(), leaves: new Grid(), glass: new Grid(), rand, pick }
    for (const t of tiles) at(...t) === '.' ? street(ground, t, rand) : at(...t) === 'o' ? square(ground, t, rand) : yard(ground, t)
    depot(ground, kit)
    for (const s of SQUARE) s.kind === 'clock' ? clock(kit, s.x, s.z) : stall(kit, s.x, s.z)
    park(ground, kit)
    lots(ground, kit)
    countryside(ground, kit)
    this.root.add(...ground.meshes(snowy(), false), ...kit.solid.meshes(snowy()), ...kit.leaves.meshes(this.leafMaterial), ...kit.glass.meshes(this.glassMaterial, false))
    this.words()
  }
  /** leaves: tint for every tree. glow: how brightly the windows are lit, 0 to 1. */
  mood(leaves: number, glow: number) {
    this.leafMaterial.color.set(leaves).multiplyScalar(1 + glow * 1.2)
    this.glassMaterial.color.set(glow ? 0x6b5a48 : 0xffffff)
    this.glassMaterial.emissive.set(0xffb04a).multiplyScalar(glow)
  }
  /** Lettering on the road, once the font has loaded. */
  private words() {
    void document.fonts.load('italic 900 100px Barlow').then(() => {
      const bay = centre(DEPOT)
      this.root.add(words('DEPOT', '#ffbe3d', 6.4, bay.x, bay.z + 3.65, 0), words('MIND THE LAMPPOST', '#d8d2c4', 9.4, 100, 101.9, 0), words('SLOW', '#d8d2c4', 2.6, 81.8, 111, Math.PI / 2), words('SLOW', '#d8d2c4', 2.6, 8.2, 60, -Math.PI / 2), words('SLOW', '#d8d2c4', 2.6, 140, 38.2, Math.PI))
    })
  }
}

/** Worn painted lettering that lies on the ground. */
export function words(text: string, colour: string, width: number, x: number, z: number, ry: number, y = 0.02) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, font = 'italic 900 150px Barlow, sans-serif'
  ctx.font = font
  canvas.width = Math.ceil(ctx.measureText(text).width) + 30; canvas.height = 150
  ctx.font = font; ctx.fillStyle = colour; ctx.textBaseline = 'middle'; ctx.fillText(text, 15, 80)
  ctx.globalCompositeOperation = 'destination-out'
  const rand = seeded(text.length * 97 + 5)
  for (let i = 0; i < canvas.width / 5; i++) ctx.fillRect(rand() * canvas.width, rand() * 150, 3 + rand() * 16, 2 + rand() * 4)
  const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace; map.anisotropy = 4
  const m = new Mesh(new PlaneGeometry(width, width * canvas.height / canvas.width).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map, transparent: true, depthWrite: false, opacity: 0.85 }))
  m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true
  return m
}

/** Patched tarmac, kerbs, pavements and road markings for one tile. */
function street(g: Grid, t: Tile, rand: () => number) {
  const c = centre(t), b = g.at(c.x, c.z), h = TILE / 2, ways = exits(t), side = (TILE - 2 * KERB) / 2, y = KERB_HEIGHT
  const straight = ways.length === 2 && (ways[0] + ways[1]) % 2 === 0, eastWest = ways[0] === 0 && ways.length === 2
  b.quad(shade(TARMAC, 0.97 + rand() * 0.06), TILE, TILE, 0, 0)
  for (let i = 0; i < 9; i++) { // repairs, laid along the road
    const l = 1.2 + rand() * 4.5, w = 0.5 + rand() * 1.8, along = straight ? eastWest : rand() < 0.5
    const x = (rand() - 0.5) * (TILE - (along ? l : w)), z = (rand() - 0.5) * (TILE - (along ? w : l))
    b.quad(shade(TARMAC, 0.82 + rand() * 0.34), along ? l : w, along ? w : l, x, z, 0.003 + i * 0.0008)
  }
  if (straight) for (const lane of [-2.55, -1.0, 1.0, 2.55]) for (let i = 0; i < 2; i++) { // old tyre streaks
    const l = 2 + rand() * 6, a = (rand() - 0.5) * (TILE - l), o = lane + (rand() - 0.5) * 0.3
    b.quad(shade(TARMAC, 0.72), eastWest ? l : 0.14, eastWest ? 0.14 : l, eastWest ? a : o, eastWest ? o : a, 0.011)
  }
  if (rand() < 0.35) { const x = (rand() - 0.5) * 4, z = (rand() - 0.5) * 4; b.disc(shade(TARMAC, 0.6), 0.48, x, z, 0.012).disc(shade(TARMAC, 1.25), 0.38, x, z, 0.0125).disc(shade(TARMAC, 0.75), 0.3, x, z, 0.013) }

  // Pavement along each closed side, then each corner.
  DIRS.forEach(([dx, dz], d) => {
    if (ways.includes(d)) return
    const across = dx !== 0, o = KERB + side / 2
    b.quad(shade(PAVING, 0.97 + rand() * 0.06), across ? side : 2 * KERB, across ? 2 * KERB : side, dx * o, dz * o, y)
    b.quad(KERBSTONE, across ? 0.22 : 2 * KERB, across ? 2 * KERB : 0.22, dx * (KERB + 0.11), dz * (KERB + 0.11), y + 0.004)
    for (let i = -3; i <= 3; i++) b.quad(shade(PAVING, 0.84), across ? side - 0.3 : 0.05, across ? 0.05 : side - 0.3, dx * (o + 0.13) + (across ? 0 : i), dz * (o + 0.13) + (across ? i : 0), y + 0.003)
    if (rand() < 0.4) b.quad(shade(TARMAC, 0.5), across ? 0.35 : 0.8, across ? 0.8 : 0.35, dx * (KERB - 0.22), dz * (KERB - 0.22), 0.014) // drain
  })
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const ex = open(t[0] + sx, t[1]), ez = open(t[0], t[1] + sz), o = KERB + side / 2
    const arc = (cx: number, cz: number, r: number, from: number, to: number, n = 7): [number, number][] =>
      Array.from({ length: n + 1 }, (_, i) => { const a = from + (to - from) * i / n; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r] })
    if (ex && ez) {
      if (open(t[0] + sx, t[1] + sz)) continue
      const a = Math.atan2(-sz, -sx), edge = arc(sx * h, sz * h, side, a - Math.PI / 4, a + Math.PI / 4), inner = arc(sx * h, sz * h, side - 0.22, a + Math.PI / 4, a - Math.PI / 4)
      b.poly(KERBSTONE, [...edge, [sx * h, sz * h]], { y }).poly(PAVING, [...inner, [sx * h, sz * h]], { y: y + 0.004 })
      continue
    }
    b.quad(PAVING, side, side, sx * o, sz * o, y)
    if (ex || ez) b.quad(KERBSTONE, ex ? side : 0.22, ex ? 0.22 : side, ex ? sx * o : sx * (KERB + 0.11), ex ? sz * (KERB + 0.11) : sz * o, y + 0.004)
    else { // outside of a bend: round it off
      const r = 2.6, k = KERB - r, a = Math.atan2(sz, sx), edge = arc(sx * k, sz * k, r, a - Math.PI / 4, a + Math.PI / 4), outer = arc(sx * k, sz * k, r + 0.22, a + Math.PI / 4, a - Math.PI / 4)
      const far = KERB + 0.24, ends: [number, number][] = [[sx * k, sz * far], [sx * far, sz * far], [sx * far, sz * k]] // wide enough to cover the straight kerbs
      b.poly(PAVING, [...edge, ...(sx === sz ? ends : ends.reverse())], { y: y + 0.006 }).poly(KERBSTONE, [...edge, ...outer], { y: y + 0.008 })
    }
  }

  const dash = (x: number, z: number, l: number, w: number, ew: boolean) => b.quad(shade(PAINT, 0.88 + rand() * 0.16), ew ? l : w, ew ? w : l, x, z, 0.016)
  const market = straight && ways.some(d => at(t[0] + DIRS[d][0], t[1] + DIRS[d][1]) === 'o')
  if (market) for (let i = -3; i <= 3; i++) dash(eastWest ? 0 : i, eastWest ? i : 0, 3, 0.5, eastWest) // zebra crossing
  else if (straight) for (const o of [-2.5, 2.5]) dash(eastWest ? o : 0, eastWest ? 0 : o, 2.4, 0.16, eastWest)
  else if (ways.length === 2) { // a bend: dashes round the inside corner
    const [[ax, az], [bx, bz]] = ways.map(d => DIRS[d]), kx = (ax + bx) * h, kz = (az + bz) * h
    for (const u of [0.18, 0.5, 0.82]) { const a = Math.atan2(-bz, -bx) + Math.atan2(Math.sin(Math.atan2(-az, -ax) - Math.atan2(-bz, -bx)), Math.cos(Math.atan2(-az, -ax) - Math.atan2(-bz, -bx))) * u; b.poly(PAINT, [[-0.08, -0.7], [0.08, -0.7], [0.08, 0.7], [-0.08, 0.7]], { x: kx + Math.cos(a) * h, y: 0.016, z: kz + Math.sin(a) * h, ry: -a }) }
  } else for (const d of ways) { // a junction: give way from the side road, or from north and south at a crossroads
    if (ways.length === 3 ? ways.includes((d + 2) % 4) : d % 2 === 0) continue
    const [dx, dz] = DIRS[d]
    for (const row of [0, 0.32]) for (let i = 0; i < 4; i++) { const o = 0.55 + i * 0.85; dash(dx * (h - 0.5 + row) + dz * -o, dz * (h - 0.5 + row) + dx * o, 0.5, 0.14, dz !== 0) }
  }
}

function square(g: Grid, t: Tile, rand: () => number) {
  const c = centre(t), b = g.at(c.x, c.z)
  b.quad(0x9c8b78, TILE, TILE, 0, 0)
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) b.quad(shade((i + j + t[0] * 4 + t[1] * 4) % 2 ? 0xc0ab90 : 0xad9880, 0.94 + rand() * 0.1), 2.4, 2.4, -3.75 + i * 2.5, -3.75 + j * 2.5, 0.004)
}
function yard(g: Grid, t: Tile) {
  const c = centre(t), b = g.at(c.x, c.z)
  b.quad(0x85827d, TILE, TILE, 0, 0)
  for (const o of [-2.5, 2.5]) b.quad(0x747170, 0.08, TILE, o, 0, 0.003).quad(0x747170, TILE, 0.08, 0, o, 0.003)
}
/** The painted bay, the loading dock and the warehouse behind it. */
function depot(g: Grid, { solid, glass }: Kit) {
  const c = centre(DEPOT), b = g.at(c.x, c.z)
  for (const s of [-1, 1]) {
    b.quad(YELLOW, 11.4, 0.28, 0, s * 2.7, 0.016).quad(YELLOW, 0.28, 5.4, s * 5.6, 0, 0.016)
    for (let i = 0; i < 8; i++) b.quad(PAINT, 0.35, 1.5, s * 12.6, -3.6 + i, 0.015, s * 0.8) // hatching at each end of the yard
  }
  // The warehouse stands back from the yard, so the boxes on its dock can be seen from above.
  const w = solid.at(c.x, c.z + TILE)
  w.box(0x8d8f98, 28.6, 3.9, 6.6, { z: 1.4 })
  for (let i = 0; i < 7; i++) { // saw-tooth roof with glass on the steep side
    const x = -12.2 + i * 4.07
    w.gable(i % 2 ? 0x767b88 : 0x6c7180, 0x8d8f98, 6.6, 1.5, 4.07, { x, y: 3.9, z: 1.4, ry: Math.PI / 2 })
    glass.at(c.x, c.z + TILE).box(0x9fc2cf, 1.9, 0.06, 5.4, { x: x - 1.04, y: 4.67, z: 1.4, rz: 0.636 })
  }
  w.box(0x77757a, 13, DOCK, 2.9, { z: -3.4 })
  for (let i = 0; i < 8; i++) w.box(i % 2 ? INK : YELLOW, 13 / 8, 0.3, 0.12, { x: -13 / 2 + (i + 0.5) * 13 / 8, y: DOCK - 0.28, z: -4.88 })
  for (const x of [-10.4, 10.4]) { w.box(0x5b6f86, 4.6, 0.12, 2.6, { x, y: 2.9, z: -3.1, rx: 0.12 }); for (const o of [-2.1, 2.1]) w.box(0x4d5f74, 0.14, 2.9, 0.14, { x: x + o, z: -4.2 }) } // canopies
}
function stall({ solid, pick }: Kit, x: number, z: number) {
  const b = solid.at(x, z), stripe = pick(AWNINGS)
  b.box(0x8a6a4a, 2.4, 0.9, 1.6)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0x5b4636, 0.1, 2.3, 0.1, { x: sx * 1.35, z: sz * 1.35 })
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) b.box(i % 2 ? 0xf1e8d6 : stripe, 0.52, 0.08, 1.62, { x: -1.3 + i * 0.52, y: 2.45, z: s * 0.76, rx: s * 0.32 })
  for (let i = 0; i < 7; i++) b.blob(pick([0xd0a04a, 0x8fa24d, 0xc77f45, 0xa65c7a]), 0.2, { x: -1 + i * 0.33, y: 1, z: -0.7 })
}
function clock({ solid, glass }: Kit, x: number, z: number) {
  const b = solid.at(x, z)
  b.cylinder(0x8d8478, 1.7, 0.35, {}, 8).cylinder(0x9d9384, 1.35, 0.35, { y: 0.35 }, 8).box(0xd8c9ab, 1.4, 5.2, 1.4, { y: 0.6 }).box(0x8f7d66, 1.7, 0.25, 1.7, { y: 5.8 })
  b.taper(0x5d6b74, 1.7, 1.7, 1.7, 0.1, 0.1, { y: 6.05 })
  for (let i = 0; i < 4; i++) glass.at(x, z).box(0xf4ecd8, 1, 1, 0.08, { x: Math.sin(i * Math.PI / 2) * 0.72, y: 4.4, z: Math.cos(i * Math.PI / 2) * 0.72, ry: i * Math.PI / 2 })
}

function tree({ solid, leaves, rand }: Kit, x: number, z: number, r = 1.6 + rand() * 0.9) {
  solid.at(x, z).cylinder(0x6b5140, 0.18, r * 1.3, {}, 6)
  const b = leaves.at(x, z), light = 0.74 + rand() * 0.16
  b.blob(shade(0xffffff, light * 0.66), r, { y: r * 1.5, sy: 0.75, ry: rand() * 6 })
  for (let i = 0, a = rand() * 6; i < 5; i++, a += 1.26 + rand() * 0.3) { // clumps round the crown, lighter towards the top
    const q = r * (0.42 + rand() * 0.16), high = rand()
    b.blob(shade(0xffffff, light * (0.8 + high * 0.24)), q, { x: Math.cos(a) * r * 0.62, y: r * (1.75 + high * 0.35), z: Math.sin(a) * r * 0.62, sy: 0.85, ry: rand() * 6, rx: rand() })
  }
  b.blob(shade(0xffffff, light * 1.12), r * 0.5, { x: -r * 0.1, y: r * 2.2, z: -r * 0.1, sy: 0.8, ry: rand() * 6 })
}
function park(g: Grid, kit: Kit) {
  const { solid, rand, pick } = kit, x0 = 145, x1 = 185, z0 = 75, z1 = 95, cx = 165, cz = 85
  for (let c = 15; c <= 18; c++) for (let r = 8; r <= 9; r++) g.at(c * TILE, r * TILE).quad(shade(GRASS, 0.94 + rand() * 0.1), TILE, TILE, 0, 0, KERB_HEIGHT)
  const b = g.at(cx, cz), y = KERB_HEIGHT + 0.01
  b.quad(0xbfa983, 38, 1.7, 0, 0, y).quad(0xbfa983, 1.7, 18.6, 0, 0, y).disc(0xbfa983, 4.4, 0, 0, y + 0.004, 18)
  b.poly(0xcbb893, [[-15.6, 3.4], [-9.5, 2.2], [-5.6, 4.6], [-7, 8.3], [-13, 8.6], [-16.8, 6.6]], { y: y + 0.004 }).poly(0x6fa3a8, [[-15, 3.9], [-9.6, 2.8], [-6.2, 4.9], [-7.4, 7.7], [-12.8, 8], [-16, 6.3]], { y: y + 0.008 })
  const s = solid.at(cx, cz)
  s.cylinder(0xe2d7c2, 2.7, 0.5, {}, 8).cone(0x5f7f86, 3.2, 1.5, { y: 3.3 }, 8).blob(0xe2d7c2, 0.25, { y: 4.9 })
  for (let i = 0; i < 8; i++) s.box(0xf0e8d8, 0.12, 2.9, 0.12, { x: Math.cos(i * Math.PI / 4) * 2.5, y: 0.4, z: Math.sin(i * Math.PI / 4) * 2.5 })
  for (const [x, z] of [[-6, 1.6], [6, -1.6], [11, 1.6]]) s.box(0x7d5d43, 1.7, 0.45, 0.5, { x, z }).box(0x7d5d43, 1.7, 0.45, 0.12, { x, y: 0.4, z: z + Math.sign(z) * 0.25 })
  for (let i = 0; i < 5; i++) s.blob(0xf2eee2, 0.2, { x: -13 + i * 1.5, y: 0.25, z: 5.2 + (i % 2) * 1.2, sx: 1.6 }) // ducks
  for (let x = x0 + 1; x < x1; x += 2) for (const z of [z0 + 0.6, z1 - 0.6]) if (Math.abs(x - cx) > 2) hedge(kit, x, z, 2, 0.8)
  for (let z = z0 + 1; z < z1; z += 2) for (const x of [x0 + 0.6, x1 - 0.6]) if (Math.abs(z - cz) > 2) hedge(kit, x, z, 0.8, 2)
  for (const [x, z] of [[-16, -6], [-11, -4.5], [-6, -7], [5, -6.5], [10.5, -4.6], [16, -6.2], [5.5, 5.6], [11.5, 6.4], [16.4, 4.4]]) tree(kit, cx + x, cz + z)
  for (let i = 0; i < 16; i++) { const x = 3 + rand() * 14, z = (rand() - 0.5) * 14; b.disc(pick([0xe8d9a0, 0xd9a6b8, 0xf0ead6]), 0.16, x, z, y + 0.012, 5) }
}
function hedge({ solid, rand }: Kit, x: number, z: number, w: number, d: number, h = 1) { solid.at(x, z).box(shade(HEDGE, 0.86 + rand() * 0.28), w, h * (0.9 + rand() * 0.2), d) }

/** Fills every built-up tile: long lots become terraces or shops, single ones houses with gardens. */
function lots(g: Grid, kit: Kit) {
  const { rand } = kit, used = new Set<string>(), key = (c: number, r: number) => `${c},${r}`
  const free = (c: number, r: number) => c >= 0 && r >= 0 && c < COLS && r < ROWS && at(c, r) === '#' && !used.has(key(c, r))
  const claim = (c: number, r: number, w: number, d: number) => { for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) used.add(key(c + i, r + j)) }
  claim(17, 14, 3, 1) // the depot
  claim(2, 2, 2, 2); church(g, kit, 25, 25)
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    g.at(c * TILE, r * TILE).quad(at(c, r) === '#' ? shade(PAVING, 0.9) : 0, at(c, r) === '#' ? TILE : 0.001, at(c, r) === '#' ? TILE : 0.001, 0, 0, at(c, r) === '#' ? KERB_HEIGHT : -1)
    if (!free(c, r)) continue
    let w = 1, d = 1
    const limit = rand() < 0.3 ? 1 : rand() < 0.6 ? 2 : 3
    while (w < limit && free(c + w, r)) w++
    if (w === 1) while (d < limit && free(c, r + d)) d++
    claim(c, r, w, d)
    const long = Math.max(w, d), x = (c + (w - 1) / 2) * TILE, z = (r + (d - 1) / 2) * TILE, turned = d > 1 || w === 1 && !open(c, r - 1) && !open(c, r + 1)
    const put = (grid: Grid) => { const b = grid.at(x, z); b.offset = { x, z, y: KERB_HEIGHT, ry: turned ? Math.PI / 2 : 0 }; return b }
    const kind = rand()
    if (long === 1 && kind < 0.55) cottage(kit, x, z)
    else if (kind < 0.62) terrace(put(kit.solid), put(kit.glass), kit, long * TILE - 1.2)
    else shops(put(kit.solid), put(kit.glass), kit, long * TILE - 1.4)
  }
}
/** Lays something flat on one side of a pitched roof. `down` runs from 0 at the ridge to 1 at the gutter. */
const onRoof = (b: Batch, colour: Colour, w: number, l: number, x: number, down: number, side: number, y: number, h: number, d: number, thick = 0.05) => {
  const pitch = Math.atan2(h, d / 2)
  b.box(colour, w, thick, l, { x, y: y + h * (1 - down), z: side * down * d / 2, rx: side * pitch })
}
function terrace(b: Batch, glass: Batch, { rand, pick }: Kit, length: number) {
  const n = Math.max(1, Math.round(length / 5.2)), w = length / n, d = 8, wall = pick(WALLS), tile = pick(ROOFS)
  for (let i = 0; i < n; i++) {
    const x = -length / 2 + w * (i + 0.5), top = 4.3 + (i % 2) * 0.18 + rand() * 0.15, h = 2.3, roof = shade(tile, 0.86 + rand() * 0.3), deep = d + 0.7
    b.box(rand() < 0.3 ? pick(WALLS) : shade(wall, 0.95 + rand() * 0.1), w, top, d, { x })
    b.gable(roof, wall, w, h, deep, { x, y: top })
    for (const s of [-1, 1]) {
      for (const v of [0.24, 0.46, 0.68, 0.9]) onRoof(b, shade(roof, 0.8), w, 0.07, x, v, s, top, h, deep, 0.03)
      if (rand() < 0.45) { const v = 0.35 + rand() * 0.25, u = x + (rand() - 0.5) * w * 0.4; onRoof(b, 0xd9d4c8, 1.1, 1.4, u, v, s, top, h, deep, 0.09); onRoof(glass, 0x5f8a9c, 0.86, 1.16, u, v, s, top, h, deep, 0.13) }
      else if (rand() < 0.25) for (let k = 0; k < 3; k++) onRoof(b, 0x2f3c55, 0.95, 1.5, x - 1.05 + k * 1.05, 0.5, s, top, h, deep, 0.1) // solar panels
      b.box(pick([0x4f6f7a, 0x8a5f7a, 0x5d7d56, 0xc6a353]), 0.95, 2.1, 0.1, { x: x - w * 0.24, z: s * (d / 2 + 0.03) })
      for (const [u, v] of [[0.2, 0.9], [0.2, 2.7], [-0.24, 2.7]]) glass.box(0x54707f, 1.1, 1.1, 0.1, { x: x + w * u, y: v, z: s * (d / 2 + 0.02) })
      b.box(shade(HEDGE, 0.85 + rand() * 0.3), w * 0.5, 0.7, 0.45, { x: x + w * 0.2, z: s * (d / 2 + 0.45) })
      if (rand() < 0.5) b.box(pick([0x4d6b4f, 0x4a5a78, 0x5b5b5b]), 0.5, 0.95, 0.5, { x: x - w * 0.44, z: s * (d / 2 + 0.4) }) // wheelie bin
    }
    b.box(shade(roof, 0.7), w, 0.16, 0.3, { x, y: top + h - 0.06 })
    b.box(shade(wall, 0.72), 0.75, 1.5, 1.3, { x: x + w / 2 - 0.4, y: top + h - 0.75 }).box(shade(wall, 0.55), 0.9, 0.14, 1.45, { x: x + w / 2 - 0.4, y: top + h + 0.72 })
    for (const z of [-0.36, 0.05, 0.42]) b.cylinder(0xa86f50, 0.13, 0.42, { x: x + w / 2 - 0.4, y: top + h + 0.85, z }, 7)
    if (rand() < 0.4) b.cylinder(0xd5d2ca, 0.38, 0.08, { x: x - w * 0.3, y: top + h * 0.75, z: 1.2, rx: 1.1 }, 9) // satellite dish
  }
}
function shops(b: Batch, glass: Batch, { rand, pick }: Kit, length: number) {
  const n = Math.max(1, Math.round(length / 9)), w = length / n, d = 8.3
  for (let i = 0; i < n; i++) {
    const x = -length / 2 + w * (i + 0.5), top = 4.2 + rand() * 2.2, wall = pick(WALLS), felt = pick(FELT), stripe = pick(AWNINGS)
    b.box(wall, w - 0.1, top, d, { x })
    b.box(felt, w - 0.7, 0.05, d - 0.6, { x, y: top })
    for (const s of [-1, 1]) b.box(shade(wall, 0.88), w - 0.1, 0.5, 0.3, { x, y: top, z: s * (d / 2 - 0.15) }).box(shade(wall, 0.88), 0.3, 0.5, d, { x: x + s * (w / 2 - 0.2), y: top })
    for (let k = 0; k < 4; k++) { const pw = 1 + rand() * 3, pd = 0.8 + rand() * 2.5; b.box(shade(felt, 0.84 + rand() * 0.3), pw, 0.02, pd, { x: x + (rand() - 0.5) * (w - 1.2 - pw), y: top + 0.05 + k * 0.004, z: (rand() - 0.5) * (d - 1.2 - pd) }) }
    // One thing in each quarter of the roof.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const u = x + sx * w * 0.24, v = sz * d * 0.23, y = top + 0.05, what = rand()
      if (what < 0.2) { b.box(0xb9bcbe, 1.5, 0.9, 1.5, { x: u, y, z: v }).cylinder(0x4a4d55, 0.55, 0.06, { x: u, y: y + 0.9, z: v }, 12); for (const a of [0, 1.57]) b.box(0x8d9196, 1, 0.03, 0.14, { x: u, y: y + 0.97, z: v, ry: a + 0.4 }) } // air conditioning
      else if (what < 0.4) { b.box(0xd9d4c8, 2.1, 0.3, 1.5, { x: u, y, z: v }); glass.box(0x6b97a6, 1.8, 0.1, 1.2, { x: u, y: y + 0.28, z: v }) } // skylight
      else if (what < 0.52) { b.cylinder(0x8a6b4c, 0.95, 1.5, { x: u, y: y + 0.4, z: v }, 10).cone(0x5d6067, 1.1, 0.6, { x: u, y: y + 1.9, z: v }, 10) } // water tank
      else if (what < 0.66) { // washing line
        for (const s of [-1, 1]) b.box(0xb7b2a6, 0.08, 1.6, 0.08, { x: u + s * 1.5, y, z: v })
        b.box(0xe9e6de, 3, 0.03, 0.03, { x: u, y: y + 1.5, z: v })
        for (let k = 0; k < 4; k++) b.box(pick([0xf1ede2, 0x7fa3b8, 0xd9b45f, 0xa9c08d, 0xe3b7c0]), 0.5, 0.9, 0.05, { x: u - 1.05 + k * 0.7, y: y + 0.6, z: v, rx: 0.5 })
      } else if (what < 0.78) { b.box(0x7b6048, 1.7, 0.35, 1.1, { x: u, y, z: v }); for (let k = 0; k < 6; k++) b.blob(k % 2 ? 0x7d9050 : 0x93a35c, 0.26, { x: u - 0.6 + (k % 3) * 0.6, y: y + 0.45, z: v - 0.25 + Math.floor(k / 3) * 0.5 }) } // planter
      else if (what < 0.86) { b.cylinder(0x8d9196, 0.24, 0.8, { x: u, y, z: v }, 8).cylinder(0x6b6e75, 0.34, 0.12, { x: u, y: y + 0.8, z: v }, 8) } // flue
      else if (what < 0.93) { b.cylinder(0xf1e8d6, 1.05, 0.1, { x: u, y: y + 1.5, z: v }, 8).cylinder(stripe, 0.7, 0.1, { x: u, y: y + 1.56, z: v }, 8).box(0x5b4636, 0.08, 1.5, 0.08, { x: u, y, z: v }) } // parasol
    }
    for (const s of [-1, 1]) {
      const z = s * d / 2, strips = Math.round((w - 1.2) / 0.55), a = (w - 1.2) / strips
      for (let k = 0; k < strips; k++) b.box(k % 2 ? 0xf1e8d6 : stripe, a, 0.07, 1.25, { x: x - (w - 1.2) / 2 + a * (k + 0.5), y: 2.6, z: z + s * 0.55, rx: s * 0.36 })
      b.box(shade(stripe, 0.7), w - 1, 0.65, 0.14, { x, y: 3, z: z + s * 0.02 })
      glass.box(0x7fa9b4, w - 1.6, 1.7, 0.08, { x, y: 0.6, z: z + s * 0.02 })
      if (rand() < 0.6) for (let k = 0; k < 3; k++) b.box(0x9a774f, 0.62, 0.5, 0.5, { x: x - 1.6 + k * 0.75, z: z + s * 0.34 }).blob(pick([0xc77f45, 0x8fa24d, 0xd0a04a]), 0.24, { x: x - 1.6 + k * 0.75, y: 0.55, z: z + s * 0.34 })
    }
  }
}
/** A house in its own garden. */
function cottage(kit: Kit, x: number, z: number) {
  const { solid, glass, rand, pick } = kit, b = solid.at(x, z), y = KERB_HEIGHT, turn = Math.floor(rand() * 4) * Math.PI / 2, spin = { x, z, y, ry: turn }
  b.offset = spin
  b.box(shade(GRASS, 0.92 + rand() * 0.14), 9.4, 0.04, 9.4)
  for (let i = 0; i < 4; i++) b.box(shade(GRASS, 1.06), 1.1, 0.045, 9.2, { x: -3.6 + i * 2.35 }) // mown stripes
  for (const [hx, hz, w, d] of [[0, -4.6, 9.6, 0.6], [-4.6, 0, 0.6, 9.6], [4.6, 0, 0.6, 9.6], [-3, 4.6, 3.6, 0.6], [3, 4.6, 3.6, 0.6]]) b.box(shade(HEDGE, 0.85 + rand() * 0.3), w, 1 + rand() * 0.2, d, { x: hx, z: hz })
  b.box(0xc9b795, 1.3, 0.06, 4, { z: 3 })
  const wall = pick(WALLS), roof = pick(ROOFS)
  b.box(wall, 5.2, 3.2, 4.6, { x: -0.8, z: -0.8 }).taper(roof, 6, 2.1, 5.4, 2.2, 0.25, { x: -0.8, y: 3.2, z: -0.8 }).box(shade(roof, 0.7), 2.3, 0.14, 0.34, { x: -0.8, y: 5.24, z: -0.8 })
  for (let i = 1; i < 4; i++) { const k = i / 4, w = 6 - 3.8 * k, d = 5.4 - 5.15 * k; for (const s of [-1, 1]) b.box(shade(roof, 0.78), w, 0.05, 0.08, { x: -0.8, y: 3.2 + 2.1 * k, z: -0.8 + s * d / 2 }).box(shade(roof, 0.78), 0.08, 0.05, d, { x: -0.8 + s * w / 2, y: 3.2 + 2.1 * k, z: -0.8 }) }
  b.box(shade(wall, 0.7), 0.8, 1.6, 0.8, { x: 0.9, y: 4.2, z: -1.5 }).cylinder(0xa86f50, 0.16, 0.4, { x: 0.9, y: 5.8, z: -1.5 }, 7)
  b.box(pick([0x4f6f7a, 0x8a5f7a, 0x5d7d56]), 1, 2.1, 0.1, { x: 0, z: 1.53 })
  const g = glass.at(x, z); g.offset = spin
  for (const u of [-2.5, 1.2]) g.box(0x54707f, 1.1, 1.1, 0.1, { x: u, y: 1, z: 1.52 })
  const [cx, cz] = [3, 1.8], fun = rand()
  if (fun < 0.3) b.cylinder(0x4a78a8, 1.35, 0.5, { x: cx - 0.2, z: cz }, 14).cylinder(0x25272d, 1.1, 0.04, { x: cx - 0.2, y: 0.5, z: cz }, 14) // trampoline
  else if (fun < 0.55) b.cylinder(0xe3d6b8, 1.25, 0.4, { x: cx - 0.1, z: cz }, 14).cylinder(0x7fc0cc, 1.05, 0.04, { x: cx - 0.1, y: 0.38, z: cz }, 14) // paddling pool
  else if (fun < 0.8) b.box(0x8a6b4c, 1.9, 1.9, 1.5, { x: cx - 0.1, z: cz }).gable(0x6b5a4c, 0x8a6b4c, 2.2, 0.8, 1.9, { x: cx - 0.1, y: 1.9, z: cz }) // shed
  else for (let i = 0; i < 3; i++) b.box(0x6b4f3a, 2, 0.12, 0.55, { x: cx - 0.1, z: cz - 0.8 + i * 0.85 }).box(0x8fa24d, 1.7, 0.35, 0.25, { x: cx - 0.1, z: cz - 0.8 + i * 0.85 }) // vegetables
  const a = turn, tx = -3.1, tz = 3
  tree(kit, x + tx * Math.cos(a) + tz * Math.sin(a), z - tx * Math.sin(a) + tz * Math.cos(a), 1.2 + rand() * 0.4)
}
function church(g: Grid, kit: Kit, x: number, z: number) {
  const { solid, glass, rand } = kit, b = solid.at(x, z), stone = 0xcabfa8, slate = 0x5d6472
  g.at(x, z).quad(shade(GRASS, 0.9), 19, 19, 0, 0, KERB_HEIGHT + 0.01).quad(0xbfa983, 1.8, 9, 5.4, 5, KERB_HEIGHT + 0.014)
  b.offset = { x, z, y: KERB_HEIGHT }
  for (const s of [-1, 1]) b.box(0x9d9384, 19, 0.8, 0.45, { z: s * 9.3 }).box(0x9d9384, 0.45, 0.8, 19, { x: s * 9.3 })
  b.box(stone, 11.5, 4, 5.4, { x: 1.5, z: -1.5 }).gable(slate, stone, 12, 2.8, 6.2, { x: 1.5, y: 4, z: -1.5 })
  b.box(stone, 4.6, 4, 10, { x: 3.2, z: -1.5 }).gable(shade(slate, 1.08), stone, 10.6, 2.6, 5.2, { x: 3.2, y: 4, z: -1.5, ry: Math.PI / 2 })
  for (const v of [0.3, 0.55, 0.8]) for (const s of [-1, 1]) { b.offset = { x: x + 1.5, z: z - 1.5, y: KERB_HEIGHT }; onRoof(b, shade(slate, 0.8), 12, 0.07, 0, v, s, 4, 2.8, 6.2, 0.03) }
  b.offset = { x, z, y: KERB_HEIGHT }
  b.box(shade(stone, 1.04), 3.8, 6.2, 3.8, { x: -5.6, z: -1.5 }).box(shade(stone, 0.85), 4.2, 0.35, 4.2, { x: -5.6, y: 6.2, z: -1.5 }).taper(slate, 3.4, 3.6, 3.4, 0.06, 0.06, { x: -5.6, y: 6.5, z: -1.5 })
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) glass.at(x, z).box(0x9a7fa6, 0.7, 1.9, 0.1, { x: -2.6 + i * 2.6, y: 1.4, z: -1.5 + s * 2.72 })
  for (let i = 0; i < 11; i++) b.box(shade(0xa9a194, 0.85 + rand() * 0.25), 0.7, 0.8, 0.2, { x: -7.6 + (i % 6) * 1.9, z: 4.4 + Math.floor(i / 6) * 2.4, rx: (rand() - 0.5) * 0.3, ry: (rand() - 0.5) * 0.3 })
  tree(kit, x + 7.4, z + 7.2); tree(kit, x - 7.2, z - 7); tree(kit, x + 7.6, z - 7.4)
}
/** Fields, hedges and copses past the last row of houses. */
function countryside(g: Grid, kit: Kit) {
  const { rand, pick } = kit
  for (let r = -OUT; r < ROWS + OUT; r++) for (let c = -OUT; c < COLS + OUT; c++) {
    if (c >= 0 && r >= 0 && c < COLS && r < ROWS) continue
    const x = c * TILE, z = r * TILE, b = g.at(x, z)
    const f = ((Math.floor(c / 3) * 7 + Math.floor(r / 3) * 13) % 5 + 5) % 5, colour = [GRASS, 0xb7a05a, 0x99a35c, 0x8b7350, 0x7d8d4c][f]
    b.quad(shade(colour, 0.95 + rand() * 0.08), TILE, TILE, 0, 0, 0.05)
    if (f === 1 || f === 3) for (let i = 0; i < 5; i++) b.quad(shade(colour, 0.86), TILE, 0.7, 0, -4 + i * 2, 0.055)
    if (((c % 3) + 3) % 3 === 0) hedge(kit, x - 5, z, 1.1, TILE, 1.2)
    if (((r % 3) + 3) % 3 === 0) hedge(kit, x, z - 5, TILE, 1.1, 1.2)
    if (rand() < 0.3) tree(kit, x + (rand() - 0.5) * 8, z + (rand() - 0.5) * 8, 1.5 + rand() * 1.3)
    if (f === 0 && rand() < 0.5) { const s = kit.solid.at(x, z); for (let i = 0; i < 3; i++) { const u = (rand() - 0.5) * 8, v = (rand() - 0.5) * 8, a = rand() * 6; s.blob(0xeee7d8, 0.55, { x: u, y: 0.75, z: v, sx: 1.5, ry: a }).blob(pick([0x3b3836, 0xdcd3c2]), 0.27, { x: u + Math.cos(a) * 0.85, y: 0.95, z: v - Math.sin(a) * 0.85 }) } } // sheep
  }
}

/** Fallen leaves along the kerbs, for Night. */
export function fallenLeaves() {
  const g = new Grid(), rand = seeded(88)
  for (const t of straights) for (const d of [0, 1, 2, 3]) {
    if (exits(t).includes(d)) continue
    const c = centre(t), b = g.at(c.x, c.z), [dx, dz] = DIRS[d]
    for (let i = 0; i < 16; i++) {
      const o = 2.7 + rand() * 2.2, a = (rand() - 0.5) * TILE, s = 0.16 + rand() * 0.22
      b.quad([0xc9662b, 0xd98f36, 0xa8442a, 0xe0ac4e][Math.floor(rand() * 4)], s, s * 0.7, dx * o + (dx ? 0 : a), dz * o + (dz ? 0 : a), o > KERB ? KERB_HEIGHT + 0.012 : 0.02, rand() * 3)
    }
  }
  const root = new Group(); root.add(...g.meshes(flat(), false))
  return root
}
/** The tree in the market square, for Christmas. */
export function christmasTree() {
  const b = new Batch(), lit = new Batch(), root = new Group(), ring = (n: number, r: number, turn = 0) => Array.from({ length: n }, (_, i) => { const a = turn + i / n * Math.PI * 2; return { x: Math.cos(a) * r, z: Math.sin(a) * r } })
  b.cylinder(0x7d5d43, 1.15, 0.8, {}, 10).cylinder(0x5b4636, 0.25, 1.2, {}, 6)
  for (let i = 0; i < 4; i++) { // green branches with snow on top of each layer
    const r = 2 - i * 0.45, h = 2.2, y = 0.9 + i * 1.4
    b.cone(shade(0x2f6b45, 0.85 + i * 0.09), r, h, { y, ry: i * 0.4 }, 11).cone(0xeaf0ff, r * 0.86, h * 0.86, { y: y + h * 0.14 + 0.05, ry: i * 0.4 }, 11)
    ring(10 - i * 2, r * 0.93, i * 0.5).forEach((p, k) => lit.blob([0xffd27a, 0x7fd4ff, 0xff9ec0, 0xfff6e4][k % 4], 0.14, { ...p, y: y + 0.18 }))
  }
  lit.poly(0xffe08a, ring(10, 1).map(({ x, z }, i): [number, number] => i % 2 ? [x * 0.38, z * 0.38] : [x * 0.85, z * 0.85]), { y: 7.45 })
  root.add(b.mesh(), lit.mesh(new MeshBasicMaterial({ vertexColors: true }), false)); root.position.set(TREE.x, 0, TREE.z)
  return root
}
export const dispose = (root: Group) => root.traverse(o => {
  const m = o as Mesh
  if (!m.isMesh) return
  m.geometry.dispose()
  for (const x of [m.material].flat() as Material[]) { (x as MeshBasicMaterial).map?.dispose(); x.dispose() }
})
