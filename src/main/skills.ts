// Skills: folders with a SKILL.md. Orbit imports the ones other AI tools already have here, and installs new ones from public GitHub repositories.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { Repo, Settings, Skill, SkillFound, SkillView } from '../shared'
import { run } from './shell'
import { clip, id } from './store'

const FILES = 400, BYTES = 25_000_000, SKIP = new Set(['.git', 'node_modules', '.DS_Store', '__pycache__', '.venv'])
const SCRIPT = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|rb|pl|swift|command|ps1)$/i
const list = (d: string) => { try { return fs.readdirSync(d, { withFileTypes: true }) } catch { return [] } }
const isDir = (d: string) => { try { return fs.statSync(d).isDirectory() } catch { return false } }

/** Reads the top of a SKILL.md. Only the few YAML forms that skills use. */
export function parseSkill(text: string, folder = 'skill'): { name: string; about: string; license: string } {
  const head = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/)?.[1] || '', L = head.split('\n')
  const get = (k: string) => {
    const i = L.findIndex((l) => l.startsWith(`${k}:`)); if (i < 0) return ''
    let v = L[i].slice(k.length + 1).trim(); const more: string[] = []
    for (let j = i + 1; j < L.length && (/^\s+\S/.test(L[j]) || !L[j].trim()); j++) more.push(L[j].trim())
    if (/^[|>][+-]?$/.test(v)) v = ''
    v = [v, ...more].join(' ').replace(/\s+/g, ' ').trim()
    return /^"[\s\S]*"$/.test(v) ? v.slice(1, -1).replace(/\\(["\\])/g, '$1') : /^'[\s\S]*'$/.test(v) ? v.slice(1, -1).replaceAll("''", "'") : v
  }
  const body = text.slice(head ? text.indexOf('\n---', 3) + 4 : 0)
  return { name: clip(get('name') || folder, 64), about: clip(get('description') || body.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#')) || '', 1000), license: clip(get('license'), 160) }
}

/** The files of a skill. Links are left out: they could point anywhere on this computer. */
export function filesOf(dir: string): string[] {
  const out: string[] = []; let bytes = 0
  const walk = (d: string, at: string) => { for (const e of list(d)) { if (SKIP.has(e.name)) continue; const f = at ? `${at}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), f); else if (e.isFile()) { bytes += fs.statSync(path.join(d, e.name)).size; out.push(f); if (out.length > FILES || bytes > BYTES) throw new Error('This skill is too large for Orbit.') } } }
  walk(dir, ''); return out.sort()
}
const print = (dir: string, files: string[]) => { const h = createHash('sha256'); for (const f of files) h.update(f + '\0').update(fs.readFileSync(path.join(dir, f))).update('\0'); return h.digest('hex').slice(0, 24) }

const env = () => ({ home: process.env.ORBIT_HOME || os.homedir(), github: process.env.ORBIT_GITHUB || 'https://github.com', search: process.env.ORBIT_SKILLS_SEARCH || 'https://skills.sh/api/search' })
// Public repositories only: no saved sign-in, no personal Git settings and no hooks take part.
const git = async (cwd: string, args: string[]) => {
  const r = await run('git', ['-c', 'credential.helper=', '-c', 'core.hooksPath=/dev/null', '-c', 'core.symlinks=false', '-c', 'core.quotepath=false', '-c', 'protocol.ext.allow=never', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.required=false', ...args], { cwd, timeout: 60_000, max: 20_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'false', GIT_CONFIG_GLOBAL: '/dev/null', GIT_LFS_SKIP_SMUDGE: '1', LC_ALL: 'C' } })
  if (r.code) throw new Error(/not found|could not read Username|terminal prompts disabled|Authentication failed|does not exist|does not appear to be a git/i.test(r.err) ? 'There is no public repository with that name on GitHub.' : /resolve host|unable to access|timed out|took too long/i.test(r.err) ? 'GitHub cannot be reached right now.' : clip(r.err.trim().split('\n').at(-1) || 'Git failed.', 300))
  return r.out
}

/** Accepts owner/name, a GitHub or skills.sh address, or a pasted "npx skills add …" command. */
export function repoOf(text: string): string | null {
  const t = text.trim().replace(/^npx\s+(?:-y\s+)?skills\s+add\s+/, '').split(/\s/)[0].replace(/^https?:\/\/(?:www\.)?(?:github\.com|skills\.sh)\//i, '').replace(/^git@github\.com:/, '')
  const m = t.match(/^([A-Za-z0-9][\w-]{0,38})\/([\w.-]{1,100}?)(?:\.git)?(?:\/.*)?$/); return m && !/^\.+$/.test(m[2]) ? `${m[1]}/${m[2]}` : null
}

interface Source { dir: string; name: string; about: string; from: string; origin: string; clone?: string; at?: string }
export class Skills {
  // The window only gets keys. It can never name a path itself.
  private known = new Map<string, Source>(); private loading = new Map<string, Promise<string>>()
  constructor(private data: string, private settings: () => Pick<Settings, 'skills'>, private changed: () => void) {}
  dir(sid: string) { if (!/^[a-z0-9]+$/i.test(sid)) throw new Error('Unknown skill.'); return path.join(this.data, 'skills', sid) }
  private get all() { return this.settings().skills }
  private get(sid: string) { const k = this.all.find((x) => x.id === sid); if (!k) throw new Error('That skill is gone.'); return k }
  private found(x: Source, hash?: () => string): SkillFound {
    const key = createHash('sha256').update(x.origin).digest('hex').slice(0, 20); this.known.set(key, x)
    const have = this.all.find((k) => k.origin === x.origin); let state: SkillFound['state'] = have ? 'have' : 'new'
    if (have && hash) try { if (hash() !== have.hash) state = 'changed' } catch { /* leave it */ }
    return { key, name: x.name, about: clip(x.about, 260), from: x.from, state }
  }
  private read(dir: string, from: string, origin = dir): Source | null { try { const t = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), s = parseSkill(t, path.basename(dir)); return { dir, ...s, from, origin } } catch { return null } }

  /** Skills that are already on this computer for other tools. A copy that several tools share is listed once. */
  scan(projects: Repo[]): SkillFound[] {
    const { home } = env(), at = (...x: string[]) => path.join(home, ...x), out: SkillFound[] = [], seen = new Set<string>()
    const take = (root: string, from: string, deep: number) => {
      const visit = (d: string, left: number) => {
        let real; try { real = fs.realpathSync(d) } catch { return }
        if (fs.existsSync(path.join(d, 'SKILL.md'))) { if (seen.has(real)) return; const x = this.read(real, from); if (x) { let files: string[]; try { files = filesOf(real) } catch { return } const h = print(real, files), twin = `${x.name}:${h}`; seen.add(real); if (seen.has(twin)) return; seen.add(twin); out.push(this.found(x, () => h)) } return }
        if (left) for (const e of list(d)) if (!SKIP.has(e.name) && isDir(path.join(d, e.name))) visit(path.join(d, e.name), left - 1)
      }
      if (isDir(root)) visit(root, deep)
    }
    take(at('.claude/skills'), 'Claude Code', 2); take(at('.codex/skills'), 'Codex', 3); take(at('.agents/skills'), 'Shared by your AI tools', 2)
    take(at('.gemini/skills'), 'Gemini', 2); take(at('.cursor/skills'), 'Cursor', 2); take(at('.copilot/skills'), 'GitHub Copilot', 2); take(at('.config/opencode/skills'), 'OpenCode', 2)
    for (const [root, tool] of [['.claude/plugins/cache', 'Claude Code'], ['.codex/plugins/cache', 'Codex']]) for (const m of list(at(root))) for (const p of list(at(root, m.name))) {
      // Plugins keep older versions beside the current one. The newest folder is the one in use.
      const v = list(at(root, m.name, p.name)).filter((e) => e.isDirectory()).map((e) => at(root, m.name, p.name, e.name)).filter((d) => isDir(path.join(d, 'skills'))).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
      if (v) take(path.join(v, 'skills'), `${tool} plugin ${p.name}`, 2)
    }
    // Skills of a local-only project belong to its private code, so they stay there.
    for (const r of projects) if (!r.localOnly) for (const d of ['.claude/skills', '.agents/skills', '.codex/skills']) take(path.join(r.path, d), `Project ${r.name}`, 2)
    return out
  }
  /** Skills in a folder the person chose. */
  folder(dir: string): SkillFound[] {
    const out: SkillFound[] = [], from = `Folder ${path.basename(dir)}`
    const visit = (d: string, left: number) => { if (out.length >= 200) return; if (fs.existsSync(path.join(d, 'SKILL.md'))) { const x = this.read(d, from); if (x) out.push(this.found(x, () => print(d, filesOf(d)))); return } if (left) for (const e of list(d)) if (e.isDirectory() && !SKIP.has(e.name)) visit(path.join(d, e.name), left - 1) }
    visit(dir, 4); if (!out.length) throw new Error('There is no SKILL.md in that folder.'); return out
  }

  async search(q: string): Promise<SkillFound[]> {
    const u = `${env().search}?q=${encodeURIComponent(clip(q.trim(), 100))}&limit=30`; let d: any
    try { const r = await fetch(u, { signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'Orbit' } }); if (!r.ok) throw new Error(); d = await r.json() } catch { throw new Error('The search is not available right now. A GitHub address, such as anthropics/skills, still works.') }
    const list = (Array.isArray(d?.skills) ? d.skills : []).map((x: any) => ({ repo: repoOf(String(x?.source || '')), slug: String(x?.skillId || ''), name: clip(String(x?.name || x?.skillId || ''), 64), installs: Number(x?.installs) || 0 })).filter((x: any) => x.repo && x.slug && x.name)
    return list.map((x: any) => {
      const pre = `${x.repo}:`.toLowerCase(), have = this.all.find((k) => k.origin?.toLowerCase().startsWith(pre) && (k.slug === x.slug || path.posix.basename(k.origin.slice(pre.length)) === x.slug))
      return { key: '', name: x.name, about: '', from: x.repo, state: have ? 'have' : 'new', installs: x.installs, slug: x.slug } as SkillFound
    })
  }
  /** A light copy of a public repository: only the SKILL.md files until a skill is opened. */
  private clone(repo: string): Promise<string> {
    const dir = path.join(this.data, 'skill-shelf', repo.toLowerCase().replace('/', '__')), busy = this.loading.get(dir); if (busy) return busy
    const go = (async () => {
      const stamp = path.join(dir, '.git', 'orbit-ready'); if (fs.existsSync(stamp) && Date.now() - fs.statSync(stamp).mtimeMs < 3600_000) return dir
      const tmp = `${dir}.new`; fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(path.dirname(dir), { recursive: true, mode: 0o700 })
      try {
        await git(path.dirname(dir), ['clone', '--quiet', '--depth', '1', '--filter=blob:none', '--no-checkout', '--no-tags', `${env().github}/${repo}`, tmp])
        await git(tmp, ['sparse-checkout', 'set', '--no-cone', 'SKILL.md']); await git(tmp, ['checkout', '--quiet'])
        fs.writeFileSync(path.join(tmp, '.git', 'orbit-ready'), ''); fs.rmSync(dir, { recursive: true, force: true }); fs.renameSync(tmp, dir)
      } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
      return dir
    })().finally(() => this.loading.delete(dir)); this.loading.set(dir, go); return go
  }
  async browse(text: string): Promise<SkillFound[]> {
    const repo = repoOf(text); if (!repo) throw new Error('Write it as owner/name, or paste the GitHub address.')
    const dir = await this.clone(repo), all = (await git(dir, ['ls-tree', '-r', '--name-only', 'HEAD'])).split('\n').filter((f) => /(^|\/)SKILL\.md$/.test(f)).map((f) => path.posix.dirname(f)), out: SkillFound[] = []
    for (const at of all.slice(0, 500)) { const here = at === '.' ? dir : path.join(dir, at), x = this.read(here, repo, `${repo}:${at}`); if (x) out.push(this.found({ ...x, name: at === '.' && x.name === path.basename(dir) ? repo.split('/')[1] : x.name, clone: dir, at })) }
    if (!out.length) throw new Error(`${repo} has no skills: no SKILL.md in it.`)
    return out
  }
  /** A search result names a skill, so its folder is found in the repository first. */
  async locate(repo: string, slug: string): Promise<SkillView> {
    const all = await this.browse(repo), like = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-'), src = (x: SkillFound) => this.known.get(x.key)!
    const x = all.find((y) => path.posix.basename(src(y).at!) === slug) || all.find((y) => like(y.name) === like(slug)) || (all.length === 1 ? all[0] : undefined)
    if (!x) throw new Error(`${slug} is no longer in ${repo}. Search for ${repo} to see what it has.`)
    return { ...(await this.view(x.key)), slug }
  }
  private source(key: string) { const x = this.known.get(key); if (!x) throw new Error('Look for that skill again.'); return x }
  /** Everything about one skill, so the person can read it before it is installed. */
  async view(key: string): Promise<SkillView> {
    const x = this.source(key)
    if (x.clone) {
      const inside = (await git(x.clone, ['ls-tree', '-r', '--name-only', 'HEAD', '--', ...(x.at === '.' ? [] : [`${x.at}/`])])).split('\n').filter(Boolean); if (inside.length > FILES) throw new Error('This skill is too large for Orbit.')
      const plain = x.at!.replace(/[\\*?[\]!#]/g, '\\$&'); await git(x.clone, ['sparse-checkout', 'add', x.at === '.' ? '/*' : `/${plain}/`])
    }
    return { ...this.found(x), ...this.describe(x.dir) }
  }
  private describe(dir: string) { const files = filesOf(dir), text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), h = parseSkill(text, path.basename(dir)); return { about: h.about, license: h.license, text: clip(text, 150_000), files, scripts: files.filter((f) => SCRIPT.test(f)).length } }
  /** Copies a skill into Orbit, or brings an installed one up to date. The original is only read. */
  async install(key: string, slug?: string): Promise<string> {
    const x = this.source(key); if (x.clone) await this.view(key)
    const files = filesOf(x.dir), had = this.all.find((k) => k.origin === x.origin), sid = had?.id || id(), to = this.dir(sid), tmp = `${to}.new`; if (!files.includes('SKILL.md')) throw new Error('Its SKILL.md is gone.')
    fs.rmSync(tmp, { recursive: true, force: true })
    try { for (const f of files) { const t = path.join(tmp, f); fs.mkdirSync(path.dirname(t), { recursive: true, mode: 0o700 }); fs.copyFileSync(path.join(x.dir, f), t) } fs.rmSync(to, { recursive: true, force: true }); fs.renameSync(tmp, to) } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
    const taken = (n: string) => this.all.some((k) => k.id !== sid && k.name.toLowerCase() === n.toLowerCase()); let name = had?.name || x.name; for (let i = 2; taken(name); i++) name = `${x.name} ${i}`
    const k: Skill = { id: sid, name, text: '', about: x.about, from: x.from, origin: x.origin, hash: print(to, files), files: files.length, scripts: files.filter((f) => SCRIPT.test(f)).length, slug: slug || had?.slug }
    const s = this.settings(); s.skills = had ? s.skills.map((y) => (y.id === sid ? k : y)) : [...s.skills, k]; this.changed(); return sid
  }
  /** Saves a skill the person wrote in Orbit. */
  write(v: { id?: string; name: string; text: string }): string {
    const name = clip(v.name.trim(), 64), text = v.text.trim(), s = this.settings(); if (!name || !text) throw new Error('A skill needs a name and instructions.')
    if (s.skills.some((k) => k.id !== v.id && k.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a skill called ${name}.`)
    const had = s.skills.find((k) => k.id === v.id); if (had?.origin) throw new Error('This skill came from somewhere else. Change it there and import it again.')
    const k: Skill = { id: had?.id || id(), name, text }; s.skills = had ? s.skills.map((x) => (x.id === k.id ? k : x)) : [...s.skills, k]; this.changed(); return k.id
  }
  open(sid: string): SkillView { const k = this.get(sid), base = { key: '', name: k.name, from: k.from || 'Written by you', state: 'have' as const }; return k.origin ? { ...base, ...this.describe(this.dir(sid)) } : { ...base, about: '', license: '', text: k.text, files: [], scripts: 0 } }
  remove(sid: string) { this.get(sid); fs.rmSync(this.dir(sid), { recursive: true, force: true }); const s = this.settings(); s.skills = s.skills.filter((k) => k.id !== sid); this.changed() }
}

/** What an agent gets when it opens a skill: the instructions first, other files when it asks for them. */
export function readSkill(data: string, k: Skill, file = '', from = 1): string {
  if (!k.origin) return k.text
  const dir = path.join(data, 'skills', k.id), files = filesOf(dir), f = path.posix.normalize(file.trim() || 'SKILL.md').replace(/^\.\//, '')
  if (!files.includes(f)) throw new Error(`${k.name} has no file ${clip(f, 100)}. It has: ${files.slice(0, 60).join(', ')}`)
  const raw = fs.readFileSync(path.join(dir, f)); if (raw.subarray(0, 4000).includes(0)) throw new Error('That file is not text.')
  const L = raw.toString('utf8').split('\n'), start = Math.max(1, Math.floor(from) || 1); let end = start - 1, size = 0; while (end < L.length && (size += L[end].length + 1) <= 14_000) end++
  if (end === start - 1) end = start
  const text = clip(L.slice(start - 1, end).join('\n'), 14_000), others = files.filter((x) => x !== 'SKILL.md')
  return `${text}${end < L.length ? `\n\n[Lines ${start} to ${end} of ${L.length}. Call use_skill again with file "${f}" and from_line ${end + 1} for the rest, if you need it.]` : ''}${f === 'SKILL.md' && start === 1 && others.length ? `\n\n[Other files of this skill, in ${dir}: ${others.slice(0, 60).join(', ')}. Read one with use_skill and "file", only when these instructions send you to it.]` : ''}`
}
