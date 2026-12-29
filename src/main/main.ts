import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, powerSaveBlocker, safeStorage, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Agent, EngineStatus, Folder, Pushed, Settings, Snapshot } from '../shared'
import { startBridge, stopBridge } from './bridge-host'
import { probe } from './engines'
import { Skills } from './skills'
import { readJson, writeJson } from './store'
import { Team } from './team'

if (process.env.ORBIT_DATA) app.setPath('userData', process.env.ORBIT_DATA)
if (!app.requestSingleInstanceLock()) app.exit(0)
app.setName('Orbit')
const file = path.join(app.getPath('userData'), 'settings.json'), PAGE = path.join(__dirname, 'index.html')
const saved = readJson<{ settings?: Partial<Settings>; recent?: { path: string; name: string }[]; key?: string }>(file, {})
const base: Settings = { follow: true, notify: true, speak: false, dock: true, reviewPlans: false, awake: true, recipes: [], localUrl: '', localModel: '', hasLocalKey: false, limits: { loops: true, spend: true, silent: true, dayUsd: 10 }, mcp: [], skills: [] }
const settings: Settings = { ...base, ...saved.settings, limits: { ...base.limits, ...saved.settings?.limits } }
let recent = saved.recent || [], sealed = saved.key || '', key = '', engines: EngineStatus[] = [], checking = false, win: BrowserWindow | null = null, timer: NodeJS.Timeout | null = null, leaving = false

const persist = () => writeJson(file, { settings, recent, key: sealed })
const push = (p: Pushed) => { if (win && !win.isDestroyed()) win.webContents.send('push', p) }
// The window gets a light copy. It asks for one agent's full log and change when it shows them.
const light = (a: Agent): Agent => ({ ...a, log: [], raw: '', work: a.work.map((w) => ({ ...w, change: undefined })) })
const snapshot = (): Snapshot => ({ space: { ...team.space, agents: team.space.agents.map(light) }, recent, settings, engines, checking, platform: process.platform, version: app.getVersion() })
// Long jobs should not end because the computer went to sleep.
let awake = -1
const rest = () => { const want = settings.awake && team.running; if (want && awake < 0) awake = powerSaveBlocker.start('prevent-app-suspension'); if (!want && awake >= 0) { powerSaveBlocker.stop(awake); awake = -1 } }
const changed = () => { rest(); timer ||= setTimeout(() => { timer = null; push({ kind: 'state', state: snapshot() }); if (process.platform === 'darwin') app.dock?.setBadge(team.space.asks.length ? String(team.space.asks.length) : '') }, 70) }

const team = new Team(app.getPath('userData'), {
  settings: () => settings, local: () => ({ url: settings.localUrl, key }), changed,
  pulse: (from, to) => push({ kind: 'pulse', from, to }),
  notify(title, body, screen, agent) {
    if (settings.speak) push({ kind: 'speak', text: title })
    if (!settings.notify || win?.isFocused() || !Notification.isSupported()) return
    const n = new Notification({ title, body }); n.on('click', () => { win?.show(); push({ kind: 'open', screen, agent }) }); n.show()
  }
})
const skills = new Skills(app.getPath('userData'), () => settings, () => { persist(); changed() })
async function check() { checking = true; changed(); try { engines = await probe({ url: settings.localUrl, key }); const l = engines.find((e) => e.id === 'local'); if (l?.models.length && !l.models.includes(settings.localModel)) { settings.localModel = l.models[0]; persist() } } finally { checking = false; changed() } }
/** The window can only use folders the person picked in the system's own dialog, now or before. */
const known = (f: string) => recent.some((r) => r.path === f) || team.space.agents.some((a) => a.folder === f)
async function look(folder: string): Promise<Folder> {
  if (!fs.existsSync(folder)) { recent = recent.filter((r) => r.path !== folder); persist(); changed(); throw new Error('That folder is gone.') }
  const ids = await team.look(folder), name = path.basename(folder); recent = [{ path: folder, name }, ...recent.filter((r) => r.path !== folder)].slice(0, 8); persist(); changed()
  return { path: folder, name, projects: ids.map((x) => team.repo(x)).map(({ id, name, localOnly }) => ({ id, name, localOnly })) }
}
const must = (v: any) => { if (v.folder && !known(v.folder)) throw new Error('Choose the folder again.'); return v }

/** Runs a vendor's own command in the person's terminal, so sign-in never passes through this app. */
async function terminal(cwd: string, command: string) {
  if (process.platform !== 'darwin') { await shell.openPath(cwd); return }
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`, f = path.join(app.getPath('temp'), `orbit-${Date.now()}.command`)
  fs.writeFileSync(f, `#!/bin/zsh -il\nrm -f -- "$0"\ncd ${q(cwd)}\n${command}\nexec "$SHELL" -il\n`, { mode: 0o700 }); await shell.openPath(f)
}
const PAGES = { claude: 'https://code.claude.com/docs/en/setup', codex: 'https://github.com/openai/codex' }

const calls: Record<string, (...a: any[]) => unknown> = {
  snapshot, check,
  agent: (id: string) => { const a = team.space.agents.find((x) => x.id === id); return a && { log: a.log, raw: a.raw, work: a.work } },
  async pick() { const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], message: 'Choose a Git project, or a folder that holds several' }); return r.canceled ? null : look(r.filePaths[0]) },
  look: (f: string) => look(must({ folder: f }).folder),
  setProject: (id: string, v: object) => team.setProject(id, v), wake: (b: any) => team.wake(b), sleep: () => team.sleep(), goal: (t: string) => team.goal(t), stopPlanning: () => team.stopPlanning(), dropPlan: () => team.dropPlan(), startPlan: (p: any) => team.startPlan(p),
  generate: async (v: any) => (await team.generate(must(v))).id, edit: (id: string, v: any) => team.edit(id, must(v)), remove: (id: string) => team.remove(id), addSector: (n: string) => team.addSector(n).id, renameSector: (id: string, n: string) => team.renameSector(id, n), removeSector: (id: string) => team.removeSector(id), move: (a: string, s: string) => team.move(a, s),
  say: (id: string, t: string, project?: string) => team.say(id, t, project), stop: (id: string, after: boolean) => team.stop(id, after), stopAll: () => team.stopAll(), resume: (id: string) => team.resume(id), addTask: (v: any) => team.addTask(v), moveTask: (id: string, v: any) => team.moveTask(id, v),
  answer: (id: string, t: string) => team.answer(id, t), merge: (id: string, project: string) => team.merge(id, project), discard: (id: string, project: string) => team.discard(id, project), undo: (id: string, project: string) => team.undo(id, project), remember: (t: string, project: string) => team.remember(t, project), forget: (id: string) => team.forget(id),
  saveSchedule: (s: any) => team.saveSchedule(s), removeSchedule: (id: string) => team.removeSchedule(id), runSchedule: (id: string) => { const s = team.space.schedules.find((x) => x.id === id); if (s) return team.fire(s) },
  saveSettings(v: Partial<Settings>) { for (const k of Object.keys(base) as (keyof Settings)[]) if (v[k] !== undefined && k !== 'hasLocalKey' && k !== 'skills') (settings as any)[k] = v[k]; persist(); changed(); if (v.localUrl !== undefined) void check() },
  saveKey(k: string) { key = k.trim(); settings.hasLocalKey = !!key; const safe = safeStorage.isEncryptionAvailable(); sealed = key && safe ? safeStorage.encryptString(key).toString('base64') : ''; persist(); void check(); return safe || !key ? '' : 'This computer has no secure storage, so the key is kept only until you quit.' },
  signIn: (e: 'claude' | 'codex') => terminal(app.getPath('home'), e === 'claude' ? 'claude auth login' : 'codex login'), install: (e: 'claude' | 'codex') => shell.openExternal(PAGES[e]),
  scanSkills: () => skills.scan(team.space.projects), findSkills: (q: string) => skills.search(q), browseSkills: (r: string) => skills.browse(r), locateSkill: (r: string, slug: string) => skills.locate(r, slug), viewSkill: (key: string) => skills.view(key), openSkill: (id: string) => skills.open(id),
  installSkill: (key: string, slug?: string) => skills.install(key, slug), writeSkill: (v: any) => skills.write(v), removeSkill: (id: string) => { skills.remove(id); team.dropSkill(id) }, giveSkill: (a: string, id: string, on: boolean) => { if (!settings.skills.some((k) => k.id === id)) throw new Error('That skill is gone.'); team.giveSkill(a, id, on) },
  async pickSkills() { const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'showHiddenFiles'], message: 'Choose a skill, or a folder that holds several' }); return r.canceled ? null : skills.folder(r.filePaths[0]) },
  skillPage: (repo: string) => { if (/^[\w-]+\/[\w.-]+$/.test(repo)) return shell.openExternal(`https://github.com/${repo}`) },
  reveal: (pid: string) => shell.openPath(team.repo(pid).path),
  terminal: (id: string) => { const d = team.copy(team.agent(id)); if (!fs.existsSync(d)) throw new Error('Its copy appears with the first task.'); return terminal(d, '') }
}
ipcMain.handle('call', async (e, name: string, args: unknown[]) => {
  if (e.senderFrame?.url !== pathToFileURL(PAGE).href || !Object.hasOwn(calls, name)) return { error: 'Not allowed.' }
  try { return { value: await calls[name](...args) } } catch (x: any) { return { error: String(x?.message || x) } }
})

function create() {
  const off = !!process.env.ORBIT_OFFSCREEN
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 1080, minHeight: 720, show: !off, title: 'Orbit', backgroundColor: '#02040b', titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default', trafficLightPosition: { x: 20, y: 20 }, autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, offscreen: off } })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_w, _p, ok) => ok(false))
  void win.loadFile(PAGE); win.on('closed', () => { win = null })
}
app.on('second-instance', () => { win?.show(); win?.focus() })
app.whenReady().then(async () => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { label: 'File', submenu: [{ role: 'close' }] }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]))
  if (sealed) try { key = safeStorage.decryptString(Buffer.from(sealed, 'base64')) } catch { sealed = '' }
  settings.hasLocalKey = !!key
  await startBridge(); await team.load(recent)
  create(); void check()
})
let looked = 0; app.on('browser-window-focus', () => { if (Date.now() - looked > 5000 && !team.running) { looked = Date.now(); void team.survey() } })
app.on('activate', () => { if (!win) create() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('before-quit', (e) => {
  if (leaving) return
  e.preventDefault()
  if (team.running && !process.env.ORBIT_OFFSCREEN && dialog.showMessageBoxSync({ type: 'question', message: 'Agents are still working', detail: 'They stop when Orbit closes. Their work so far is kept.', buttons: ['Quit', 'Keep working'], cancelId: 1, defaultId: 1 }) === 1) return
  leaving = true; void team.shutdown().finally(() => { stopBridge(); setTimeout(() => app.exit(0), team.running ? 800 : 50) })
})
