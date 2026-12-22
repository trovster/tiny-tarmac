import { BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, IcosahedronGeometry, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Shape, ShapeGeometry, Vector3 } from 'three'
import type { Material } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type Colour = number | Color
export interface Place { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number }
export const flat = () => new MeshLambertMaterial({ vertexColors: true })

/** How much snow has fallen, 0 to 1, on everything made with snowy(). */
export const snow = { value: 0 }
/** Like flat(), but snow settles on whatever faces up: thick on roofs, trees and pavements, driven thin on the road. */
export const snowy = () => {
  const m = flat()
  m.onBeforeCompile = s => {
    s.uniforms.snow = snow
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float snow; varying float vSnow; varying vec2 vSpot;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvSnow = snow * smoothstep(0.3, 0.75, objectNormal.y) * (position.y < 0.04 ? 0.5 : 0.86); vSpot = position.xz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSnow; varying vec2 vSpot;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float drift = sin(vSpot.x * 0.9 + sin(vSpot.y * 0.7) * 2.0) * sin(vSpot.y * 1.1 + sin(vSpot.x * 0.6) * 2.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 1.0), clamp(vSnow * (1.0 + drift * 0.2), 0.0, 1.0));`)
  }
  return m
}

export const seeded = (seed: number) => () => { // Park-Miller
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
/** Lighter (above 1) or darker (below 1). */
export const shade = (colour: Colour, by: number) => new Color(colour).multiplyScalar(by)

const matrix = ({ x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 }: Place) =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), new Vector3(sx, sy, sz))

const BOX = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
const round = new Map<string, BufferGeometry>()
const cached = (key: string, make: () => BufferGeometry) => { let g = round.get(key); if (!g) round.set(key, g = make()); return g }

/**
 * Collects simple flat-shaded, coloured shapes and merges them, so a whole street costs one draw call.
 * Sizes are in metres and `y` is the bottom of a shape. `offset` moves everything added after it is set.
 */
export class Batch {
  private parts: BufferGeometry[] = []
  offset?: Place
  add(source: BufferGeometry, colour: Colour, place: Place = {}) {
    const g = source.index ? source.toNonIndexed() : source.clone()
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name)
    g.applyMatrix4(matrix(place))
    if (this.offset) g.applyMatrix4(matrix(this.offset))
    const c = new Color(colour), n = g.attributes.position.count, colours = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) c.toArray(colours, i * 3)
    g.setAttribute('color', new BufferAttribute(colours, 3))
    this.parts.push(g)
    return this
  }
  box(colour: Colour, w: number, h: number, d: number, place: Place = {}) { return this.add(BOX, colour, { ...place, sx: w, sy: h, sz: d }) }
  /** A box whose top is smaller than its bottom: bonnets, cabs, hipped roofs. */
  taper(colour: Colour, w: number, h: number, d: number, tw: number, td: number, place: Place = {}) {
    const g = BOX.clone(), p = g.attributes.position
    for (let i = 0; i < p.count; i++) { const top = p.getY(i) > 0.5; p.setXYZ(i, p.getX(i) * (top ? tw : w), p.getY(i) * h, p.getZ(i) * (top ? td : d)) }
    return this.add(g, colour, place)
  }
  cylinder(colour: Colour, r: number, h: number, place: Place = {}, sides = 10, top = r) {
    return this.add(cached(`c${r},${top},${h},${sides}`, () => new CylinderGeometry(top, r, h, sides).translate(0, h / 2, 0)), colour, place)
  }
  cone(colour: Colour, r: number, h: number, place: Place = {}, sides = 8) {
    return this.add(cached(`k${r},${h},${sides}`, () => new ConeGeometry(r, h, sides).translate(0, h / 2, 0)), colour, place)
  }
  blob(colour: Colour, r: number, place: Place = {}, detail = 1) { return this.add(cached(`i${detail}`, () => new IcosahedronGeometry(1, detail)), colour, { ...place, sx: r * (place.sx ?? 1), sy: r * (place.sy ?? 1), sz: r * (place.sz ?? 1) }) }
  /** A flat rectangle lying on the ground. */
  quad(colour: Colour, w: number, d: number, x: number, z: number, y = 0, ry = 0) {
    return this.poly(colour, [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]], { x, y, z, ry })
  }
  /** A flat polygon lying on the ground, as [x, z] corners. */
  poly(colour: Colour, corners: [number, number][], place: Place = {}) {
    const shape = new Shape()
    corners.forEach(([x, z], i) => i ? shape.lineTo(x, -z) : shape.moveTo(x, -z))
    return this.add(new ShapeGeometry(shape).rotateX(-Math.PI / 2), colour, place)
  }
  disc(colour: Colour, r: number, x: number, z: number, y = 0, sides = 14) {
    return this.poly(colour, Array.from({ length: sides }, (_, i) => [Math.cos(i / sides * Math.PI * 2) * r, Math.sin(i / sides * Math.PI * 2) * r]), { x, y, z })
  }
  /** A pitched roof with its ridge along x: `w` long, `d` deep, `h` high. */
  gable(colour: Colour, end: Colour, w: number, h: number, d: number, place: Place = {}) {
    const x = w / 2, z = d / 2, g = new BufferGeometry(), e = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-x, 0, z, x, 0, z, x, h, 0, -x, 0, z, x, h, 0, -x, h, 0, x, 0, -z, -x, 0, -z, -x, h, 0, x, 0, -z, -x, h, 0, x, h, 0]), 3))
    e.setAttribute('position', new BufferAttribute(new Float32Array([x, 0, z, x, 0, -z, x, h, 0, -x, 0, -z, -x, 0, z, -x, h, 0]), 3))
    return this.add(g, colour, place).add(e, end, place)
  }
  geometry() {
    const g = mergeGeometries(this.parts)
    this.parts.forEach(p => p.dispose()); this.parts = []
    g.computeVertexNormals() // nothing is shared between faces, so these are flat
    return g
  }
  mesh(material: Material = flat(), cast = true) {
    const m = new Mesh(this.geometry(), material)
    m.castShadow = cast; m.receiveShadow = true
    return m
  }
}

/** Splits what is drawn into squares of the map, so only the streets in view are sent to the screen. */
export class Grid {
  private cells = new Map<string, Batch>()
  readonly size: number
  constructor(size = 50) { this.size = size }
  at(x: number, z: number) {
    const key = `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`
    let b = this.cells.get(key)
    if (!b) this.cells.set(key, b = new Batch())
    b.offset = { x, z }
    return b
  }
  meshes(material: Material = flat(), cast = true) { return [...this.cells.values()].map(b => b.mesh(material, cast)) }
}
