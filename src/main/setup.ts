// What Orbit uses on this computer: what is there, which version, and the one command that installs or updates each.
// Every command is fixed here. The window only names an item; it never sends a command.
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import { older, type Need } from '../shared'
import { childEnv, lines, run, stopTree, which as find } from './shell'

interface Item { id: string; name: string; group: Need['group']; why: string; bins: string[]; must?: boolean; brew?: string; npm?: string; self?: string[]; page: string; mac?: boolean }
export const ITEMS: Item[] = [
  { id: 'git', name: 'Git', group: 'base', must: true, bins: ['git'], brew: 'git', page: 'https://git-scm.com/downloads', why: 'Every agent works in its own copy of your project, and Git makes those copies.' },
  { id: 'brew', name: 'Homebrew', group: 'base', mac: true, bins: ['brew'], page: 'https://brew.sh', why: 'Lets Orbit install and update the other tools with one click. Its own installer asks for your password, so it runs in your terminal.' },
  { id: 'node', name: 'Node.js', group: 'base', bins: ['node'], brew: 'node', page: 'https://nodejs.org/en/download', why: 'Runs the engines that are installed with npm: Codex and Gemini CLI.' },
  { id: 'claude', name: 'Claude Code', group: 'engine', bins: ['claude'], brew: 'claude-code', npm: '@anthropic-ai/claude-code', self: ['update'], page: 'https://code.claude.com/docs/en/setup', why: 'Anthropic\'s agent. It can be the orchestrator, and Orbit can approve its steps.' },
  { id: 'codex', name: 'Codex', group: 'engine', bins: ['codex'], brew: 'codex', npm: '@openai/codex', page: 'https://github.com/openai/codex', why: 'OpenAI\'s agent. It can be the orchestrator, and Orbit can approve its steps.' },
  { id: 'gemini', name: 'Gemini CLI', group: 'engine', bins: ['gemini'], brew: 'gemini-cli', npm: '@google/gemini-cli', page: 'https://github.com/google-gemini/gemini-cli', why: 'Google\'s agent. Orbit shows its steps but cannot approve them.' },
  { id: 'grok', name: 'Grok', group: 'engine', bins: ['grok'], page: 'https://x.ai/cli', why: 'xAI\'s agent. Its installer is on its own page, and it updates itself.' },
  { id: 'cursor', name: 'Cursor', group: 'engine', bins: ['cursor-agent'], page: 'https://cursor.com/cli', why: 'Cursor\'s agent. Its installer is on its own page, and it updates itself.' },
  { id: 'gh', name: 'GitHub tool', group: 'extra', bins: ['gh'], brew: 'gh', page: 'https://cli.github.com', why: 'Lets Orbit watch the builds of your projects on GitHub and hand a failure to an agent.' },
  { id: 'voice', name: 'Speech tool', group: 'extra', bins: ['whisper-cli', 'whisper-cpp'], brew: 'whisper-cpp', page: 'https://github.com/ggml-org/whisper.cpp', why: 'Typing by voice. Your voice is turned into text on this computer and goes nowhere else.' },
  { id: 'model', name: 'Speech model', group: 'extra', bins: [], page: 'https://huggingface.co/ggerganov/whisper.cpp', why: 'The file the speech tool listens with: about 148 MB from huggingface.co, kept with Orbit\'s data.' }
]
const ROOT_CACHE = 'sudo chown -R "$(id -u):$(id -g)" ~/.npm'
const plain = (t: string) => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '')

interface Options {
  changed(): void; cwd?: string; platform?: string
  which?: typeof find; env?: () => Promise<NodeJS.ProcessEnv>
  /** The newest version of each item, by id. Without it the makers' public lists are asked. */
  latest?: () => Promise<Record<string, string>>
  model?: { has(): boolean; get(progress: (percent: number) => void): Promise<void> }
  /** Something was installed or updated, so whoever shows engines should look again. */
  done?: () => void
}
type How = { can: Need['can']; via: string; cmd?: string[] }

export class Setup {
  needs: Need[] = []; checking = false
  private latest: Record<string, string> = {}; private asked = 0; private queue: Promise<unknown> = Promise.resolve(); private child: ChildProcess | null = null; private looks: Promise<void> = Promise.resolve()
  constructor(private o: Options) {}
  private which = (n: string) => (this.o.which || find)(n)
  private env = () => (this.o.env ? this.o.env() : childEnv({ HOMEBREW_NO_ENV_HINTS: '1', NONINTERACTIVE: '1', npm_config_fund: 'false', npm_config_update_notifier: 'false', CI: '1' }))
  private mac = () => (this.o.platform || process.platform) === 'darwin'
  private need = (id: string) => this.needs.find((n) => n.id === id)
  private async bin(i: Item) { for (const b of i.bins) { const f = await this.which(b); if (f) return f } return null }

  /** Asks the makers' public lists which version is the newest. Only the names of the tools are sent. */
  private async fresh() {
    if (this.o.latest) { this.latest = await this.o.latest().catch(() => ({})); return }
    const get = async (url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } }); return r.ok ? r.json() : null }
    const out: Record<string, string> = {}
    // Git and Node.js are left alone: any recent version does, and a big jump there is the person's own call.
    await Promise.all(ITEMS.filter((i) => i.group !== 'base').map(async (i) => { try { const v = i.npm ? (await get(`https://registry.npmjs.org/${i.npm}/latest`))?.version : i.brew && this.mac() ? (await get(`https://formulae.brew.sh/api/formula/${i.brew}.json`))?.versions?.stable : ''; if (typeof v === 'string' && /^\d+(\.\d+)+/.test(v)) out[i.id] = v.match(/^\d+(\.\d+)+/)![0] } catch { /* offline: no newest version is shown */ } }))
    this.latest = out
  }

  /** How one click would install or update this item here, if it can. */
  private async how(i: Item, bin: string | null, version: string): Promise<How> {
    const brew = await this.which('brew'), npm = await this.which('npm')
    if (i.id === 'model') return this.o.model && !this.o.model.has() ? { can: 'install', via: 'huggingface.co' } : { can: '', via: '' }
    if (!bin) {
      if (i.id === 'git' && this.mac()) return { can: 'install', via: 'Apple\'s developer tools', cmd: ['/usr/bin/xcode-select', '--install'] }
      if (i.brew && brew) return { can: 'install', via: 'Homebrew', cmd: [brew, 'install', i.brew] }
      if (i.npm && npm) return { can: 'install', via: 'npm', cmd: [npm, 'install', '-g', i.npm] }
      return { can: 'page', via: '' }
    }
    let real = bin; try { real = fs.realpathSync(bin) } catch { /* keep the path as found */ }
    const cmd = /\/(Cellar|Caskroom)\//.test(real) && brew && i.brew ? [brew, 'upgrade', i.brew] : /\/node_modules\//.test(real) && npm && i.npm ? [npm, 'install', '-g', `${i.npm}@latest`] : i.self ? [bin, ...i.self] : undefined
    const via = !cmd ? '' : cmd[0] === brew ? 'Homebrew' : cmd[0] === npm ? 'npm' : 'its own updater', newest = this.latest[i.id]
    return newest && version && older(version, newest) ? { can: cmd ? 'update' : '', via, cmd } : { can: '', via }
  }

  private async one(i: Item): Promise<Need & { cmd?: string[] }> {
    const base = { id: i.id, name: i.name, group: i.group, why: i.why, must: !!i.must, newest: this.latest[i.id] || '' }
    if (i.id === 'model') { const has = !!this.o.model?.has(), h = await this.how(i, null, ''); return { ...base, installed: has, version: '', path: '', ...h } }
    let bin = await this.bin(i), version = ''
    // On a Mac without Apple's developer tools, /usr/bin/git is only a placeholder that opens their installer.
    if (bin === '/usr/bin/git' && this.mac() && (await run('/usr/bin/xcode-select', ['-p'], { timeout: 8000 })).code) bin = null
    if (bin) { const r = await run(bin, ['--version'], { timeout: 12_000, env: await this.env(), cwd: this.o.cwd }); version = r.code ? '' : (r.out + r.err).match(/\d+\.\d+(\.\d+)?/)?.[0] || '' }
    const h = await this.how(i, bin, version)
    // Homebrew's list says nothing about a copy that came from somewhere else.
    const newest = i.npm || !bin || h.via === 'Homebrew' ? base.newest : ''
    return { ...base, newest, installed: !!bin, version, path: bin ? bin.replace(os.homedir(), '~') : '', ...h }
  }

  /** Looks at everything again. `ask` also asks which versions are the newest, at most every half hour unless forced. */
  survey(ask = false, force = false): Promise<void> { return (this.looks = this.looks.then(() => this.look(ask, force)).catch(() => {})) }
  private async look(ask: boolean, force: boolean) {
    this.checking = true; this.o.changed()
    try {
      if (ask && (force || Date.now() - this.asked > 30 * 60_000)) { await this.fresh(); this.asked = Date.now() }
      const next = await Promise.all(ITEMS.filter((i) => !i.mac || this.mac()).map((i) => this.one(i)))
      this.needs = next.map(({ cmd: _, ...n }) => { const was = this.need(n.id); return was ? { ...n, busy: was.busy, log: was.log, failed: was.failed, note: was.note, fix: was.fix } : n })
    } finally { this.checking = false; this.o.changed() }
  }

  /** What "Set up everything" would do now: the names to install and the names to update. */
  get todo() { const open = this.needs.filter((n) => !n.busy); return { install: open.filter((n) => n.can === 'install'), update: open.filter((n) => n.can === 'update') } }
  all() { for (const n of [...this.todo.install, ...this.todo.update]) this.do(n.id) }

  /** Installs or updates one item. Jobs run one after another. Returns a page to open when only the person can do it. */
  do(id: string): string | undefined {
    const n = this.need(id), i = ITEMS.find((x) => x.id === id); if (!n || !i || n.busy) return
    if (n.can === 'page') return i.page
    if (n.can !== 'install' && n.can !== 'update') return
    Object.assign(n, { busy: 'Waiting for its turn…', failed: '', note: '', fix: '', log: '' }); this.o.changed()
    this.queue = this.queue.then(() => this.work(i, n.can as 'install' | 'update')).catch(() => {})
  }

  private async work(i: Item, kind: 'install' | 'update') {
    const set = (v: Partial<Need>) => { const n = this.need(i.id); if (n) Object.assign(n, v); this.o.changed() }
    const before = this.need(i.id)?.version || ''
    let code = 0, log = ''
    try {
      if (i.id === 'model') { set({ busy: 'Getting it… 0%' }); await this.o.model!.get((p) => set({ busy: `Getting it… ${p}%` })) }
      else {
        const h = await this.how(i, await this.bin(i), before); if (!h.cmd) { set({ busy: '', note: 'Nothing to do.' }); return }
        set({ busy: kind === 'install' ? `Installing with ${h.via}…` : `Updating with ${h.via}…` })
        const env = await this.env()
        code = await new Promise<number>((done) => {
          const p = this.child = spawn(h.cmd![0], h.cmd!.slice(1), { cwd: this.o.cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
          const timer = setTimeout(() => { log += '\nStopped: it took more than twenty minutes.'; stopTree(p) }, 20 * 60_000)
          const add = (l: string) => { log = (log + plain(l) + '\n').split('\n').slice(-40).join('\n'); set({ log }) }
          lines(p.stdout!, add); lines(p.stderr!, add)
          p.on('error', (e) => { log += e.message; clearTimeout(timer); done(127) }); p.on('close', (c) => { clearTimeout(timer); done(c ?? 1) })
        })
        this.child = null
      }
    } catch (e: any) { code = 1; log += String(e?.message || e) }
    set({ busy: 'Checking…' }); await this.survey()
    const n = this.need(i.id); if (!n) return
    const root = /root-owned files|EACCES.*\.npm/i.test(log)
    if (code) Object.assign(n, { failed: kind === 'install' ? `${i.name} was not installed.` : `The update did not finish.${n.installed && n.version ? ` Version ${n.version} still works.` : ''}`, log: log.trim(), note: root ? 'npm keeps some of its files as the administrator, from an older version of npm. Fix that once in your terminal (it asks for your password), then try again.' : '', fix: root ? ROOT_CACHE : '' })
    else if (i.id === 'git' && !n.installed) Object.assign(n, { note: 'Apple\'s installer opened. Finish it there, then press Check again.', log: '' })
    else if (kind === 'update' && n.can === 'update') Object.assign(n, { note: `${n.via || 'Its source'} does not have version ${n.newest} yet. You have the newest it offers.`, can: '', log: '' })
    else Object.assign(n, { note: !n.installed ? '' : kind === 'install' ? 'Installed.' : `Updated${n.version ? ` to ${n.version}` : ''}.`, log: '' })
    n.busy = ''; this.o.changed(); this.o.done?.()
  }

  /** The terminal command that repairs what stopped an install, when Orbit knows one. */
  fix = (id: string) => this.need(id)?.fix || ''
  stop() { if (this.child) stopTree(this.child) }
}
