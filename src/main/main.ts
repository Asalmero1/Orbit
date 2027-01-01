import { app, autoUpdater, BrowserWindow, dialog, ipcMain, Menu, Notification, powerSaveBlocker, safeStorage, session, shell, systemPreferences } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SECTOR_KEYS, type Agent, type EngineId, type EngineStatus, type Folder, type Pushed, type SectorConfig, type Settings, type Snapshot } from '../shared'
import { startBridge, stopBridge } from './bridge-host'
import { probe } from './engines'
import { freshConfig, Sectors } from './sectors'
import { childEnv, run, which } from './shell'
import { Home } from './home'
import { Setup } from './setup'
import { fetchModel, modelFile, transcribe, VOICE, voiceStatus } from './speech'
import { clip, id, readJson, wipe, writeJson } from './store'
import { FEED, Updater } from './update'

if (process.env.ORBIT_DATA) app.setPath('userData', process.env.ORBIT_DATA)
if (!app.requestSingleInstanceLock()) app.exit(0)
app.setName('Orbit')
const file = path.join(app.getPath('userData'), 'settings.json'), PAGE = path.join(__dirname, 'index.html')
const saved = readJson<{ settings?: Partial<Settings>; recent?: { path: string; name: string }[]; key?: string; home?: string }>(file, {})
// These are the same in every sector. Each sector keeps the rest itself.
const base = { follow: true, notify: true, speak: false, dock: true, org: false, plain: false, awake: true, updates: true, leadReview: true, pickUp: true, seen: false, localUrl: '', hasLocalKey: false, off: [] as EngineId[] }
const settings = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, (saved.settings as any)?.[k] ?? v])) as typeof base
let voice: Settings['voice'] = { tool: false, model: false }, gh = false
let recent = saved.recent || [], sealed = saved.key || '', key = '', engines: EngineStatus[] = [], checking = false, win: BrowserWindow | null = null, timer: NodeJS.Timeout | null = null, leaving = false

// The Orbit folder is in Documents unless something else already lives at that name, or the person chose another place.
const ours = (d: string) => !fs.existsSync(d) || fs.existsSync(path.join(d, 'orbit.json')) || fs.readdirSync(d).every((f) => f === '.DS_Store')
const firstHome = () => process.env.ORBIT_OFFSCREEN ? path.join(app.getPath('userData'), 'Orbit folder') : [path.join(app.getPath('documents'), 'Orbit'), path.join(app.getPath('home'), 'Orbit'), path.join(app.getPath('documents'), 'Orbit folder')].find(ours) || path.join(app.getPath('userData'), 'Orbit folder')
let homeDir = typeof saved.home === 'string' && path.isAbsolute(saved.home) ? saved.home : firstHome(), homeNote = '', homeTimer: NodeJS.Timeout | null = null, backups: Snapshot['home']['backups'] = []
let gone = false
const persist = () => { if (!gone) writeJson(file, { settings, recent, key: sealed, home: homeDir }) }
const team = () => sectors.here.team, skills = () => sectors.here.skills
const push = (p: Pushed) => { if (win && !win.isDestroyed()) win.webContents.send('push', p) }
// The window gets a light copy. It asks for one agent's full log and change when it shows them.
const light = (a: Agent): Agent => ({ ...a, log: [], raw: '', work: a.work.map((w) => ({ ...w, change: undefined })) })
const snapshot = (): Snapshot => ({ here: sectors.here.id, sectors: sectors.view(), space: { ...team().space, agents: team().space.agents.map(light) }, recent, settings: { ...sectors.shown(), voice }, engines, checking, needs: setup.needs, surveying: setup.checking, home: { path: homeDir, backups: backups.slice(0, 8), note: homeNote }, gh, callUrl: sectors.callUrl, platform: process.platform, version: app.getVersion(), update: updater.state })
// Long jobs should not end because the computer went to sleep.
let awake = -1
const rest = () => { const want = settings.awake && sectors.running; if (want && awake < 0) awake = powerSaveBlocker.start('prevent-app-suspension'); if (!want && awake >= 0) { powerSaveBlocker.stop(awake); awake = -1 } }
const show = () => { if (timer) clearTimeout(timer); timer = null; if (!sectors.list.length) return; push({ kind: 'state', state: snapshot() }); if (process.platform === 'darwin') app.dock?.setBadge(sectors.asks ? String(sectors.asks) : '') }
const changed = () => { rest(); timer ||= setTimeout(show, 70); homeTimer ||= setTimeout(mirror, 3000) }

const sectors = new Sectors(app.getPath('userData'), {
  settings: () => ({ ...freshConfig(), ...settings }), local: () => ({ url: settings.localUrl, key }), changed,
  pulse: (from, to) => push({ kind: 'pulse', from, to }),
  // The keychain is not opened for tests, so nothing asks there.
  seal: (t) => (!process.env.ORBIT_OFFSCREEN && safeStorage.isEncryptionAvailable() ? `s1:${safeStorage.encryptString(t).toString('base64')}` : `s0:${t}`),
  unseal: (t) => { try { return t.startsWith('s1:') ? safeStorage.decryptString(Buffer.from(t.slice(3), 'base64')) : t.startsWith('s0:') ? t.slice(3) : '' } catch { return '' } },
  notify(title, body, screen, agent, sector) {
    if (settings.speak) push({ kind: 'speak', text: title })
    if (!settings.notify || win?.isFocused() || !Notification.isSupported()) return
    const n = new Notification({ title, body }); n.on('click', () => { win?.show(); try { sectors.visit(sector) } catch { return } show(); push({ kind: 'open', screen, agent }) }); n.show()
  }
})
const home = new Home(() => homeDir, { version: app.getVersion(), settings: () => ({ follow: settings.follow, notify: settings.notify, speak: settings.speak, dock: settings.dock, awake: settings.awake }), sectors: () => sectors.list.map((s) => ({ id: s.id, name: s.name, config: s.config, space: s.team.space, dir: sectors.dir(s.id) })) })
/** Keeps the readable copy in the Orbit folder current. A folder that cannot be written is said once, not thrown. */
function mirror() {
  if (gone) return
  homeTimer = null; if (!sectors.list.length) return
  let note = ''; try { home.sync() } catch (e: any) { note = `Orbit could not write to its folder: ${String(e?.message || e)}` }
  const list = home.list(); if (note !== homeNote || JSON.stringify(list) !== JSON.stringify(backups)) { homeNote = note; backups = list; timer ||= setTimeout(show, 70) }
}
// Under test nothing is asked online: the newest versions come from the test.
const setup = new Setup({ changed: () => changed(), cwd: app.getPath('userData'), done: () => void check(), model: { has: () => fs.existsSync(modelFile(app.getPath('userData'))), get: (p) => fetchModel(app.getPath('userData'), p) }, ...(process.env.ORBIT_OFFSCREEN ? { latest: async () => JSON.parse(process.env.ORBIT_NEWEST || '{}') } : {}) })
// Left behind just before Orbit restarts to update itself, so the agents it stopped go on afterwards.
const AGAIN = path.join(app.getPath('userData'), 'pick-up-once')
// Where Orbit runs as the signed app on a Mac, the system's updater replaces it. Elsewhere the person gets the download page. Under test the releases come from the test.
const test = !!process.env.ORBIT_OFFSCREEN, selfUpdate = process.platform === 'darwin' && app.isPackaged && !test
let sure = false
const updater: Updater = new Updater({
  version: process.env.ORBIT_VERSION || app.getVersion(), changed: () => changed(),
  latest: test ? async () => JSON.parse(process.env.ORBIT_RELEASES || '[]') : async () => { const r = await fetch(FEED, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Orbit' }, signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(`GitHub answered ${r.status}`); return r.json() },
  driver: test && process.env.ORBIT_RELEASES ? { start: () => void setTimeout(() => updater.loaded(), 300), install() {} } : selfUpdate ? { start(feed) { autoUpdater.setFeedURL({ url: feed }); autoUpdater.checkForUpdates() }, install() { sure = true; try { fs.writeFileSync(AGAIN, '') } catch { /* they can still be resumed by hand */ } autoUpdater.quitAndInstall() } } : undefined
})
if (selfUpdate) { autoUpdater.on('update-downloaded', () => updater.loaded()); autoUpdater.on('update-not-available', () => updater.failed('')); autoUpdater.on('error', (e) => updater.failed(String(e?.message || e))) }
/** Asked by the person, from the menu or Settings: the window shows the answer either way. */
const askUpdate = async () => { win?.show(); push({ kind: 'update' }); await updater.check() }
async function check() { checking = true; changed(); try { void voiceStatus(app.getPath('userData')).then((v) => { voice = { ...voice, ...v }; changed() }); void which('gh').then((x) => { gh = !!x; changed() }); engines = await probe({ url: settings.localUrl, key }); const l = engines.find((e) => e.id === 'local'); if (l) sectors.offer(l.models.map((m) => m.id)) } finally { checking = false; changed() } }
/** The window can only use folders the person picked in the system's own dialog, now or before. */
const known = (f: string) => recent.some((r) => r.path === f) || team().space.agents.some((a) => a.folder === f)
async function look(folder: string): Promise<Folder> {
  if (!fs.existsSync(folder)) { recent = recent.filter((r) => r.path !== folder); persist(); changed(); throw new Error('That folder is gone.') }
  const t = team(), ids = await t.look(folder), name = path.basename(folder); recent = [{ path: folder, name }, ...recent.filter((r) => r.path !== folder)].slice(0, 8); persist(); changed()
  return { path: folder, name, projects: ids.map((x) => t.repo(x)).map(({ id, name, localOnly, plain }) => ({ id, name, localOnly, plain })) }
}
const must = (v: any) => { if (v.folder && !known(v.folder)) throw new Error('Choose the folder again.'); return v }

/** Runs a vendor's own command in the person's terminal, so sign-in never passes through this app. */
async function terminal(cwd: string, command: string) {
  if (process.platform !== 'darwin') { await shell.openPath(cwd); return }
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`, f = path.join(app.getPath('temp'), `orbit-${Date.now()}.command`)
  fs.writeFileSync(f, `#!/bin/zsh -il\nrm -f -- "$0"\ncd ${q(cwd)}\n${command}\nexec "$SHELL" -il\n`, { mode: 0o700 }); await shell.openPath(f)
}
// Set when a sign-in opened in the terminal, so coming back shows how it went.
let signing = 0
const PAGES: Record<string, string> = { claude: 'https://code.claude.com/docs/en/setup', codex: 'https://github.com/openai/codex', gemini: 'https://github.com/google-gemini/gemini-cli', grok: 'https://x.ai/cli', cursor: 'https://cursor.com/cli', gh: 'https://cli.github.com', voice: VOICE.page }
const SIGN_IN: Record<string, string> = { claude: 'claude auth login', codex: 'codex login', gemini: 'gemini', grok: 'grok', cursor: 'cursor-agent login' }

// Files the person attached. The window can only name files that came through here.
const offered = new Map<string, string>(), box = () => { const d = path.join(app.getPath('userData'), 'attachments'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d }
const offer = (file: string, name = path.basename(file)) => { const size = fs.statSync(file).size; if (size > 25_000_000) throw new Error(`${name} is too large to attach. Keep each file under 25 MB.`); offered.set(file, name); return { path: file, name, size } }
const mine = (files: unknown) => (Array.isArray(files) ? files.filter((f): f is string => typeof f === 'string' && offered.has(f)) : [])
/** Copies of pasted pictures and screenshots are kept a week, long enough for a task that waits. */
function sweep() { try { for (const f of fs.readdirSync(box())) { const p = path.join(box(), f); if (Date.now() - fs.statSync(p).mtimeMs > 7 * 864e5) fs.rmSync(p, { force: true }) } } catch { /* nothing to sweep */ } }
/** What an agent file may carry: how the agent works, never a key, a folder or a tool server. */
const AGENT_KEYS = ['name', 'role', 'about', 'engine', 'model', 'auto', 'tint', 'capTokens', 'capUsd'] as const

const calls: Record<string, (...a: any[]) => unknown> = {
  snapshot, check, askUpdate, loadUpdate: () => updater.load(), installUpdate: () => updater.install(), updatePage: () => shell.openExternal(updater.state.page),
  /** Deletes all that Orbit keeps and starts it again as on the first day. Project folders and the engines' own sign-ins are not touched. */
  async reset(alsoFolder?: boolean) {
    if (leaving) return; leaving = true; setup.stop(); if (homeTimer) clearTimeout(homeTimer); homeTimer = null
    // The folder stays unless the person said otherwise, with one last backup to come back to.
    if (!alsoFolder) try { mirror(); home.backup(true) } catch { /* the reset goes on without it */ }
    await sectors.shutdown().catch(() => {}); stopBridge(); await session.defaultSession.clearStorageData().catch(() => {})
    gone = true; wipe(app.getPath('userData'), alsoFolder ? homeDir : '')
    if (process.env.ORBIT_OFFSCREEN) return
    app.relaunch(); app.exit(0)
  },
  homeOpen: async () => { mirror(); const e = await shell.openPath(homeDir); if (e) throw new Error('The Orbit folder could not be opened.') },
  /** Moves the readable copy and the backups made from now on. What is in the old folder stays there. */
  async homePick() {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], defaultPath: path.dirname(homeDir), message: 'Choose where Orbit keeps its folder' }); if (r.canceled) return ''
    const d = r.filePaths[0], to = ours(d) ? d : path.join(d, 'Orbit'); if (!ours(to)) throw new Error('That folder already holds something else called Orbit. Choose another place.')
    homeDir = to; persist(); mirror(); changed(); return to
  },
  homeBackup: () => { mirror(); const n = home.backup(true); backups = home.list(); changed(); return n },
  async homeRestore(name: string) { const snap = home.read(String(name)); home.backup(true); const notes = await sectors.restore(snap); mirror(); changed(); return notes },
  setupCheck: (force?: boolean) => setup.survey(true, !!force), setupAll: () => setup.all(), setupDo(id: string) { const page = setup.do(String(id)); if (page) return shell.openExternal(page) },
  /** Opens the person's terminal with the one repair Orbit knows for a failed install. They type their own password there. */
  setupFix(id: string) { const c = setup.fix(String(id)); if (c) return terminal(app.getPath('home'), c) },
  agent: (id: string) => { const a = team().space.agents.find((x) => x.id === id); return a && { log: a.log, raw: a.raw, work: a.work } },
  async pick() { const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], message: 'Choose the folder of a project, or a folder that holds several Git projects' }); return r.canceled ? null : look(r.filePaths[0]) },
  look: (f: string) => look(must({ folder: f }).folder),
  setProject: (id: string, v: object) => sectors.setProject(id, v), wake: (b: any) => team().wake(b), sleep: () => team().sleep(), goal: (t: string, files?: string[]) => team().goal(t, mine(files)), pickUp: () => team().pickUp(), leaveCut: () => team().leaveCut(), stopPlanning: () => team().stopPlanning(), dropPlan: () => team().dropPlan(), startPlan: (p: any) => team().startPlan(p),
  generate: async (v: any) => (await team().generate(must(v))).id, edit: (id: string, v: any) => team().edit(id, must(v)), remove: (id: string) => team().remove(id), restart: (id: string) => team().restart(String(id)), move: (id: string, to: string) => team().move(String(id), String(to || '')), visit: (id: string) => { sectors.visit(id); show() }, addSector: async (n: string) => { const s = await sectors.add(n); show(); return s.id }, renameSector: (id: string, n: string) => sectors.rename(id, n), removeSector: (id: string) => sectors.remove(id),
  say: (id: string, t: string, project?: string, files?: string[]) => team().say(id, t, project, mine(files)), temp: (id: string, t: string, project?: string, files?: string[]) => team().temp(id, t, project, mine(files)),
  async attachPick() { const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], message: 'Choose files for the agent to look at' }); return r.canceled ? [] : r.filePaths.slice(0, 8).map((f) => offer(f)) },
  attachBytes(name: string, bytes: Uint8Array) { const b = Buffer.from(bytes); if (b.length > 25_000_000) throw new Error('That is too large to attach. Keep each file under 25 MB.'); const n = clip(String(name || 'pasted.png').replace(/[^\w.\- ]+/g, '_'), 80), f = path.join(box(), `${id()}-${n}`); fs.writeFileSync(f, b, { mode: 0o600 }); return offer(f, n) },
  async attachShot() {
    if (process.platform !== 'darwin') throw new Error('Screenshots from here work on a Mac. On this computer, paste a picture or choose a file.')
    const f = path.join(box(), `${id()}-screenshot.png`), r = await run('/usr/sbin/screencapture', ['-i', '-x', f], { timeout: 120_000 })
    if (!fs.existsSync(f)) { if (r.code && /could not create image/i.test(r.err)) throw new Error('macOS did not allow the screenshot. Allow screen recording for Orbit in System Settings, Privacy and Security.'); return null }
    return offer(f, 'screenshot.png')
  },
  oops: (t: string) => { throw new Error(clip(String(t), 200)) },
  keepLesson: (id: string) => team().keepLesson(id), picture: (n: string) => team().picture(n), give: (id: string) => team().give(id), ignore: (id: string) => team().ignore(id), checkBuilds: () => team().ci(Date.now(), true),
  setNight: (v: any) => team().setNight(v), startNight: () => team().startNight(), endNight: () => team().endNight(),
  async exportAgent(aid: string) {
    const a = team().agent(aid), r = await dialog.showSaveDialog(win!, { defaultPath: `${a.name.replace(/[^\w-]+/g, '-')}.orbit-agent.json`, message: 'Save this agent as a file. Keys, folders and tool servers are left out.' }); if (r.canceled || !r.filePath) return ''
    const kits = sectors.here.config.skills.filter((k) => a.skills.includes(k.id) && !k.origin).map((k) => ({ name: k.name, text: k.text }))
    writeJson(r.filePath, { orbitAgent: 1, ...Object.fromEntries(AGENT_KEYS.map((k) => [k, k === 'auto' && a.auto === 'bypass' ? 'alone' : a[k]])), skills: kits }); return path.basename(r.filePath)
  },
  async importAgent() {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Orbit agent', extensions: ['json'] }], message: 'Choose an agent file' }); if (r.canceled) return null
    if (fs.statSync(r.filePaths[0]).size > 400_000) throw new Error('That is not an agent file.')
    const v = readJson<any>(r.filePaths[0], null); if (!v || v.orbitAgent !== 1 || typeof v.role !== 'string') throw new Error('That is not an agent file.')
    // A file from someone else never turns on bypass or names a command to run.
    const text = (x: unknown, n: number) => clip(String(x ?? ''), n), auto = ['ask', 'edit', 'alone'].includes(v.auto) ? v.auto : 'ask', engine = ['claude', 'codex', 'gemini', 'grok', 'cursor', 'local'].includes(v.engine) ? v.engine : ''
    return { name: text(v.name, 24), role: text(v.role, 30), about: text(v.about, 4000), engine, model: text(v.model, 80), auto, tint: text(v.tint, 9), capTokens: Math.max(0, +v.capTokens || 0), capUsd: Math.max(0, +v.capUsd || 0), skills: (Array.isArray(v.skills) ? v.skills : []).slice(0, 12).map((k: any) => text(k?.name, 60)).filter(Boolean) }
  },
  /** Asks macOS for the microphone once. The recording itself happens in the window and never leaves this computer. */
  async voiceReady() { if (!voice?.tool || !voice.model) throw new Error(voice?.tool ? 'The speech model is not on this computer yet. Get it in Settings, General.' : 'Typing by voice is not set up yet. Settings, General shows how.'); if (process.platform === 'darwin' && !process.env.ORBIT_OFFSCREEN && !await systemPreferences.askForMediaAccess('microphone')) throw new Error('macOS did not allow the microphone. Allow it for Orbit in System Settings, Privacy and Security.'); return true },
  transcribe: (bytes: Uint8Array) => transcribe(app.getPath('userData'), bytes),
  async voiceModel() { if (voice?.loading !== undefined) return; voice = { ...voice!, loading: 0 }; changed(); try { await fetchModel(app.getPath('userData'), (n) => { voice = { ...voice!, loading: n }; changed() }) } finally { voice = { ...(await voiceStatus(app.getPath('userData'))) }; changed() } }, stop: (id: string, after: boolean) => team().stop(id, after), stopAll: () => team().stopAll(), resume: (id: string) => team().resume(id), addTask: (v: any) => team().addTask(v), moveTask: (id: string, v: any) => team().moveTask(id, v),
  answer: (id: string, t: string) => team().answer(id, t), merge: (id: string, project: string) => team().merge(id, project), discard: (id: string, project: string) => team().discard(id, project), undo: (id: string, project: string, why?: string) => team().undo(id, project, String(why || '')), remember: (t: string, project: string) => team().remember(t, project), forget: (id: string) => team().forget(id),
  saveSchedule: (s: any) => team().saveSchedule(s), removeSchedule: (id: string) => team().removeSchedule(id), runSchedule: (id: string) => { const s = team().space.schedules.find((x) => x.id === id); if (s) return team().fire(s) },
  saveSettings(v: Partial<Settings>) { for (const k of Object.keys(base) as (keyof typeof base)[]) if (v[k] !== undefined && k !== 'hasLocalKey' && k !== 'off') (settings as any)[k] = v[k]; persist(); if (SECTOR_KEYS.some((k) => v[k] !== undefined)) sectors.configure(v); changed(); if (v.localUrl !== undefined) void check(); if (v.updates === true && !test) void updater.check() },
  saveKey(k: string) { key = k.trim(); settings.hasLocalKey = !!key; const safe = safeStorage.isEncryptionAvailable(); sealed = key && safe ? safeStorage.encryptString(key).toString('base64') : ''; persist(); void check(); return safe || !key ? '' : 'This computer has no secure storage, so the key is kept only until you quit.' },
  /** Stops or starts using an engine in Orbit. The tool itself stays signed in. */
  connect(e: EngineId, on: boolean) { if (!on && sectors.list.some((x) => x.team.uses(e))) throw new Error('Stop the agents that are working on it first.'); settings.off = [...settings.off.filter((x) => x !== e), ...(on ? [] : [e])]; persist(); changed() },
  signIn: (e: string) => { if (!Object.hasOwn(SIGN_IN, e)) return; signing = Date.now(); return terminal(app.getPath('home'), SIGN_IN[e]) }, install: (e: string) => { if (Object.hasOwn(PAGES, e)) return shell.openExternal(PAGES[e]) },
  scanSkills: () => skills().scan(team().space.projects), findSkills: (q: string) => skills().search(q), browseSkills: (r: string) => skills().browse(r), locateSkill: (r: string, slug: string) => skills().locate(r, slug), viewSkill: (key: string) => skills().view(key), openSkill: (id: string) => skills().open(id),
  installSkill: (key: string, slug?: string) => skills().install(key, slug), writeSkill: (v: any) => skills().write(v), removeSkill: (id: string) => { skills().remove(id); team().dropSkill(id) }, giveSkill: (a: string, id: string, on: boolean) => { if (!sectors.here.config.skills.some((k) => k.id === id)) throw new Error('That skill is gone.'); team().giveSkill(a, id, on) },
  async pickSkills() { const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'showHiddenFiles'], message: 'Choose a skill, or a folder that holds several' }); return r.canceled ? null : skills().folder(r.filePaths[0]) },
  skillPage: (repo: string) => { if (/^[\w-]+\/[\w.-]+$/.test(repo)) return shell.openExternal(`https://github.com/${repo}`) },
  reveal: (pid: string) => shell.openPath(team().repo(pid).path),
  terminal: (id: string) => { const d = team().copy(team().agent(id)); if (!fs.existsSync(d)) throw new Error('Its copy appears with the first task.'); return terminal(d, '') }
}
ipcMain.handle('call', async (e, name: string, args: unknown[]) => {
  if (e.senderFrame?.url !== pathToFileURL(PAGE).href || !Object.hasOwn(calls, name)) return { error: 'Not allowed.' }
  try { return { value: await calls[name](...args) } } catch (x: any) { return { error: String(x?.message || x) } }
})

function create() {
  const off = !!process.env.ORBIT_OFFSCREEN
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 1080, minHeight: 720, show: !off, title: 'Orbit', backgroundColor: '#02040b', titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default', trafficLightPosition: { x: 20, y: 20 }, autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, offscreen: off } })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', (e) => e.preventDefault())
  // Only the microphone, for typing by voice. No camera, no screen, nothing else.
  win.webContents.session.setPermissionRequestHandler((w, p, ok, d: any) => ok(p === 'media' && w.getURL() === pathToFileURL(PAGE).href && Array.isArray(d?.mediaTypes) && d.mediaTypes.length > 0 && d.mediaTypes.every((t: string) => t === 'audio')))
  void win.loadFile(PAGE); win.on('closed', () => { win = null })
}
app.on('second-instance', () => { win?.show(); win?.focus() })
app.whenReady().then(async () => {
  const look = { label: 'Check for Updates…', click: () => { if (!win) create(); void askUpdate() } }, mac = process.platform === 'darwin'
  Menu.setApplicationMenu(Menu.buildFromTemplate([...(mac ? [{ label: 'Orbit', submenu: [{ role: 'about' as const }, look, { type: 'separator' as const }, { role: 'services' as const }, { type: 'separator' as const }, { role: 'hide' as const }, { role: 'hideOthers' as const }, { role: 'unhide' as const }, { type: 'separator' as const }, { role: 'quit' as const }] }] : []), { label: 'File', submenu: [{ role: 'close' }] }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }, ...(mac ? [] : [{ label: 'Help', submenu: [look] }])]))
  if (sealed) try { key = safeStorage.decryptString(Buffer.from(sealed, 'base64')) } catch { sealed = '' }
  settings.hasLocalKey = !!key
  await startBridge(); await sectors.load(recent, saved.settings as Partial<SectorConfig>)
  if (!app.isPackaged && process.platform === 'darwin' && !process.env.ORBIT_OFFSCREEN) try { app.dock?.setIcon(path.join(__dirname, '..', 'assets', 'icon.png')) } catch { /* the default icon stays */ }
  create(); void check(); void setup.survey(); sweep(); persist(); mirror()
  // After a crash, and after an update that stopped them, agents go on by themselves. After an ordinary quit the window asks.
  { const again = fs.existsSync(AGAIN); fs.rmSync(AGAIN, { force: true }); if (settings.pickUp && !test) setTimeout(() => { try { sectors.pickUp(again ? undefined : 'crash') } catch { /* each agent can still be resumed by hand */ } }, 2500) }
  // Once shortly after the start, then a few times a day, unless the person turned it off.
  if (!test) { const auto = () => { if (settings.updates) void updater.check() }; setTimeout(auto, 10_000); setInterval(auto, 6 * 3600e3) }
})
let looked = 0; app.on('browser-window-focus', () => { if (!checking && Date.now() - signing < 15 * 60_000) void check(); if (Date.now() - looked > 5000 && !sectors.running) { looked = Date.now(); void sectors.survey() } })
app.on('activate', () => { if (!win) create() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('before-quit', (e) => {
  if (leaving) return
  e.preventDefault()
  if (sectors.running && !sure && !process.env.ORBIT_OFFSCREEN && dialog.showMessageBoxSync({ type: 'question', message: 'Agents are still working', detail: 'They stop when Orbit closes. Their work so far is kept.', buttons: ['Quit', 'Keep working'], cancelId: 1, defaultId: 1 }) === 1) return
  leaving = true; setup.stop(); updater.stop(); if (homeTimer) { clearTimeout(homeTimer); mirror() } void sectors.shutdown().finally(() => { stopBridge(); setTimeout(() => app.exit(0), sectors.running ? 800 : 50) })
})
