// The Orbit folder: a place the person can open, read and back up. Orbit keeps a readable copy of its setup there
// (sectors, agents and their instructions, rules, memory, morning reports, pictures agents made) and dated backups
// that can be restored. The live data stays with the app; this folder never holds a key, a sealed address or a tool server.
import fs from 'node:fs'
import path from 'node:path'
import type { Agent, HomeBackup, Memory, Report, SectorConfig, Space } from '../shared'
import { readJson, writeJson } from './store'

export interface HomeSector { id: string; name: string; config: SectorConfig; space: Space; dir: string }
export interface HomeHost { sectors(): HomeSector[]; settings(): Record<string, unknown>; version: string }
const PROFILE = ['id', 'name', 'role', 'about', 'engine', 'model', 'auto', 'folder', 'tint', 'capTokens', 'capUsd', 'createdAt'] as const
export interface SavedAgent { id: string; name: string; role: string; about: string; engine: string; model: string; auto: string; folder: string; tint: string; capTokens: number; capUsd: number; createdAt: number; skills: string[]; /** The name of its leader, for a sub-agent. */ lead?: string }
export interface SavedSector { id: string; name: string; config: Partial<SectorConfig>; agents: SavedAgent[]; memories: Memory[] }
export interface Snap { orbit: 1; version: string; savedAt: number; settings: Record<string, unknown>; sectors: SavedSector[] }

/** A name that is safe as a folder on any computer. */
export const safe = (n: string) => n.replace(/[\/\\:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 60) || 'unnamed'
const day = (t: number) => new Date(t).toISOString().slice(0, 10), stamp = (t: number) => new Date(t).toISOString().replace(/[:.]/g, '-').slice(0, 19)
const README = `# Orbit folder

Orbit keeps a readable copy of your setup here, so you can look at it, back it up, or bring it to another computer.

- \`sectors/<sector>/agents/<agent>/\`: each agent's setup (\`agent.json\`) and the instructions it always follows (\`instructions.md\`).
- \`sectors/<sector>/sector.json\` and \`rules.md\`: the sector's permissions, limits and rules.
- \`sectors/<sector>/memory.md\`: what the team remembers, and its lessons.
- \`sectors/<sector>/reports/\`: the morning reports of the night shift.
- \`sectors/<sector>/files/\`: pictures agents made as proof. Put your own designs and notes here too: Orbit never deletes what it did not write.
- \`backups/\`: dated copies of the whole setup. Restore one in Orbit under Settings, General.

Orbit writes these files; it does not read your edits back. To change an agent, change it in Orbit.
Keys, web addresses of triggers and tool servers are never written here.
`

export class Home {
  private last = ''; private lastAt = 0
  constructor(private dir: () => string, private host: HomeHost) {}
  get path() { return this.dir() }

  /** Everything that can be brought back later, without anything secret. */
  snap(): Snap {
    return { orbit: 1, version: this.host.version, savedAt: Date.now(), settings: this.host.settings(), sectors: this.host.sectors().map((s) => {
      const { mcp: _m, skills, triggers, ...config } = s.config, names = new Map(skills.map((k) => [k.id, k.name]))
      return { id: s.id, name: s.name, config: { ...config, triggers: triggers.map(({ sealed: _s, to: _t, ...t }) => t) }, memories: s.space.memories.filter((m) => !m.lesson?.fresh),
        agents: s.space.agents.filter((a) => !a.temp).map((a) => ({ ...Object.fromEntries(PROFILE.map((k) => [k, a[k]])), skills: a.skills.map((k) => names.get(k) || '').filter(Boolean), lead: s.space.agents.find((x) => x.id === a.boss)?.name }) as SavedAgent) }
    }) }
  }

  /** Writes the readable copy. Only files Orbit wrote before are ever replaced or removed. */
  sync() {
    const root = this.dir(), snap = this.snap(), files = new Map<string, string | { copy: string }>(), json = (v: unknown) => JSON.stringify(v, null, 2) + '\n'
    files.set('README.md', README); files.set('settings.json', json(snap.settings))
    const taken = new Set<string>(), unique = (n: string, used: Set<string>) => { let x = safe(n); for (let i = 2; used.has(x.toLowerCase()); i++) x = `${safe(n)} ${i}`; used.add(x.toLowerCase()); return x }
    for (const s of this.host.sectors()) {
      const saved = snap.sectors.find((x) => x.id === s.id)!, base = `sectors/${unique(s.name, taken)}`, { rules, ...config } = saved.config, people = new Set<string>()
      files.set(`${base}/sector.json`, json({ id: s.id, name: s.name, orchestrator: s.space.brain, ...config }))
      files.set(`${base}/rules.md`, `# Rules of ${s.name}\n\n${rules?.trim() || 'No rules yet. Write them in Orbit under Settings, Rules and triggers.'}\n`)
      files.set(`${base}/memory.md`, memory(s.name, saved.memories, s.space))
      for (const a of saved.agents) { const d = `${base}/agents/${unique(a.name, people)}`, { about, ...rest } = a; files.set(`${d}/agent.json`, json({ orbitAgent: 1, ...rest, projects: projects(s.space, a.id) })); files.set(`${d}/instructions.md`, `# ${a.name}, ${a.role}\n\n${about.trim() || 'No instructions of its own yet.'}\n`) }
      for (const r of s.space.reports || []) files.set(`${base}/reports/${stamp(r.endedAt)}.md`, report(r, s.space))
      // Pictures agents made as proof are kept where the person can find them.
      const shots = path.join(s.dir, 'proof'); try { for (const f of fs.readdirSync(shots).slice(-200)) if (/^[\w.-]+\.(png|jpe?g|gif|webp)$/i.test(f)) files.set(`${base}/files/proof/${f}`, { copy: path.join(shots, f) }) } catch { /* none yet */ }
      fs.mkdirSync(path.join(root, base, 'files'), { recursive: true })
    }
    const mark = path.join(root, 'orbit.json'), was = readJson<{ files?: string[] }>(mark, {}).files || []
    for (const [rel, v] of files) {
      const to = path.join(root, rel); fs.mkdirSync(path.dirname(to), { recursive: true })
      if (typeof v === 'string') { let old = ''; try { old = fs.readFileSync(to, 'utf8') } catch { /* new */ } if (old !== v) fs.writeFileSync(to, v) }
      else if (!fs.existsSync(to)) try { fs.copyFileSync(v.copy, to) } catch { /* gone meanwhile */ }
    }
    // What Orbit wrote earlier and no longer has: a renamed agent, a removed sector. Folders are removed only when empty.
    for (const rel of was) if (!files.has(rel) && !rel.includes('..')) { const f = path.join(root, rel); fs.rmSync(f, { force: true }); for (let d = path.dirname(f); d.startsWith(root + path.sep) && d !== root; d = path.dirname(d)) { try { fs.rmdirSync(d) } catch { break } } }
    const list = [...files.keys()].sort(); if (JSON.stringify(list) !== JSON.stringify(was) || !fs.existsSync(mark)) writeJson(mark, { orbit: 1, version: this.host.version, about: 'Orbit wrote the files listed here. It leaves every other file in this folder alone.', files: list })
    this.backup(false, snap)
  }

  /** Keeps a dated copy when the setup has changed: at most one every ten minutes unless asked for, and the newest forty. */
  backup(now = true, snap = this.snap()): string {
    const { savedAt: _, ...rest } = snap, sign = JSON.stringify(rest), dir = path.join(this.dir(), 'backups')
    if (!this.last && !now) { const newest = this.list()[0]; if (newest) { const { savedAt: _a, ...old } = this.read(newest.name); this.last = JSON.stringify(old) } }
    if (!now && (sign === this.last || Date.now() - this.lastAt < 10 * 60_000 && this.last)) return ''
    if (!snap.sectors.some((s) => s.agents.length || s.memories.length || s.config.rules) && !now) return ''
    let name = `orbit-${stamp(snap.savedAt)}.json`; for (let i = 2; fs.existsSync(path.join(dir, name)); i++) name = `orbit-${stamp(snap.savedAt)}-${i}.json`
    writeJson(path.join(dir, name), snap); try { fs.chmodSync(path.join(dir, name), 0o644) } catch { /* fine */ }
    this.last = sign; this.lastAt = Date.now()
    for (const old of this.list().slice(40)) fs.rmSync(path.join(dir, old.name), { force: true })
    return name
  }
  list(): HomeBackup[] {
    const dir = path.join(this.dir(), 'backups'); let names: string[] = []; try { names = fs.readdirSync(dir).filter((f) => /^orbit-[\w-]+\.json$/.test(f)).sort().reverse() } catch { return [] }
    return names.map((name) => { try { const v = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Snap; return v.orbit === 1 && Array.isArray(v.sectors) ? { name, at: v.savedAt, sectors: v.sectors.length, agents: v.sectors.reduce((n, s) => n + (s.agents?.length || 0), 0) } : null } catch { return null } }).filter((x): x is HomeBackup => !!x)
  }
  read(name: string): Snap {
    if (!/^orbit-[\w-]+\.json$/.test(name)) throw new Error('That is not a backup of Orbit.')
    const f = path.join(this.dir(), 'backups', name); if (!fs.existsSync(f) || fs.statSync(f).size > 20_000_000) throw new Error('That backup is gone.')
    let v: Snap; try { v = JSON.parse(fs.readFileSync(f, 'utf8')) } catch { throw new Error('That backup cannot be read.') }
    if (v?.orbit !== 1 || !Array.isArray(v.sectors)) throw new Error('That is not a backup of Orbit.')
    return v
  }
}

const projects = (p: Space, aid: string) => (p.agents.find((a) => a.id === aid)?.projects || []).map((id) => p.projects.find((r) => r.id === id)).filter((r) => !!r).map((r) => ({ name: r.name, path: r.path }))
function memory(name: string, list: Memory[], p: Space) {
  const where = (m: Memory) => (m.project ? p.projects.find((r) => r.id === m.project)?.name || 'a former project' : 'every project'), line = (m: Memory) => `- ${m.text.replace(/\n+/g, ' ')} _(${m.from}, ${day(m.at)}, ${where(m)})_${m.lesson ? `\n  Why: ${m.lesson.why.replace(/\n+/g, ' ')}` : ''}`
  const facts = list.filter((m) => !m.lesson), lessons = list.filter((m) => m.lesson)
  return `# Memory of ${name}\n\n## Remembered\n\n${facts.map(line).join('\n') || 'Nothing yet.'}\n\n## Lessons\n\n${lessons.map(line).join('\n') || 'None yet.'}\n`
}
function report(r: Report, p: Space) {
  const who = (id: string) => p.agents.find((a: Agent) => a.id === id)?.name || 'A former agent', proj = (id: string) => p.projects.find((x) => x.id === id)?.name || 'a project'
  const goals = r.goals.map((g, i) => `## ${i + 1}. ${g.text}\n\n${g.said ? `${g.said}\n\n` : ''}${g.tasks.map((t) => `- **${t.title}** (${who(t.agent)}, ${proj(t.project)}): ${t.state}${t.placed ? `, ${t.files} file${t.files === 1 ? '' : 's'} in your folder` : ''}${t.note ? `. ${t.note}` : ''}`).join('\n')}${g.commit ? `\n\nCommit message:\n\n\`\`\`\n${g.commit}\n\`\`\`` : ''}`).join('\n\n')
  return `# Morning report, ${new Date(r.endedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC\n\nThe shift ended: ${r.why}. It used ${r.tokens.toLocaleString('en-US')} tokens${r.usd ? ` and $${r.usd.toFixed(2)}` : ''}.\n\n${goals || 'No goal was started.'}${r.held.length ? `\n\n## Waited for you\n\n${r.held.map((x) => `- ${x}`).join('\n')}` : ''}${r.skipped.length ? `\n\n## Not started\n\n${r.skipped.map((x) => `- ${x}`).join('\n')}` : ''}\n`
}
