// Every sector is a workspace of its own: its orchestrator, agents, projects, log, memory, settings and skills.
// Nothing passes between two teams. This is the only place that knows more than one of them, so links between
// sectors belong here: a team should only ever hear of another one through its Host.
import fs from 'node:fs'
import http from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import { PALETTE, PERMITS, isBusy, pending, SECTOR_KEYS, tokensUsed, type Mood, type SectorConfig, type SectorView, type Settings, type Space, type Trigger } from '../shared'
import type { Snap } from './home'
import { Skills } from './skills'
import { clip, id, readJson, writeJson } from './store'
import { Team } from './team'

export interface Sector { id: string; name: string; config: SectorConfig; team: Team; skills: Skills }
export interface SectorsHost {
  /** What is the same in every sector. */
  settings(): Settings; local(): { url: string; key: string }
  changed(): void; pulse(from: string, to: string): void
  notify(title: string, body: string, screen: string, agent: string | undefined, sector: string): void
  /** Keeps an address out of plain sight on the disk, where this computer can. */
  seal?(text: string): string; unseal?(sealed: string): string
}
interface Saved { here: string; sectors: { id: string; name: string; config: SectorConfig }[]; call?: { port: number; token: string } }
/** How boards were saved up to version 0.6: one team, with a sector written on each agent. */
type OldSpace = Partial<Space> & { sectors?: { id: string; name: string }[] }

export const freshConfig = (): SectorConfig => ({ reviewPlans: false, direct: true, allow: PERMITS.filter((x) => x.start).map((x) => x.id), bypass: false, rules: '', triggers: [], recipes: [], localModel: '', limits: { loops: true, spend: true, silent: true, dayUsd: 10, tokens: { h5: 0, day: 0, week: 0, month: 0 } }, mcp: [], skills: [] })
const FIRST = 'main', OWN = ['space.json', 'events.jsonl', 'agents', 'skills', 'skill-shelf', 'orbit', 'projects']

export class Sectors {
  list: Sector[] = []
  private at = ''; private models: string[] = []; private call: Saved['call']; private server: http.Server | null = null
  constructor(private data: string, private host: SectorsHost) {}

  get here(): Sector { return this.list.find((s) => s.id === this.at) || this.list[0] }
  get running() { return this.list.some((s) => s.team.running) }
  private get(sid: string) { const s = this.list.find((x) => x.id === sid); if (!s) throw new Error('That sector is gone.'); return s }
  /** The first sector keeps the place everything had before sectors were separate. */
  /** Where a sector keeps its files. */
  dir(sid: string) { return sid === FIRST ? this.data : path.join(this.data, 'sectors', sid) }
  private get file() { return path.join(this.data, 'sectors.json') }

  async load(old: { path: string }[] = [], before: Partial<SectorConfig> = {}) {
    let saved = readJson<Saved | null>(this.file, null); const first = !saved?.sectors?.length
    if (first) { saved = this.split(before); writeJson(this.file, saved) }
    this.trim(saved!.sectors.map((s) => s.id))
    this.list = saved!.sectors.map((s) => this.open(s.id, s.name, s.config)); this.at = saved!.here; this.call = saved!.call
    for (const s of this.list) await s.team.load(first && s.id === FIRST ? old : [])
    await this.listen()
  }
  private open(sid: string, name: string, saved: Partial<SectorConfig>): Sector {
    const base = freshConfig(), config: SectorConfig = { ...base, ...saved, limits: { ...base.limits, ...saved.limits, tokens: { ...base.limits.tokens, ...saved.limits?.tokens } } }, dir = this.dir(sid)
    const s = { id: sid, name, config } as Sector
    s.team = new Team(dir, {
      settings: () => this.settings(s), local: () => this.host.local(), changed: () => this.host.changed(), where: () => ({ sector: s.name, sectors: this.list.length }),
      pulse: (a, b) => { if (this.here === s) this.host.pulse(a, b) },
      notify: (title, body, screen, agent) => this.host.notify(this.list.length > 1 ? `${s.name}: ${title}` : title, body, screen, agent, s.id),
      permit: (ids) => { config.allow = [...new Set([...config.allow, ...ids])]; this.save() }, unseal: (x) => (this.host.unseal ? this.host.unseal(x) : x),
      isPrivate: (pid) => this.list.some((x) => x.team.space.projects.some((r) => r.id === pid && r.localOnly))
    })
    s.skills = new Skills(dir, () => config, () => { this.save(); this.host.changed() })
    return s
  }
  save() { writeJson(this.file, { here: this.here.id, sectors: this.list.map(({ id, name, config }) => ({ id, name, config })), call: this.call } satisfies Saved) }

  // ---- moving in from version 0.6 ------------------------------------------------------------

  /** Gives each old sector its own files. Safe to run again if it was cut short. */
  private split(before: Partial<SectorConfig>): Saved {
    const file = path.join(this.data, 'space.json'), old = readJson<OldSpace>(file, {}), config = { ...freshConfig(), ...pick(before) }, sectors = old.sectors?.length ? old.sectors : [{ id: FIRST, name: 'Core' }]
    if (old.agents?.length) fs.copyFileSync(file, path.join(this.data, 'space.before-sectors.json'))
    const known = new Set(sectors.map((s) => s.id)), home = known.has(FIRST) ? FIRST : sectors[0].id
    // The first sector is always the one that lives in the old place.
    const out = sectors.map((s) => ({ id: s.id === home ? FIRST : s.id, name: s.name, config: s.id === home ? config : { ...freshConfig(), localModel: config.localModel } }))
    for (const s of out) {
      if (s.id === FIRST) continue
      const agents = (old.agents || []).filter((a) => (a as any).sector === s.id); if (!agents.length) continue
      const mine = new Set(agents.map((a) => a.id)), names = new Set(agents.map((a) => a.name)), projects = new Set(agents.flatMap((a) => [...a.projects, ...a.work.map((w) => w.project)])), tasks = (old.tasks || []).filter((t) => mine.has(t.agent)), kept = new Set(tasks.map((t) => t.id))
      const dir = this.dir(s.id), copies = path.join(this.data, 'agents')
      for (const a of agents) { const from = path.join(copies, a.id), to = path.join(dir, 'agents', a.id); if (fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 }); fs.renameSync(from, to) } }
      // They keep what they were given: skills and tool servers.
      s.config = structuredClone(config); const skills = path.join(this.data, 'skills'); if (fs.existsSync(skills)) fs.cpSync(skills, path.join(dir, 'skills'), { recursive: true })
      writeJson(path.join(dir, 'space.json'), {
        projects: (old.projects || []).filter((r) => projects.has(r.id)),
        // An engine files a session under its folder, and that has moved.
        agents: agents.map(({ sector: _, ...a }: any) => ({ ...a, session: undefined, context: 0 })),
        tasks: tasks.map((t) => ({ ...t, deps: t.deps.filter((d) => kept.has(d)) })), schedules: (old.schedules || []).filter((x) => mine.has(x.agent)),
        messages: (old.messages || []).filter((m) => mine.has(m.from) || mine.has(m.to)), memories: (old.memories || []).filter((m) => names.has(m.from)), feed: (old.feed || []).filter((n) => mine.has(n.who))
      })
    }
    // Only when the list itself was lost: workspaces that are still on the disk come back.
    const rooms = path.join(this.data, 'sectors'), left = fs.existsSync(rooms) ? fs.readdirSync(rooms).filter((d) => !out.some((s) => s.id === d) && fs.existsSync(path.join(rooms, d, 'space.json'))) : []
    for (const d of left) out.push({ id: d, name: `Sector ${out.length + 1}`, config: freshConfig() })
    return { here: FIRST, sectors: out }
  }
  /** Takes out of the first sector what now lives in another one. */
  private trim(ids: string[]) {
    const file = path.join(this.data, 'space.json'), old = readJson<OldSpace>(file, {}); if (!old.sectors) return
    const gone = new Set((old.agents || []).filter((a) => (a as any).sector !== FIRST && ids.includes((a as any).sector)).map((a) => a.id)), names = new Set((old.agents || []).filter((a) => gone.has(a.id)).map((a) => a.name)), { sectors: _, ...rest } = old
    const tasks = (old.tasks || []).filter((t) => !gone.has(t.agent)), kept = new Set(tasks.map((t) => t.id))
    writeJson(file, { ...rest, plan: gone.size ? null : old.plan, agents: (old.agents || []).filter((a) => !gone.has(a.id)).map(({ sector: _s, ...a }: any) => a), tasks: tasks.map((t) => ({ ...t, deps: t.deps.filter((d) => kept.has(d)) })), schedules: (old.schedules || []).filter((x) => !gone.has(x.agent)), messages: (old.messages || []).filter((m) => !gone.has(m.from) && !gone.has(m.to)), memories: (old.memories || []).filter((m) => !names.has(m.from)), feed: (old.feed || []).filter((n) => !gone.has(n.who)) })
  }

  // ---- sectors -------------------------------------------------------------------------------

  visit(sid: string) { this.get(sid); this.at = sid; this.save(); this.host.changed() }
  /** Opens an empty workspace and goes there. */
  async add(name = '') {
    const s = this.open(id(), clip(name.trim() || this.free(), 24), { ...freshConfig(), localModel: this.models[0] || this.here.config.localModel })
    await s.team.load(); this.list.push(s); this.visit(s.id); return s
  }
  private free() { for (let i = this.list.length + 1; ; i++) if (!this.list.some((s) => s.name === `Sector ${i}`)) return `Sector ${i}` }
  rename(sid: string, name: string) { const s = this.get(sid); if (name.trim()) s.name = clip(name.trim(), 24); this.save(); this.host.changed() }
  remove(sid: string) {
    const s = this.get(sid), dir = this.dir(sid)
    if (this.list.length < 2) throw new Error('Orbit needs at least one sector.')
    if (s.team.space.agents.length) throw new Error('Remove its agents first.')
    if (s.team.running) throw new Error('Orbit is still working there. Stop it first.')
    s.team.letGo(); this.list = this.list.filter((x) => x !== s); if (this.at === sid) this.at = this.list[0].id; this.save()
    if (sid === FIRST) for (const f of OWN) fs.rmSync(path.join(dir, f), { recursive: true, force: true }); else fs.rmSync(dir, { recursive: true, force: true })
    this.host.changed()
  }

  /** Every sector's agents that were cut off go on. Returns how many. */
  pickUp(only?: 'crash') { return this.list.reduce((n, s) => n + s.team.pickUp(only), 0) }
  settings(s = this.here): Settings { return { ...this.host.settings(), ...s.config } }
  /** The same for the window, which never gets an address that was sealed. */
  shown(): Settings { const v = this.settings(); return { ...v, triggers: v.triggers.map(({ sealed: _, ...t }) => t) } }
  /** Changes the settings that belong to the sector on screen. */
  configure(v: Partial<Settings>) {
    const c = this.here.config as any
    // An address arrives once, when the person saves it. After that only its host is shown.
    if (v.triggers) v.triggers = v.triggers.slice(0, 20).map(({ url, ...t }): Trigger => {
      const was = this.here.config.triggers.find((x) => x.id === t.id), out: Trigger = { ...t, id: t.id || id(), name: clip(String(t.name || '').trim(), 60), prompt: clip(String(t.prompt || ''), 2000), hold: t.do === 'agent' && (t.on === 'call' || t.on === 'build' ? t.hold !== false : !!t.hold), sealed: was?.sealed, to: was?.to }
      if (url?.trim()) { let u: URL; try { u = new URL(url.trim()) } catch { throw new Error('That address is not complete. It starts with https://') } if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) throw new Error('Use an address that starts with https://'); out.sealed = this.host.seal ? this.host.seal(u.href) : u.href; out.to = u.host }
      if (out.do === 'send' && !out.sealed) throw new Error('Give the address to send to.')
      if (out.do === 'agent' && !this.here.team.space.agents.some((a) => a.id === out.agent)) throw new Error('Choose the agent that gets the work.')
      if (out.do === 'send') { out.agent = undefined; out.hold = false } else { out.sealed = out.to = undefined }
      return out
    })
    if (v.chief) { const name = clip(String(v.chief.name || '').trim(), 24); if (this.here.team.space.agents.some((a) => a.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already someone called ${name}.`); v.chief = { name: name.toLowerCase() === 'orbit' ? '' : name, tint: PALETTE.some((x) => x[0] === v.chief!.tint) ? v.chief.tint : '' } }
    for (const k of SECTOR_KEYS) if (v[k] !== undefined && k !== 'skills') c[k] = v[k]
    if (v.limits) c.limits = { ...freshConfig().limits, ...v.limits, tokens: { ...freshConfig().limits.tokens, ...v.limits.tokens } }
    this.save(); if (v.allow || v.bypass !== undefined) this.here.team.recheck(); if (v.triggers) void this.listen(); this.host.changed()
  }

  // ---- calls from this computer --------------------------------------------------------------

  /** The address a script on this computer can post to, for the sector on screen. Empty while no trigger waits for calls. */
  get callUrl() { return this.server && this.call ? `http://127.0.0.1:${this.call.port}/call/${this.call.token}/${this.here.id}` : '' }
  /** Listens on this computer only, and only while a trigger waits for calls. A call must carry the secret part of the address. */
  async listen() {
    const want = this.list.some((s) => s.config.triggers.some((t) => t.active && t.on === 'call'))
    if (!want) { this.server?.close(); this.server = null; return }
    if (this.server) return
    this.call ||= { port: 0, token: randomBytes(18).toString('hex') }
    const srv = http.createServer((q, r) => {
      const [, kind, token, sid] = (q.url || '').split('?')[0].split('/'), s = this.list.find((x) => x.id === sid), a = Buffer.from(token || ''), b = Buffer.from(this.call!.token), end = (code: number, text: string) => { r.writeHead(code, { 'content-type': 'text/plain' }); r.end(text) }
      if (q.method !== 'POST' || kind !== 'call' || a.length !== b.length || !timingSafeEqual(a, b) || !s) { q.resume(); return end(404, 'Not found\n') }
      let body = '', over = false; q.setEncoding('utf8'); q.on('data', (d: string) => { if (body.length + d.length > 20_000) over = true; else body += d })
      q.on('end', () => { if (over) return end(413, 'Too long\n'); s.team.emit('call', 'A program on this computer called Orbit', body.trim() || '(no text)'); end(200, 'ok\n') })
    })
    const open = (port: number) => new Promise<boolean>((ok) => { srv.once('error', () => ok(false)); srv.listen(port, '127.0.0.1', () => ok(true)) })
    if (!(this.call.port && await open(this.call.port)) && !await open(0)) return
    this.call.port = (srv.address() as any).port; this.server = srv; srv.unref(); this.save(); this.host.changed()
  }
  /** The models the local address offers now. A sector whose model is gone takes the first one. */
  offer(models: string[]) { this.models = models; if (!models.length) return; for (const s of this.list) if (!models.includes(s.config.localModel)) s.config.localModel = models[0]; this.save() }
  /** Where code may go is a promise about the project, so it holds in every sector. The rest belongs to this one. */
  setProject(pid: string, v: { localOnly?: boolean; check?: string; again?: boolean }) {
    const { localOnly, ...own } = v
    if (localOnly !== undefined) {
      const out = localOnly ? this.list.flatMap((s) => s.team.outside(pid).map((n) => (s === this.here ? n : `${n} in ${s.name}`))) : []; if (out.length) throw new Error(`Move ${out.join(', ')} to the local model first.`)
      for (const s of this.list) if (s.team.space.projects.some((r) => r.id === pid)) s.team.setProject(pid, { localOnly })
    }
    if (Object.keys(own).length) this.here.team.setProject(pid, own)
  }

  /** Brings a backup from the Orbit folder back. It adds and updates, and never removes anything. Says what it could not bring back. */
  async restore(snap: Snap): Promise<string[]> {
    const notes: string[] = [], back = this.at, text = (x: unknown, n: number) => clip(String(x ?? ''), n)
    for (const v of (snap.sectors || []).slice(0, 12)) {
      let s = this.list.find((x) => x.id === v.id) || this.list.find((x) => x.name === v.name)
      if (!s) { s = await this.add(text(v.name, 24)); notes.push(`The sector ${s.name} is open again.`) }
      // A backup never turns on bypass, and holds no address, tool server or skill.
      const c = (v.config || {}) as Partial<SectorConfig>, k = s.config, base = freshConfig()
      if (typeof c.reviewPlans === 'boolean') k.reviewPlans = c.reviewPlans; if (typeof c.direct === 'boolean') k.direct = c.direct; if (typeof c.rules === 'string') k.rules = text(c.rules, 8000)
      if (Array.isArray(c.allow)) k.allow = PERMITS.map((x) => x.id).filter((x) => c.allow!.includes(x))
      if (Array.isArray(c.recipes)) k.recipes = c.recipes.filter((r) => r && typeof r.text === 'string').slice(0, 30).map((r) => ({ id: text(r.id, 20) || id(), name: text(r.name, 60), text: text(r.text, 4000) }))
      if (c.limits && typeof c.limits === 'object') k.limits = { ...base.limits, ...k.limits, loops: c.limits.loops !== false, spend: c.limits.spend !== false, silent: c.limits.silent !== false, dayUsd: Math.max(0, +c.limits.dayUsd || 0), tokens: { ...base.limits.tokens, ...Object.fromEntries(Object.entries(c.limits.tokens || {}).filter(([n]) => n in base.limits.tokens).map(([n, x]) => [n, Math.max(0, +x || 0)])) } }
      if (c.chief && typeof c.chief === 'object') k.chief = { name: text((c.chief as any).name, 24), tint: PALETTE.some((x) => x[0] === (c.chief as any).tint) ? (c.chief as any).tint : '' }
      s.team.recheck()
      for (const a of Array.isArray(v.agents) ? v.agents : []) {
        const p = s.team.space, now = p.agents.find((x) => x.id === a.id) || p.agents.find((x) => x.name === a.name), name = text(a.name, 24) || 'An agent'
        const auto = a.auto === 'bypass' ? 'alone' : (['ask', 'edit', 'alone'] as const).find((x) => x === a.auto) || 'ask', own = { role: text(a.role, 30) || 'Developer', about: text(a.about, 4000), tint: text(a.tint, 9), capTokens: Math.max(0, +a.capTokens || 0), capUsd: Math.max(0, +a.capUsd || 0) }
        try {
          if (now) await s.team.edit(now.id, { ...own, ...(now.auto === 'bypass' ? {} : { auto }), ...(a.engine === now.engine && now.engine !== 'custom' ? { model: text(a.model, 80) } : {}) })
          else if (!['claude', 'codex', 'gemini', 'grok', 'cursor', 'local'].includes(a.engine)) notes.push(`${name} runs a command of its own, so it was not brought back. Generate it again.`)
          else if (typeof a.folder !== 'string' || !path.isAbsolute(a.folder) || !fs.existsSync(a.folder)) notes.push(`${name} was not brought back: its folder is not on this computer (${text(a.folder, 200)}).`)
          else { await s.team.generate({ ...own, auto, name, engine: a.engine as any, model: text(a.model, 80), folder: a.folder }); notes.push(`${name} is back in ${s.name}.`) }
        } catch (e: any) { notes.push(`${name} was not brought back: ${String(e?.message || e)}`) }
      }
      // Sub-agents find their leaders again by name, once everyone is back.
      for (const a of Array.isArray(v.agents) ? v.agents : []) { const p = s.team.space, me = p.agents.find((x) => x.name === a.name), lead = a.lead && p.agents.find((x) => x.name === a.lead); if (me && lead && me.boss !== lead.id) await s.team.edit(me.id, { boss: lead.id }).catch(() => {}) }
      const n = s.team.restoreMemories(v.memories); if (n) notes.push(`${n} ${n === 1 ? 'memory is' : 'memories are'} back in ${s.name}.`)
    }
    if (this.list.some((s) => s.id === back)) this.at = back
    this.save(); this.host.changed(); return notes
  }

  view(): SectorView[] {
    return this.list.map((s) => { const { id, name, team: { space: p } } = s, tokens = tokensUsed(p).day, cap = this.settings(s).limits.tokens?.day || 0; return {
      id, name, awake: !!p.brain, busy: p.agents.some(isBusy) || p.core.state === 'thinking', waiting: p.asks.length + p.agents.reduce((n, a) => n + pending(a).length, 0),
      agents: p.agents.map((a) => ({ id: a.id, name: a.name, tint: a.tint, boss: a.boss, mood: (p.brain || isBusy(a) ? a.mood : 'asleep') as Mood })),
      chief: p.brain?.model || '', orbit: s.config.chief?.name || 'Orbit', tint: s.config.chief?.tint || '', tokens, pct: cap ? Math.min(999, Math.round((tokens / cap) * 100)) : null
    } })
  }
  get asks() { return this.list.reduce((n, s) => n + s.team.space.asks.length, 0) }
  async survey() { for (const s of this.list) await s.team.survey() }
  async shutdown() { this.server?.close(); this.server = null; await Promise.all(this.list.map((s) => s.team.shutdown())); if (this.list.length) this.save() }
}
const pick = (v: Partial<SectorConfig>): Partial<SectorConfig> => Object.fromEntries(SECTOR_KEYS.filter((k) => v[k] !== undefined).map((k) => [k, v[k]]))
