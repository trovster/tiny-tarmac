import type { Ground, Post, Wall } from '../game/Vehicle'

/** One character per 10 m tile: `.` street, `#` building, `o` market square, `,` park, `D` depot yard. North is up. */
export const MAP = [
  '#####################',
  '#.........#.........#',
  '#.##.####.#.####.##.#',
  '#.##.####...####.##.#',
  '#.........#.........#',
  '#.####.##.#.##.####.#',
  '#.####.oooooo#.####.#',
  '#......oooooo.......#',
  '#.##.#.oooooo.#,,,,.#',
  '#.##.#.######.#,,,,.#',
  '#...................#',
  '#.###.##.##.#.#.###.#',
  '#.###.##.##...#.###.#',
  '#........##......DDD#',
  '#####################',
]
export const TILE = 10
export const KERB = 3.5 // half the width of a carriageway (m); the rest of the tile is pavement
export const LANE = 1.75 // middle of the left-hand lane, from the centre line (m)
export const KERB_HEIGHT = 0.1
export const COLS = MAP[0].length, ROWS = MAP.length
export type Tile = readonly [col: number, row: number]
export interface Point { x: number; z: number }
/** East, south, west, north: turning right adds one. */
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const

export const at = (col: number, row: number) => MAP[row]?.[col] ?? '#'
export const open = (col: number, row: number) => '.oD'.includes(at(col, row))
export const centre = ([col, row]: Tile): Point => ({ x: col * TILE, z: row * TILE })
export const tileAt = (x: number, z: number): Tile => [Math.round(x / TILE), Math.round(z / TILE)]
export const exits = ([col, row]: Tile) => DIRS.map((_, d) => d).filter(d => open(col + DIRS[d][0], row + DIRS[d][1]))
/** Nearest compass direction to a heading (atan2(x, z)). */
export const dirOf = (yaw: number) => DIRS.reduce((best, [x, z], d) =>
  x * Math.sin(yaw) + z * Math.cos(yaw) > DIRS[best][0] * Math.sin(yaw) + DIRS[best][1] * Math.cos(yaw) ? d : best, 0)

export const tiles: Tile[] = MAP.flatMap((row, r) => [...row].flatMap((_, c) => open(c, r) ? [[c, r] as Tile] : []))
/** Street tiles that run straight through, where boxes and lampposts go. */
export const straights = tiles.filter(t => { const e = exits(t); return at(...t) === '.' && e.length === 2 && (e[0] + e[1]) % 2 === 0 })
export const DEPOT: Tile = [18, 13]

/** Shortest way from one tile to another without turning round. `dir` is the way the driver is facing. */
export function route(from: Tile, to: Tile, dir: number): [Tile, number][] | undefined {
  const key = (t: Tile, d: number) => (t[1] * COLS + t[0]) * 4 + d
  const start: [Tile, number] = [from, dir], came = new Map<number, [Tile, number] | null>([[key(...start), null]]), queue = [start]
  for (let i = 0; i < queue.length; i++) {
    const state = queue[i], [t, d] = state
    if (t[0] === to[0] && t[1] === to[1]) {
      const path: [Tile, number][] = []
      for (let s: [Tile, number] | null | undefined = state; s; s = came.get(key(...s))) path.unshift(s)
      return path
    }
    for (const n of exits(t)) {
      if (n === (d + 2) % 4) continue
      const next: [Tile, number] = [[t[0] + DIRS[n][0], t[1] + DIRS[n][1]], n]
      if (!came.has(key(...next))) { came.set(key(...next), state); queue.push(next) }
    }
  }
}

/** A smooth line through a list of [tile, direction entered], `off` metres left of the middle of the road. */
export function lane(path: [Tile, number][], off: number, loop = false): Point[] {
  const points: Point[] = [], last = path.length - 1
  path.forEach(([tile, into], i) => {
    const out = i < last ? path[i + 1][1] : loop ? path[0][1] : into, c = centre(tile)
    const [ix, iz] = DIRS[into], [ox, oz] = DIRS[out], h = TILE / 2
    // Left of a direction (x, z) is (z, -x).
    const a = { x: c.x - ix * h + iz * off, z: c.z - iz * h - ix * off }, b = { x: c.x + ox * h + oz * off, z: c.z + oz * h - ox * off }
    const m = into === out ? { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 } : { x: c.x + (iz + oz) * off, z: c.z - (ix + ox) * off }
    for (let k = 0; k < 6; k++) {
      const t = k / 6, u = 1 - t
      points.push({ x: u * u * a.x + 2 * u * t * m.x + t * t * b.x, z: u * u * a.z + 2 * u * t * m.z + t * t * b.z })
    }
    if (i === last && !loop) points.push(b)
  })
  return points
}

/** True on tarmac, false on the pavement. */
export function onRoad(x: number, z: number) {
  const [c, r] = tileAt(x, z), kind = at(c, r)
  if (kind !== '.') return open(c, r)
  const dx = x - c * TILE, dz = z - r * TILE, ex = Math.abs(dx) > KERB ? Math.sign(dx) : 0, ez = Math.abs(dz) > KERB ? Math.sign(dz) : 0
  if (ex && ez) return open(c + ex, r) && open(c, r + ez) && open(c + ex, r + ez)
  return open(c + ex, r + ez)
}

function buildWalls(): Wall[] {
  const walls: Wall[] = [], h = TILE / 2
  // Runs of closed tiles along each side of an open row (or column) become one long wall.
  for (const [across, length, width] of [[false, COLS, ROWS], [true, ROWS, COLS]] as const) {
    const free = (i: number, j: number) => across ? open(j, i) : open(i, j)
    for (let j = 0; j < width; j++) for (const s of [-1, 1]) {
      let start = -1
      for (let i = 0; i <= length; i++) {
        const edge = i < length && free(i, j) && !free(i, j + s)
        if (edge && start < 0) start = i
        if (!edge && start >= 0) {
          const a = start * TILE - h, b = i * TILE - h, k = j * TILE + s * h
          walls.push(across ? { x0: k, z0: a, x1: k, z1: b, r: 0.05 } : { x0: a, z0: k, x1: b, z1: k, r: 0.05 })
          start = -1
        }
      }
    }
  }
  return walls
}
/** Things standing in the market square, at the corners between tiles so that every way through stays open. */
export const SQUARE: { kind: 'stall' | 'clock'; x: number; z: number }[] = [
  { kind: 'stall', x: 75, z: 65 }, { kind: 'stall', x: 85, z: 75 }, { kind: 'clock', x: 95, z: 65 }, { kind: 'stall', x: 105, z: 75 }, { kind: 'stall', x: 115, z: 65 },
]
/** The Christmas tree stands on a free corner opposite the clock. */
export const TREE = { x: 95, z: 75, r: 1.7 }
const WALLS = [...buildWalls(), ...SQUARE.map(({ kind, x, z }) => ({ x0: x, z0: z, x1: x, z1: z, r: kind === 'clock' ? 1.6 : 1.7 }))]
const near = (w: Wall, x: number, z: number, reach: number) =>
  x > Math.min(w.x0, w.x1) - reach && x < Math.max(w.x0, w.x1) + reach && z > Math.min(w.z0, w.z1) - reach && z < Math.max(w.z0, w.z1) + reach

/** One lamppost on every other straight tile, on alternating sides, half a metre behind the kerb. */
export const lampposts = (): Post[] => straights.filter((_, i) => i % 2 === 0).map((t, i) => {
  const c = centre(t), s = (i % 2 ? 1 : -1) * (KERB + 0.5), eastWest = exits(t)[0] === 0
  return { x: c.x + (eastWest ? 0 : s), z: c.z + (eastWest ? s : 0), r: 0.12, dx: 0, dz: 0, down: false, wobble: 0 }
})

/** The town as the truck feels it. `movers` holds the other vehicles, which act as walls that move. */
export class Town implements Ground {
  posts = lampposts()
  movers: Wall[] = []
  private walls: Wall[]
  constructor(tree = false) { this.walls = tree ? [...WALLS, { x0: TREE.x, z0: TREE.z, x1: TREE.x, z1: TREE.z, r: TREE.r }] : WALLS }
  heightAt(x: number, z: number) { return onRoad(x, z) ? 0 : KERB_HEIGHT }
  postsNear(x: number, z: number) { return this.posts.filter(p => !p.down && Math.abs(p.x - x) < 7 && Math.abs(p.z - z) < 7) }
  wallsNear(x: number, z: number) { return [...this.walls, ...this.movers].filter(w => near(w, x, z, 5)) }
  /** Middle of the closest street tile that is at least `min` metres away and passes the test. */
  streetNear(x: number, z: number, min = 0, ok: (p: Point) => boolean = () => true) {
    let best = centre(DEPOT), distance = Infinity
    for (const t of tiles) {
      const p = centre(t), d = Math.hypot(p.x - x, p.z - z)
      if (d >= min && d < distance && ok(p)) { best = p; distance = d }
    }
    return best
  }
}
