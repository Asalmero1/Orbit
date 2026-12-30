// Places the team in space, moves the camera and keeps the HTML labels on their characters.
import type { Mood } from '../shared'
import { Engine, mul, rx, ry } from './engine'

export interface Being { id: string; tint: string; mood: Mood; sec: number }
export interface View { core: boolean; mood: Mood; phase: '' | 'waking' | 'born'; beings: Being[]; links?: [string, string][]; sectors: number; sec: number; far: boolean; panel: boolean; form: boolean; follow: boolean; visible: boolean }
export const TOP = 64
const FIRST = [[0, 0], [1.42, 0.3], [0.16, 1.24], [1.56, 1.46]]
const place = (k: number) => (k < 4 ? FIRST[k] : [(k % 2 ? 1.5 : 0) + ((k >> 1) % 2 ? 0.14 : 0), (k >> 1) * 1.22 + (k % 2 ? 0.26 : 0)])

export class Scene {
  g: any; private A: Record<string, any> = {}; private raf = 0; private snap = true; private look: [number, number] | null = null
  private talk = new Map<string, number>(); private births = new Map<string, number>(); private known: Set<string> | null = null
  private pan = { x: 0, y: 0 }; private zm = 1; private w = 1204; private h = 900; private mq = matchMedia('(prefers-reduced-motion: reduce)')
  private held: { x: number; y: number; t: number } | null = null; private fling: [number, number] | null = null; moved = 0; private pd: { x: number; y: number } | null = null
  v: View = { core: false, mood: 'idle', phase: '', beings: [], sectors: 1, sec: 0, far: false, panel: false, form: false, follow: true, visible: true }
  private off: (() => void)[] = []
  constructor(readonly canvas: HTMLCanvasElement, readonly layer: HTMLElement, readonly go: { travel(k: number): void; far(): void }) {
    this.g = new Engine(canvas)
    const on = (t: EventTarget, n: string, f: (e: any) => void, o?: AddEventListenerOptions) => { t.addEventListener(n, f, o); this.off.push(() => t.removeEventListener(n, f, o)) }
    on(window, 'pointermove', (e) => { const r = canvas.getBoundingClientRect(); this.g.ptr = { x: e.clientX - r.left, y: e.clientY - r.top, on: true }; if (this.g.follow) this.g.touch() })
    on(window, 'keydown', () => this.g.touch()); on(this.mq, 'change', () => this.run()); on(document, 'visibilitychange', () => this.run())
    on(canvas.parentElement!, 'wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004), e) }, { passive: false })
    const ro = new ResizeObserver(() => { if (canvas.clientWidth && (canvas.clientWidth !== this.w || canvas.clientHeight !== this.h)) { this.w = canvas.clientWidth; this.h = canvas.clientHeight; this.snap = true; this.lay() } }); ro.observe(canvas); this.off.push(() => ro.disconnect())
  }
  get ok() { return !!this.g.gl }
  destroy() { cancelAnimationFrame(this.raf); this.off.forEach((f) => f()); this.g.gl?.getExtension('WEBGL_lose_context')?.loseContext() }
  /** Newcomers are born from the core, one after another. Returns when each one is complete. */
  set(v: View) {
    const old = this.v; this.v = v
    if (!this.g.chars.length) { this.w = this.canvas.clientWidth || this.w; this.h = this.canvas.clientHeight || this.h; this.g.add({ rings: 4, sec: 0, life: v.core ? 1 : 0 }); this.g.lit = v.core ? 1 : 0 }
    if (v.sec !== old.sec || v.far !== old.far || v.panel !== old.panel) { this.zm = 1; this.pan = { x: 0, y: 0 } }
    if (v.phase === 'waking' && old.phase !== 'waking') { this.g.chars[0].wk = 0; this.known = this.known || new Set() }
    if (v.phase !== 'born') this.look = null
    this.lay(); if (v.visible !== old.visible || !this.raf) this.run()
  }
  expect(ids: string[], wait = 0.3) { ids.forEach((id, i) => this.births.set(id, wait + i * 1.3)) }
  forget() { this.g.chars.slice(1).forEach((c: any) => { c.ts = 0; c.gone = true }); this.A = {}; this.snap = true; this.talk.clear(); this.g.links = []; this.g.sent = [] }
  /** One sends something to the other. Two agents get a link for it, which stays a little after the last word. */
  pulse(a: string, b: string) {
    if (!this.v.core || a === b) return
    if (a !== 'orbit' && b !== 'orbit') { const k = [a, b].sort().join(' '); this.talk.set(k, performance.now() + 9000); setTimeout(() => { if (this.g.chars.length) this.lay() }, 9100); this.lay() }
    this.g.send(a, b)
  }
  /** Links between agents: those who share a goal, and those who just talked. */
  private bind() {
    const g = this.g, now = performance.now(), want = new Set((this.v.links || []).map((l) => [...l].sort().join(' ')))
    for (const [k, t] of this.talk) if (t > now) want.add(k); else this.talk.delete(k)
    for (const l of g.links) l.on = this.v.core && want.delete(`${l.a} ${l.b}`)
    if (this.v.core) for (const k of want) { const [a, b] = k.split(' '); g.links.push({ a, b, g: 0, on: true }) }
  }
  hover(id: string, on: boolean) { if (this.A[id]) this.A[id].hot = on }
  poke() { if (this.moved > 6) { this.moved = 0; return false } const m = this.g.chars[0]; m.vp = this.v.core ? 9 : 4; if (!this.v.core) m.burst = 0.3; return true }

  private spot(i: number, n: number) {
    const L = n > 4 ? [15, 40, 65] : [22, 60], R = n > 5 ? [15, 40, 65] : [22, 60], r = i >> 1; return i === 4 ? [13, L[2]] : i === 5 ? [87, R[2]] : i % 2 ? [87, R[r]] : [13, L[r]] }
  /** How near the camera is to a sector, before the person zooms. */
  private near() { return 0.9 * Math.min(1, Math.max(0.5, (this.w - (this.v.panel ? 404 : 0)) / this.w + 0.08)) }
  /** More than six stand in columns on both sides of the core, inside what the window shows. The number of columns is the one that leaves them largest with a name that can be read. */
  private crowd(n: number) {
    const w = this.w, h = this.h - TOP, z = this.near(), free = w - (this.v.panel ? 404 : 0), inner = this.core(n) * 0.5, wide = this.half() - inner, up = (h * 0.4 - 48) / z, down = (h * 0.6 - (free < 780 ? 150 : 90)) / z, side = Math.ceil(n / 2)
    let best = { cols: 1, rows: side, size: 0, cw: wide, ch: (up + down) / side, inner, top: 0 }
    for (let cols = 1; cols <= side && (cols === 1 || (wide / cols) * z >= 52); cols++) { const rows = Math.ceil(side / cols), cw = wide / cols, label = (cw * z < 118 ? 20 : 44) / z, ch = Math.min((up + down) / rows, 156 * 0.78 + label + 24), size = Math.min(156, cw * 1.05, (ch - label) / 0.78); if (size > best.size) best = { cols, rows, size, cw, ch, inner, top: 0 } }
    const all = best.rows * best.ch; return { ...best, size: Math.max(26, best.size), top: Math.max(-up, Math.min(-all / 2, down - all)) }
  }
  /** Half the width a team can use, and the size of the core, which makes room when many stand around it. */
  private half() { return Math.min(this.w * 0.54, ((this.w - (this.v.panel ? 404 : 0)) / 2 - 8) / this.near()) }
  private core(n = 0) { const s = Math.min(Math.max(460, this.h * 0.47), this.w * 0.5, this.h * 0.56); return n > 6 ? Math.min(s, this.half() * 0.74) : s }
  private centre(k: number) { const p = place(k); return { x: p[0] * this.w, y: p[1] * (this.h - TOP) } }
  private view() {
    const { w } = this, h = this.h - TOP, v = this.v, free = w - (v.panel ? 404 : 0), pan = this.pan
    if (v.far) {
      const P = Array.from({ length: v.sectors }, (_, k) => this.centre(k)), X = P.map((p) => p.x), Y = P.map((p) => p.y), a = Math.min(...X), b = Math.max(...X), c = Math.min(...Y), d = Math.max(...Y)
      return { x: (a + b) / 2 + pan.x, y: (c + d) / 2 + pan.y, z: Math.min(0.56, free / (b - a + w * 0.98), (h - 250) / (d - c + h * 0.72)), ox: free / 2, oy: TOP + 54 + (h - 220) / 2 }
    }
    const p = this.centre(v.sec), f = v.phase === 'born' ? this.look : null
    return { x: p.x + pan.x + (f ? f[0] : 0), y: p.y + pan.y + (f ? f[1] : 0), z: (v.phase === 'waking' ? 1.12 : !v.core ? 1.02 : f ? 0.98 : 0.9) / 0.9 * this.near() * this.zm, ox: free / 2, oy: TOP + h * 0.4 }
  }
  private lay() {
    const g = this.g, v = this.v, { w } = this, h = this.h - TOP, m = g.chars[0]; if (!m) return
    const home = this.centre(v.sec), K = g.cam; g.follow = v.follow
    m.want = v.core ? v.mood : 'asleep'; m.sec = v.sec; m.tx = home.x; m.ty = home.y; m.ts = this.core(v.beings.filter((x) => x.sec === v.sec).length); m.tlife = v.core ? 1 : 0
    for (let k = 0; k < v.sectors; k++) { const c = this.centre(k); const n = (g.nodes[k] ||= { g: 0, up: k < 2 ? 0 : k - 2, c: g.add({ node: true, rings: 2, tint: '#2f80ff', form: 0, open: 0.75, s: 0 }) }); n.x = n.c.x = n.c.tx = c.x; n.y = n.c.y = n.c.ty = c.y; n.on = v.core; n.c.ts = v.core && k !== v.sec ? 170 : 0; n.c.want = 'idle' }
    g.nodes.slice(v.sectors).forEach((n: any) => { n.on = false; n.c.ts = 0 })
    const seen = new Set<string>(), teams = new Map<number, Being[]>(); for (const t of v.beings) teams.set(t.sec, [...(teams.get(t.sec) || []), t])
    const packs = new Map([...teams].filter(([, x]) => x.length > 6).map(([k, x]) => [k, this.crowd(x.length)]))
    for (const [, mates] of teams) for (const [i, t] of mates.entries()) {
      const q = packs.get(t.sec), at = i >> 1, p = q ? [50 + (((i % 2 ? 1 : -1) * (q.inner + q.cw * (q.cols - 0.5 - (at % q.cols)))) / w) * 100, 40 + ((q.top + Math.floor(at / q.cols) * q.ch + q.size * 0.4) * 100) / h] : this.spot(i, mates.length), c0 = this.centre(t.sec); let c = this.A[t.id]; seen.add(t.id)
      if (!c) { c = this.A[t.id] = g.add({ id: t.id, rings: 2, tint: t.tint, x: c0.x, y: c0.y }); const wait = this.births.get(t.id); if (wait !== undefined && !this.mq.matches) { c.bn = -wait; this.snap = false } else if (this.snap === false) { c.x = c0.x; c.y = c0.y } this.births.delete(t.id) }
      c.many = mates.length > 4; c.sec = t.sec; c.tint = t.tint; c.want = t.mood; c.tx = c0.x + ((p[0] - 50) / 100) * w; c.ty = c0.y + ((p[1] - 40) / 100) * h; c.ts = !v.core ? 0 : q ? q.size : mates.length > 4 ? 156 : 178; c.room = q ? q.cw : 0
      if (c.bn !== null) this.look = [(c.tx - c0.x) * 0.16, (c.ty - c0.y) * 0.12]
    }
    for (const id of Object.keys(this.A)) if (!seen.has(id)) { this.A[id].ts = 0; this.A[id].gone = true; if (this.A[id].s < 1) delete this.A[id] }
    g.chars = g.chars.filter((c: any) => !(c.gone && c.s < 1))
    this.bind()
    const t = this.view(); K.tx = t.x; K.ty = t.y; K.tz = t.z; K.tox = t.ox; K.toy = t.oy
    if (this.snap) { this.snap = false; Object.assign(K, { x: t.x, y: t.y, z: t.z, ox: t.ox, oy: t.oy, vx: 0, vy: 0, vz: 0, vox: 0, voy: 0 }); g.nodes.forEach((n: any) => { n.g = n.on ? 1 : 0 }); g.chars.forEach((c: any) => { if (c.bn !== null || c.wk !== null) return; c.x = c.tx; c.y = c.ty; c.s = c.ts; c.vx = c.vy = c.vs = 0; c.life = c.tlife; c.grow = c.ts > 0 ? 1 : 0 }); if (m.wk === null) g.lit = v.core ? 1 : 0 }
    if (this.mq.matches || !this.raf) this.still()
  }
  private still() { if (!this.v.visible) return; this.g.step(0, true); this.g.draw(true); this.labels() }
  private run() {
    cancelAnimationFrame(this.raf); this.raf = 0; const g = this.g; if (!this.ok || !this.v.visible || document.hidden || !g.chars.length) return
    if (this.mq.matches) return this.still()
    let last = 0, acc = 0, n = 0
    const loop = (now: number) => { this.raf = requestAnimationFrame(loop); if (now - last < 12) return; const dt = Math.min(0.05, (now - last) / 1000); last = now; g.step(dt, false); g.draw(false); this.labels(); acc += dt; if (++n === 40) { if (acc / n > 0.045 && g.scale > 0.5) g.scale *= 0.82; acc = n = 0 } }
    loop(performance.now())
  }
  private labels() {
    const g = this.g, { w, h, v } = this; g.project(); const K = g.cam, near = Math.min(1, Math.max(0, (K.z - (v.far ? 0.54 : 0.44)) / 0.08)), formW = Math.max(350, Math.min(600, w - 480))
    const put = (e: HTMLElement, x: number, y: number, o: number) => { e.style.transform = `translate(${x.toFixed(1)}px,${(y - TOP).toFixed(1)}px)`; e.style.opacity = o.toFixed(2); e.style.visibility = o < 0.05 ? 'hidden' : 'visible' }
    this.layer.querySelectorAll<HTMLElement>('[data-at]').forEach((e) => {
      const [k, id] = e.dataset.at!.split(':')
      if (k === 'core') { const m = g.chars[0], d = m.S * 0.7; e.style.width = e.style.height = `${d}px`; put(e, m.X - d / 2, m.Y - d / 2, v.far ? 0 : 1); return }
      if (k === 'sec') { const n = g.nodes[+id]; if (!n) return; const W = w * 0.8 * K.z, H = (h - TOP) * 0.86 * K.z; e.style.width = `${W}px`; e.style.height = `${H}px`; put(e, n.X - W / 2, n.Y - H * 0.46, v.far ? (1 - near) * n.g : 0); return }
      const c = this.A[id]; if (!c) { e.style.visibility = 'hidden'; return }
      const show = near * (c.bn !== null ? Math.min(1, Math.max(0, (c.bn - 4) * 1.4)) : c.ts > 0 ? 1 : 0) * Math.max(0, Math.min(1, (900 - Math.hypot(c.X - K.ox, c.Y - K.oy)) / 120))
      if (k === 'ask') { const right = c.X > K.ox; if (c.many) { put(e, Math.max(14, Math.min(w - 250, right ? c.X - c.S * 0.45 - 236 : c.X + c.S * 0.45)), Math.max(TOP + 50, Math.min(c.Y - 50, h - e.offsetHeight - 130)), show); return } const x = right ? Math.max(c.X - 118, w / 2 + formW / 2 - 12) : Math.min(c.X - 118, w / 2 - formW / 2 - 224); put(e, Math.max(14, Math.min(w - 250, x)), Math.min(c.Y + c.S * 0.37 + 58, h - e.offsetHeight - (right ? 20 : 90)), show); return }
      const W = c.room ? Math.min(190, c.room * K.z) : 190; e.style.width = `${W.toFixed(0)}px`; e.classList.toggle('tight', W < 118); e.style.paddingTop = `${(c.S * 0.74).toFixed(1)}px`; put(e, c.X - W / 2, c.Y - c.S * 0.37, show)
    })
  }
  zoom(f: number, e?: { clientX: number; clientY: number }) {
    const v = this.v; if (!v.core || v.form || v.phase) return
    if (v.far) { if (f > 1.02) this.go.travel(this.nearest(e)); return }
    const z = this.zm * f; if (z < 0.66) return this.go.far()
    this.zm = Math.min(1.7, z); this.lay()
  }
  private nearest(e?: { clientX: number; clientY: number }) { const g = this.g, r = this.canvas.getBoundingClientRect(), x = e ? e.clientX - r.left : g.cam.ox, y = e ? e.clientY - r.top : g.cam.oy; g.project(); let b = 0, d = 1e9; for (let k = 0; k < this.v.sectors; k++) { const l = Math.hypot(g.nodes[k].X - x, g.nodes[k].Y - y); if (l < d) { d = l; b = k } } return b }
  panStart = (e: PointerEvent) => { if (!this.v.core || this.v.phase) return; this.pd = { x: e.clientX, y: e.clientY }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }
  panMove = (e: PointerEvent) => { const d = this.pd, K = this.g.cam; if (!d) return; const dx = (e.clientX - d.x) / K.z, dy = (e.clientY - d.y) / K.z; d.x = e.clientX; d.y = e.clientY; this.pan = { x: this.pan.x - dx, y: this.pan.y - dy }; K.x -= dx; K.y -= dy; this.lay() }
  panEnd = () => { if (!this.pd) return; this.pd = null; const c = (x: number, m: number) => Math.max(-m, Math.min(m, x)), far = this.v.far; if (!far) { const k = this.nearest(); if (k !== this.v.sec) return this.go.travel(k) } this.pan = { x: c(this.pan.x, this.w * (far ? 0.6 : 0.4)), y: c(this.pan.y, this.h * (far ? 0.6 : 0.4)) }; this.lay() }
  grab = (e: PointerEvent) => { const m = this.g.chars[0]; m.held = true; m.wx = m.wy = 0; this.held = { x: e.clientX, y: e.clientY, t: e.timeStamp }; this.moved = 0; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }
  drag = (e: PointerEvent) => { const m = this.g.chars[0], a = this.held; if (!a) return; const dx = e.clientX - a.x, dy = e.clientY - a.y, dt = Math.max(0.008, (e.timeStamp - a.t) / 1000); this.moved += Math.abs(dx) + Math.abs(dy); m.G = mul(mul(rx(dy * 0.009), ry(dx * 0.009)), m.G); this.fling = [(dx * 0.009) / dt, (dy * 0.009) / dt]; this.held = { x: e.clientX, y: e.clientY, t: e.timeStamp }; if (this.mq.matches) this.still() }
  drop = () => { const m = this.g.chars[0]; if (!this.held) return; this.held = null; m.held = false; const f = this.fling; if (this.moved > 6 && f && !this.mq.matches) { const c = (x: number) => Math.max(-9, Math.min(9, x)); m.wx = c(f[0]); m.wy = c(f[1]) } this.fling = null }
}
