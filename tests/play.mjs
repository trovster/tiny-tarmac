// Lets the bot play whole shifts and prints how it got on: node tests/play.mjs
import { modules } from './harness.mjs'
const { server, result: [{ Shift, SHIFTS }, { Bot }] } = await modules(['game/Shift', 'game/Bot'])
const DT = 1 / 120
for (const base of SHIFTS) for (const def of [base, { ...base, traffic: 0 }]) {
  const shift = new Shift(def), bot = new Bot(shift)
  let roll = 0, bumps = 0, honks = 0, wait = 0
  while (!shift.done && shift.time < 1500) {
    shift.step(DT, bot.input(DT)); roll = Math.max(roll, Math.abs(shift.vehicle.lean))
    for (const e of shift.events.splice(0)) { if (e.type === 'bump' && e.power > 1.5) bumps++; if (e.type === 'honk') honks++ }
    wait = Math.max(wait, ...shift.traffic.movers.map(m => m.blocked))
  }
  console.log(def.name.padEnd(10), `traffic ${def.traffic}`, shift.done ? 'done' : 'STUCK', `${shift.time.toFixed(0)}s`, `felled ${shift.felled}`, `lost ${shift.lost}`, `bumps ${bumps}`, `honks ${honks}`, `lean ${(roll * 57.3).toFixed(1)}°`, `longest traffic wait ${wait.toFixed(0)}s`)
}
await server.close()
