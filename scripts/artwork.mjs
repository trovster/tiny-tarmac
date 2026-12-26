// Regenerates the brand artwork in public/assets/ from the game's own code: node scripts/artwork.mjs [URL]
// (npm run artwork). Needs `npm run dev` running (default http://127.0.0.1:5173/) and Chrome or Playwright's headless Chromium.
// See docs/artwork.md.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { LOGO, TRUCK } from '../src/ui/logo.ts'

const ROOT = resolve(import.meta.dirname, '..')
const URL_ = process.argv[2] ?? process.env.ARTWORK_URL ?? 'http://127.0.0.1:5173/'
const OUT = join(ROOT, 'public/assets')
const BG = '#26272d'
const cache = join(homedir(), 'Library/Caches/ms-playwright')
const BIN = [process.env.CHROME_BIN, ...(existsSync(cache) ? readdirSync(cache).filter(d => d.startsWith('chromium_headless_shell-')).map(d => join(cache, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')) : []), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!BIN) throw new Error('No Chrome found: set CHROME_BIN')
for (const d of ['ui', 'img']) mkdirSync(join(OUT, d), { recursive: true })
const profile = mkdtempSync(join(tmpdir(), 'artwork-'))
const chrome = spawn(BIN, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' })
const done = (code = 0) => { chrome.kill('SIGKILL'); rmSync(profile, { recursive: true, force: true, maxRetries: 4 }); process.exit(code) }
for (let t = 0; !existsSync(join(profile, 'DevToolsActivePort')) || !readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').includes('\n'); t++) {
  if (t > 100) throw new Error('Chrome did not start')
  await new Promise(r => setTimeout(r, 100))
}
const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]
const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
let id = 0
const pending = new Map()
ws.onmessage = ({ data }) => {
  const msg = JSON.parse(data)
  if (msg.id && pending.has(msg.id)) { const { res, rej } = pending.get(msg.id); pending.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result) }
}
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const run = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}
const open = async (url, width, height, transparent = false) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setDefaultBackgroundColorOverride', transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {})
  await send('Page.navigate', { url })
  await sleep(500)
}
const shot = async (file, format = 'png', quality) => writeFileSync(join(OUT, file), Buffer.from((await send('Page.captureScreenshot', { format, quality, fromSurface: true })).data, 'base64'))
const page = (html, ...size) => open('data:text/html;charset=utf-8;base64,' + Buffer.from(html).toString('base64'), ...size)
await send('Runtime.enable'); await send('Page.enable')

// 1. Icons: the truck on the brand background, square and full-bleed (iOS and Android apply their own corner masks).
for (const [file, size, fill] of [['favicon-32', 32, 0.94], ['apple-touch-icon', 180, 0.76], ['icon-192', 192, 0.76], ['icon-512', 512, 0.76]]) {
  await page(`<body style="margin:0;background:${BG};display:grid;place-items:center;height:100vh"><svg style="width:${fill * 100}%" viewBox="0 -20 256 196">${TRUCK}</svg>`, size, size)
  await shot(`ui/${file}.png`)
}

// 2. Logo: the title lockup, on its own and transparent.
const font = readFileSync(join(ROOT, 'node_modules/@fontsource/barlow/files/barlow-latin-900-italic.woff2')).toString('base64')
await page(`<style>@font-face{font-family:Barlow;font-weight:900;font-style:italic;src:url(data:font/woff2;base64,${font})}body{margin:0}svg{display:block;width:100vw}</style>${LOGO}`, 1500, 810, true)
await run('document.fonts.ready.then(() => document.fonts.size)')
await sleep(200)
await shot('ui/logo.webp', 'webp', 90)

// 3. Social card: the title screen without its buttons, with a full truck meeting a lamppost on the right.
await open(URL_, 1200, 630)
await run(`new Promise((res, rej) => {
  const t0 = Date.now()
  const tick = () => window.game && !document.getElementById('splash') ? res() : Date.now() - t0 > 60000 ? rej(new Error('game did not load')) : setTimeout(tick, 150)
  tick()
})`)
await run(`(() => {
  document.querySelectorAll('.shifts, .keys, .tools').forEach(el => { el.style.display = 'none' })
  game.renderer.setAnimationLoop(null)
  game.ratio = 2; game.resize() // twice the size, for smooth edges
  let now = performance.now(); performance.now = () => now
  const s = game.shift, v = s.vehicle, post = s.town.posts.find(p => p.x === 90 && p.z === 96)
  game.mood(0); s.traffic.movers.length = 0; game.traffic.forEach(t => t.root.removeFromParent()); game.traffic = []
  s.vehicle.reset(post.x - 14, Math.round(post.z / 10) * 10 - 1.75, Math.PI / 2); v.velocity.x = 11; s.onboard = 5; game.boxes(5)
  let hit = 0
  game.bot = { input: () => ({ steer: hit ? -0.5 : v.position.x < post.x - 9 ? -0.5 : 0.75, throttle: 1, brake: 0, handbrake: 0 }) }
  game.view.update(v, v.position, 0, game.aside, true)
  for (let i = 0; i < 200 && hit < 28; i++) { now += 1000 / 60; game.frame(); if (post.down) hit++ }
  if (!hit) throw new Error('the truck missed the lamppost')
  game.view.height = 35; game.view.update(v, { x: v.position.x, z: v.position.z - 7.5 }, 0, 0.31); game.draw() // closer than the game ever gets, with the truck bottom right, clear of the logo
})()`)
await sleep(300)
await shot('img/og-image.jpg', 'jpeg', 88)
ws.close()
done()
