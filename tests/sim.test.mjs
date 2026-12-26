import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Raycaster, Vector3 } from 'three'
import { modules } from './harness.mjs'

const { server, result: [{ Vehicle, TUNING }, T, S, { Traffic }, { Bot }, { stickDrive }, Storage, { unlocked }, { Truck }] } =
  await modules(['game/Vehicle', 'town/Town', 'game/Shift', 'game/Traffic', 'game/Bot', 'game/Input', 'game/Storage', 'ui/UI', 'models'])
after(() => server.close())
const DT = 1 / 120, idle = { steer: 0, throttle: 0, brake: 0, handbrake: 0 }
const field = (posts = []) => ({ heightAt: () => 0, postsNear: () => posts.filter(p => !p.down), wallsNear: () => [] })
const post = (x, z) => ({ x, z, r: 0.12, dx: 0, dz: 0, down: false, wobble: 0 })
function truck(boxes = 0, speed = 0) {
  const v = new Vehicle(); v.setBoxes(boxes); v.reset(0, 0, 0); run(v, 1)
  while (v.speed < speed) v.step(DT, { ...idle, throttle: 1 }, field())
  return v
}
function run(v, seconds, input = idle, world = field(), each) {
  for (let t = 0; t < seconds; t += DT) { v.step(DT, { ...idle, ...(typeof input === 'function' ? input(t) : input) }, world); each?.(v) }
}
/** A swerve: hard one way, then hard the other. */
const flick = t => ({ steer: t < 0.7 ? 1 : t < 1.4 ? -1 : 0, throttle: 1 })

test('wheels: nothing shows through the bed, however hard the truck rocks', () => {
  const model = new Truck(), ray = new Raycaster(), down = new Vector3(), at = new Vector3()
  /** Looks straight down on an empty bed: the first thing to be seen has to be the planks. */
  const check = (v, what) => {
    model.update(v, 1, DT, 0, 0); model.root.updateMatrixWorld(true)
    const bed = model.root.children[1]
    for (let x = -1.3; x <= 1.31; x += 0.2) for (const z of [-3.4, -2.7, -2.45, -2.2, -1.95, -1.7, -0.6, 0.6, 1.3]) {
      bed.localToWorld(at.set(x, 2.5, z)); down.set(0, -1, 0).transformDirection(bed.matrixWorld)
      ray.set(at, down)
      const [hit] = ray.intersectObject(model.root).filter(h => h.object.visible)
      assert(hit.object.parent === bed && Math.abs(bed.worldToLocal(hit.point).y - 1.12) < 0.02, `${what}: something shows through the bed at ${x.toFixed(2)}, ${z}`)
    }
  }
  for (const n of [0, 5]) {
    const v = truck(n, 12); let k = 0
    check(v, 'level')
    run(v, 4, flick, field(), v => { if (k++ % 6 === 0) check(v, `${n} boxes, lean ${v.lean.toFixed(2)}`) })
  }
})

test('town: a closed rectangle of streets with no dead ends', () => {
  assert(T.MAP.every(r => r.length === T.COLS))
  for (const t of T.tiles) {
    assert(T.exits(t).length >= 2, `dead end at ${t}`)
    for (const d of T.exits(T.DEPOT)) assert(T.route(T.DEPOT, t, d), `can't reach ${t}`)
  }
  assert(T.straights.length > 60)
})
test('town: lampposts stand on the pavement, clear of the walls', () => {
  const town = new T.Town()
  assert(town.posts.length > 35)
  for (const p of town.posts) {
    assert(!T.onRoad(p.x, p.z), `post in the road at ${p.x},${p.z}`)
    assert(town.wallsNear(p.x, p.z).every(w => w.x0 === w.x1 ? Math.abs(w.x0 - p.x) > 0.5 : Math.abs(w.z0 - p.z) > 0.5))
  }
})
test('town: walls keep the truck on the streets', () => {
  const town = new T.Town(), v = new Vehicle()
  for (const [x, z, yaw] of [[50, 10, 0], [50, 10, Math.PI], [190, 100, 0.4], [10, 130, -2], [100, 70, 1]]) {
    v.reset(x, z, yaw)
    run(v, 12, t => ({ throttle: 1, steer: Math.sin(t) }), town)
    assert(T.open(...T.tileAt(v.position.x, v.position.z)), `escaped to ${v.position.x},${v.position.z}`)
  }
})

test('town: the Christmas tree is solid, and only there at Christmas', () => {
  const through = def => { const { town } = new S.Shift({ ...def, traffic: 0 }), v = new Vehicle(); v.reset(T.TREE.x, T.TREE.z + 9, Math.PI); run(v, 3, { throttle: 1 }, town); return v.position.z < T.TREE.z }
  for (const def of S.SHIFTS) assert.equal(through(def), def.id !== 'christmas', def.id)
})

test('truck: settles level and still', () => {
  for (const n of [0, 5]) { const v = truck(n); run(v, 3); assert(v.up.y > 0.999); assert(v.speed < 0.02); assert.equal(v.grounded, 4) }
})
test('truck: steering right turns to the driver\'s right', () => {
  const v = truck(0, 5); run(v, 1, { steer: 1 }) // heading south, so right is west
  assert(v.position.x < -0.5, String(v.position.x))
})
test('truck: brakes, then reverses while the brake is held', () => {
  const v = truck(0, 10), z = v.position.z
  let stopped = 0; run(v, 3, { brake: 1 }, field(), v => { if (!stopped && v.speed < 0.3) stopped = v.position.z })
  assert(stopped && stopped - z < 10); assert(v.signedSpeed < -1)
})
test('truck: bumps into round things with its nose, not only with its tail', () => {
  const v = truck(), wall = { x0: 0, z0: 14, x1: 0, z1: 14, r: 3 }; let hit = 0
  for (let t = 0; t < 4; t += DT) { v.step(DT, { ...idle, throttle: 1 }, { ...field(), wallsNear: () => [wall] }); hit = Math.max(hit, v.events.wall) }
  assert(hit > 2); assert(v.position.z < 14 - 3 - 3.4, `the nose is ${(v.position.z + 3.75 - 11).toFixed(1)} m inside it`)
})
test('truck: a full load leans further, and neither ever topples', () => {
  const peak = n => { const v = truck(n, 10); let most = 0; run(v, 4, flick, field(), v => { most = Math.max(most, Math.abs(v.lean)); assert(v.up.y > 0.9) }); return most }
  const empty = peak(0), full = peak(5)
  assert(empty > 0.1 && full > empty * 1.2, `${empty} / ${full}`)
})
test('truck: a swerve that misses a lamppost when empty hits it when full', () => {
  // Swerve away from a row of lampposts: how far from the truck's side can they be and still get hit?
  const hits = (n, gap) => {
    const v = truck(n, 10), posts = Array.from({ length: 80 }, (_, i) => post(v.position.x + TUNING.halfWidth + gap, v.position.z + 4 + i * 0.5))
    run(v, 3, flick, field(posts)); return posts.some(p => p.down)
  }
  const reach = n => { let gap = 0.15; while (hits(n, gap)) gap += 0.05; return gap }
  assert(reach(5) > reach(0) + 0.35, `empty ${reach(0)} / full ${reach(5)}`)
})
test('truck: lampposts fall to a fast hit and stop a slow one', () => {
  const hit = speed => { const v = truck(0, speed), p = post(v.position.x, v.position.z + 6); let after = 0; run(v, 4, { throttle: speed > 4 ? 1 : v.speed < speed ? 0.1 : 0 }, field([p]), v => { if (v.events.felled.length) after = v.speed }); return [p.down, after, p.wobble] }
  const [down, after] = hit(8); assert(down); assert(after > 3)
  const [slow, , wobble] = hit(3); assert(!slow); assert(wobble > 0.5)
})

test('shift: the same boxes every time, spread out and on straight streets', () => {
  for (const def of S.SHIFTS) {
    const list = S.boxList(def); assert.deepEqual(list, S.boxList(def)); assert.equal(list.length, def.loads * 5)
    list.forEach((p, i) => {
      const last = i % 5 ? list[i - 1] : T.centre(T.DEPOT)
      assert(Math.abs(p.x - last.x) + Math.abs(p.z - last.z) >= 50)
      assert(T.straights.some(t => T.centre(t).x === p.x && T.centre(t).z === p.z))
    })
  }
})
const place = (shift, p) => { shift.vehicle.reset(p.x, p.z, 0); shift.step(DT, idle) }
const quiet = { ...S.SHIFTS[0], traffic: 0 }
test('shift: five boxes, then the depot', () => {
  const s = new S.Shift(quiet)
  for (let i = 1; i <= 5; i++) { assert.equal(s.target.kind, 'box'); place(s, s.box); assert.equal(s.onboard, i) }
  assert.equal(s.target.kind, 'depot')
  place(s, T.centre(T.DEPOT))
  for (let t = 0; t < 4; t += DT) s.step(DT, { ...idle, throttle: 1 }) // locked in the bay until it is empty
  assert(s.done); assert.equal(s.onboard, 0)
})
test('shift: the depot turns away a truck that isn\'t full or hasn\'t stopped', () => {
  const s = new S.Shift(quiet); place(s, s.box); place(s, T.centre(T.DEPOT))
  for (let t = 0; t < 2; t += DT) s.step(DT, idle)
  assert.equal(s.onboard, 1); assert(!s.unloading)
  while (s.box) place(s, s.box)
  place(s, T.centre(T.DEPOT)); s.unloading = false; s.vehicle.velocity.set(-6, 0, 0); s.step(DT, idle)
  assert(!s.unloading)
})
test('shift: a hard hit loses one box, which the arrow then points to', () => {
  const s = new S.Shift(quiet)
  for (let i = 0; i < 3; i++) place(s, s.box)
  const p = s.town.posts[5]; s.vehicle.reset(p.x, p.z - 6, 0); s.vehicle.velocity.z = 9 // the box has landed by the time it is checked
  for (let t = 0; t < 2; t += DT) s.step(DT, idle)
  assert(p.down); assert.equal(s.felled, 1); assert.equal(s.lost, 1); assert.equal(s.onboard, 2)
  const [box] = s.dropped
  assert.deepEqual([s.target.x, s.target.z], [box.x, box.z]); assert(T.open(...T.tileAt(box.x, box.z))); assert(T.onRoad(box.x, box.z))
  place(s, box); assert.equal(s.onboard, 3); assert.equal(s.dropped.length, 0)
})
test('shift: there are never more or fewer than five boxes to a load', () => {
  const s = new S.Shift(quiet)
  let seed = 5; const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 400 && !s.done; i++) {
    if (next() < 0.35 && s.onboard) { s.vehicle.events.felled = []; s.grace = 0; s.knock() }
    else place(s, s.target.kind === 'box' ? s.target : s.box ?? { x: 10, z: 10 })
    for (let t = 0; t < 1; t += 1 / 30) s.step(1 / 30, idle)
    assert(s.onboard + s.dropped.length + (s.box ? 1 : 0) <= 5)
    assert(s.onboard === 5 || s.box || s.dropped.length)
  }
})
test('shift: recovering puts the truck on a street, upright', () => {
  const s = new S.Shift(quiet); s.vehicle.reset(33, 28, 2); s.vehicle.rotation.setFromAxisAngle({ x: 0, y: 0, z: 1 }, 3)
  for (let t = 0; t < 3; t += DT) s.step(DT, idle)
  assert(s.vehicle.up.y > 0.9); assert(T.onRoad(s.vehicle.position.x, s.vehicle.position.z))
})
test('shift: stars', () => {
  const [d] = S.SHIFTS
  assert.deepEqual(S.starsFor(d, d.par, 0), [true, true, true]); assert.deepEqual(S.starsFor(d, d.par + 1, 2), [true, false, false])
})

test('traffic: ten minutes without a jam or a crash', () => {
  for (const def of S.SHIFTS) {
    const traffic = new Traffic(def.traffic), v = new Vehicle(); v.reset(180, 130, 0)
    const travelled = traffic.movers.map(() => 0)
    for (let t = 0; t < 600; t += DT) {
      traffic.step(DT, v)
      traffic.movers.forEach((m, i) => { travelled[i] += m.v * DT; assert(m.blocked < 20, `${def.id}: ${m.kind} ${i} stuck`) })
      for (const a of traffic.movers) for (const b of traffic.movers) if (a !== b) assert(Math.hypot(a.x - b.x, a.z - b.z) > 2.2, `${def.id}: ${a.kind} hit ${b.kind}`)
    }
    assert(travelled.every(d => d > 1500), `${def.id}: ${travelled.map(Math.round)}`)
  }
})
test('traffic: stops for the truck and honks', () => {
  const traffic = new Traffic(1), m = traffic.movers[0], v = new Vehicle(), p = m.path.at(m.s + 25)
  v.reset(p.x, p.z, 0); let honks = 0
  for (let t = 0; t < 10; t += DT) { traffic.step(DT, v); honks += traffic.honks.length }
  assert(m.v < 0.1); assert(honks >= 2); assert(Math.hypot(m.x - p.x, m.z - p.z) > 3)
})

test('the bot finishes every shift in the par time, without losing a box', () => {
  for (const def of S.SHIFTS) {
    const s = new S.Shift(def), bot = new Bot(s)
    while (!s.done && s.time < def.par * 2) s.step(DT, bot.input(DT))
    assert(s.done, `${def.id} not finished`); assert.equal(s.lost, 0)
    assert(s.time <= def.par && s.time > def.par * 0.9, `${def.id}: par ${def.par} but the bot took ${s.time.toFixed(1)}`)
  }
})

test('thumbstick: turns the short way round to the heading, and backs up when pulled behind', () => {
  assert.equal(stickDrive(0.1, 0, 0).throttle, 0)
  // Facing south (+z), east is on the driver's left; facing north it is on the right.
  assert(stickDrive(1, 0, 0).steer < 0); assert(stickDrive(1, 0, Math.PI).steer > 0)
  const ahead = stickDrive(0, 1, 0); assert.equal(ahead.throttle, 1); assert(Math.abs(ahead.steer) < 1e-6)
  const back = stickDrive(0, -1, 0); assert.equal(back.throttle, 0); assert.equal(back.brake, 1)
})

test('progress: finishing a shift opens the next, stars are kept, and unreadable data starts fresh', () => {
  const data = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) } })
  assert.deepEqual([0, 1, 2].map(unlocked), [true, false, false])
  Storage.saveShift('morning', 100, [true, true, false])
  assert.deepEqual([0, 1, 2].map(unlocked), [true, true, false])
  assert.deepEqual(Storage.saveShift('morning', 120, [true, false, true]), { best: { time: 100, stars: [true, true, true] }, record: false })
  for (const bad of ['{oops', '7', '{"time":"x"}', '[]']) { data.set('tt:best:morning', bad); assert.equal(Storage.loadBest('morning'), null, bad); assert(!unlocked(1)) }
  globalThis.location = { search: '?unlock' }
  try { assert(S.SHIFTS.every((_, i) => unlocked(i))) } finally { delete globalThis.location }
  assert(!unlocked(1))
})
