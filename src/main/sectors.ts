// Every sector is a workspace of its own: its orchestrator, agents, projects, log, memory, settings and skills.
// Nothing passes between two teams. This is the only place that knows more than one of them, so links between
// sectors belong here: a team should only ever hear of another one through its Host.
import fs from 'node:fs'
import path from 'node:path'
import { PERMITS, isBusy, pending, SECTOR_KEYS, type Mood, type SectorConfig, type SectorView, type Settings, type Space } from '../shared'
import { Skills } from './skills'
import { clip, id, readJson, writeJson } from './store'
import { Team } from './team'

export interface Sector { id: string; name: string; config: SectorConfig; team: Team; skills: Skills }
export interface SectorsHost {
  /** What is the same in every sector. */
  settings(): Settings; local(): { url: string; key: string }
  changed(): void; pulse(from: string, to: string): void
  notify(title: string, body: string, screen: string, agent: string | undefined, sector: string): void
}
interface Saved { here: string; sectors: { id: string; name: string; config: SectorConfig }[] }
/** How boards were saved up to version 0.6: one team, with a sector written on each agent. */
type OldSpace = Partial<Space> & { sectors?: { id: string; name: string }[] }

export const freshConfig = (): SectorConfig => ({ reviewPlans: false, direct: true, allow: PERMITS.filter((x) => x.start).map((x) => x.id), bypass: false, recipes: [], localModel: '', limits: { loops: true, spend: true, silent: true, dayUsd: 10 }, mcp: [], skills: [] })
const FIRST = 'main', OWN = ['space.json', 'events.jsonl', 'agents', 'skills', 'skill-shelf', 'orbit', 'projects']

export class Sectors {
  list: Sector[] = []
  private at = ''; private models: string[] = []
  constructor(private data: string, private host: SectorsHost) {}

  get here(): Sector { return this.list.find((s) => s.id === this.at) || this.list[0] }
  get running() { return this.list.some((s) => s.team.running) }
  private get(sid: string) { const s = this.list.find((x) => x.id === sid); if (!s) throw new Error('That sector is gone.'); return s }
  /** The first sector keeps the place everything had before sectors were separate. */
  private dir(sid: string) { return sid === FIRST ? this.data : path.join(this.data, 'sectors', sid) }
  private get file() { return path.join(this.data, 'sectors.json') }

  async load(old: { path: string }[] = [], before: Partial<SectorConfig> = {}) {
    let saved = readJson<Saved | null>(this.file, null); const first = !saved?.sectors?.length
    if (first) { saved = this.split(before); writeJson(this.file, saved) }
    this.trim(saved!.sectors.map((s) => s.id))
    this.list = saved!.sectors.map((s) => this.open(s.id, s.name, s.config)); this.at = saved!.here
    for (const s of this.list) await s.team.load(first && s.id === FIRST ? old : [])
  }
  private open(sid: string, name: string, saved: Partial<SectorConfig>): Sector {
    const base = freshConfig(), config: SectorConfig = { ...base, ...saved, limits: { ...base.limits, ...saved.limits } }, dir = this.dir(sid)
    const s = { id: sid, name, config } as Sector
    s.team = new Team(dir, {
      settings: () => this.settings(s), local: () => this.host.local(), changed: () => this.host.changed(),
      pulse: (a, b) => { if (this.here === s) this.host.pulse(a, b) },
      notify: (title, body, screen, agent) => this.host.notify(this.list.length > 1 ? `${s.name}: ${title}` : title, body, screen, agent, s.id),
      permit: (ids) => { config.allow = [...new Set([...config.allow, ...ids])]; this.save() },
      isPrivate: (pid) => this.list.some((x) => x.team.space.projects.some((r) => r.id === pid && r.localOnly))
    })
    s.skills = new Skills(dir, () => config, () => { this.save(); this.host.changed() })
    return s
  }
  save() { writeJson(this.file, { here: this.here.id, sectors: this.list.map(({ id, name, config }) => ({ id, name, config })) } satisfies Saved) }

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

  settings(s = this.here): Settings { return { ...this.host.settings(), ...s.config } }
  /** Changes the settings that belong to the sector on screen. */
  configure(v: Partial<Settings>) { const c = this.here.config as any; for (const k of SECTOR_KEYS) if (v[k] !== undefined && k !== 'skills') c[k] = v[k]; this.save(); if (v.allow || v.bypass !== undefined) this.here.team.recheck(); this.host.changed() }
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

  view(): SectorView[] {
    return this.list.map(({ id, name, team: { space: p } }) => ({
      id, name, awake: !!p.brain, busy: p.agents.some(isBusy) || p.core.state === 'thinking', waiting: p.asks.length + p.agents.reduce((n, a) => n + pending(a).length, 0),
      agents: p.agents.map((a) => ({ id: a.id, tint: a.tint, mood: (p.brain || isBusy(a) ? a.mood : 'asleep') as Mood }))
    }))
  }
  get asks() { return this.list.reduce((n, s) => n + s.team.space.asks.length, 0) }
  async survey() { for (const s of this.list) await s.team.survey() }
  async shutdown() { await Promise.all(this.list.map((s) => s.team.shutdown())); if (this.list.length) this.save() }
}
const pick = (v: Partial<SectorConfig>): Partial<SectorConfig> => Object.fromEntries(SECTOR_KEYS.filter((k) => v[k] !== undefined).map((k) => [k, v[k]]))
