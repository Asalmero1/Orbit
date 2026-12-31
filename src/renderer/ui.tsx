import { options, type ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { BLIND, ENGINE_NAMES, isBusy, PALETTE, type Agent, type Autonomy, type EngineId, type Folder, type Mood, type Snapshot, type Work } from '../shared'
import { faceOf, ORB } from './faces'

// Preact 11 leaves numbers in styles as they are, so pixels are added here once.
const PLAIN = /^(flex|opacity|fontWeight|lineHeight|zIndex|order)$/, before = options.vnode
options.vnode = (v) => { const st = (v.props as any)?.style; if (typeof v.type === 'string' && st && typeof st === 'object') (v.props as any).style = Object.fromEntries(Object.entries(st).map(([k, x]) => [k, typeof x === 'number' && x && !PLAIN.test(k) ? `${x}px` : x])); before?.(v) }

declare global { interface Window { orbit: { call(n: string, ...a: unknown[]): Promise<{ value?: any; error?: string }>; on(f: (p: any) => void): void } } }
export type Act = (name: string, ...args: unknown[]) => Promise<any>
export interface Ctx { s: Snapshot; act: Act; go(screen: string, agent?: string, tab?: string): void; confirm(q: Question): void }
export interface Question { title: string; text: string; yes: string; act(): void }

// Colours without a drawn face borrow the blue one and turn its hue.
const TURN: Record<string, string> = { '#9b5cff': 'hue-rotate(44deg) saturate(1.1) brightness(1.08)', '#ff5fb8': 'hue-rotate(104deg) saturate(1.05) brightness(1.18)', '#ff7a59': 'hue-rotate(152deg) saturate(1.1) brightness(1.3)', '#ffb23f': 'hue-rotate(176deg) saturate(1.15) brightness(1.5)', '#35d08a': 'hue-rotate(-68deg) saturate(.95) brightness(1.15)' }
export const Face = ({ a, mood, size }: { a?: Pick<Agent, 'tint' | 'mood'>; mood?: Mood; size: number }) => <img class="face" alt="" width={size} height={size} style={a && TURN[a.tint] ? { filter: TURN[a.tint] } : undefined} src={a ? faceOf(a.tint, mood || a.mood) : ORB[mood || 'idle'] || ORB.idle} />
export const Btn = ({ main, big, warn, children, ...p }: { main?: boolean; big?: boolean; warn?: boolean; children: ComponentChildren } & Record<string, any>) => <button type="button" class={`btn${main ? ' main' : ''}${big ? ' big' : ''}${warn ? ' warn' : ''}`} {...p}>{children}</button>
export const Seg = <T extends string>({ list, value, pick, label }: { list: [T, string][]; value: T; pick(v: T): void; label: string }) => <div class="seg" role="group" aria-label={label}>{list.map(([v, name]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => pick(v)}>{name}</button>)}</div>
export const Switch = ({ on, label, flip }: { on: boolean; label: string; flip(v: boolean): void }) => <button type="button" class="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => flip(!on)}><i /></button>
export const Setting = ({ name, about, on, flip }: { name: string; about: string; on: boolean; flip(v: boolean): void }) => <div class="item row"><div class="grow"><div>{name}</div><div class="dim small">{about}</div></div><Switch on={on} label={name} flip={flip} /></div>
export const Field = ({ label, children }: { label: string; children: ComponentChildren }) => <label><span class="label">{label}</span>{children}</label>
export const Swatches = ({ value, pick, auto }: { value: string; pick(v: string): void; auto?: boolean }) => <div class="swatches" role="group" aria-label="Colour">{auto && <button type="button" class="sw any" aria-pressed={!value} aria-label="Any colour" title="Orbit chooses" onClick={() => pick('')}>A</button>}{PALETTE.map(([c, n]) => <button type="button" class="sw" key={c} style={{ '--c': c }} aria-pressed={value === c} aria-label={n} title={n} onClick={() => pick(c)} />)}</div>
export const Bar = ({ n }: { n: number }) => <span class="bar"><i style={{ width: `${Math.min(100, n)}%` }} /></span>

export function Modal({ title, close, children }: { title: string; close(): void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { const was = document.activeElement as HTMLElement | null; (box.current?.querySelector('input, textarea, button') as HTMLElement)?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }; addEventListener('keydown', k, true); return () => { removeEventListener('keydown', k, true); was?.focus() } }, [])
  return <div class="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}><div ref={box} class="modal" role="dialog" aria-modal="true" aria-label={title}><h2 style={{ fontSize: 22 }}>{title}</h2>{children}</div></div>
}

export const AUTOS: [Autonomy, string][] = [['ask', 'Ask first'], ['edit', 'Edit freely'], ['alone', 'Work alone'], ['bypass', 'Bypass']]
export const BYPASS = 'Agents then run commands, install packages, go online and delete files without asking you. Orbit cannot check every step beforehand, and a wrong command can do harm outside the project too. You take the responsibility.\n\nPushing and publishing stay refused. Orbit still asks before a step that runs as administrator, reaches your keys, runs a program straight from the internet, or visibly deletes or writes outside the project.'
export function autoNote(auto: Autonomy, engine: EngineId, direct = false) {
  if (engine === 'custom') return 'Orbit cannot see or approve the single steps of a custom command. It still works in its own copy.'
  if (BLIND.includes(engine)) return `${ENGINE_NAMES[engine]} cannot ask Orbit before a step. ${auto === 'alone' || auto === 'bypass' ? 'With this permission it runs commands and changes files in its own copy without asking.' : engine === 'cursor' ? 'With this permission it only proposes changes. Choose Work alone to let it write.' : auto === 'edit' ? 'With this permission it changes files in its own copy and skips commands.' : 'With this permission it only reads and skips what would need a yes.'}`
  if (auto === 'bypass') return 'It works without interruptions, under your responsibility. Only pushing is refused, and only a few steps that could harm this computer still ask.'
  if (auto === 'ask' && direct) return 'It changes files freely and asks before any step your regular permissions do not cover.'
  if (auto === 'ask') return 'It asks before it changes a file and before any step your regular permissions do not cover.'
  if (auto === 'edit') return engine === 'codex' ? 'It changes its own copy freely. Commands run in the Codex sandbox and ask before leaving it.' : 'It changes its own copy freely and asks before commands your regular permissions do not cover.'
  return 'It works without asking, except for steps that look risky: deleting, going online or leaving its copy.'
}
/** Every model the engine offers. One that was chosen earlier and is not offered now stays visible. */
export function modelList(s: Snapshot, e: EngineId, now = ''): [string, string][] {
  const m = s.engines.find((x) => x.id === e)?.models || [], main = m.find((x) => x.main), list = m.map((x): [string, string] => [x.id, x.name])
  if (now && !list.some(([x]) => x === now)) list.push([now, now])
  return e === 'local' ? list : [['', main ? `Default (${main.name})` : 'Default'], ...list]
}
/** Agents from before could be set to "opus", which means the newest one. */
export const modelOf = (s: Snapshot, e: EngineId, model: string) => { if (!model) return e === 'local' ? s.settings.localModel : ''; const m = s.engines.find((x) => x.id === e)?.models || []; return (e === 'claude' && /^[a-z]+$/.test(model) && m.find((x) => x.name.toLowerCase().split(' ')[0] === model)?.id) || model }
export const Models = ({ s, engine, value, pick }: { s: Snapshot; engine: EngineId; value: string; pick(v: string): void }) => { const now = modelOf(s, engine, value); return <Seg label="Model" list={modelList(s, engine, now)} value={now} pick={pick} /> }
/** What keeps an engine from working, or how it is signed in. */
export const stateOf = (s: Snapshot, e: EngineId) => (s.settings.off.includes(e) ? 'Disconnected' : s.engines.find((x) => x.id === e)?.detail || 'Not ready')
export const usable = (s: Snapshot, plan = false, localOnly = false) => (Object.keys(ENGINE_NAMES) as EngineId[]).filter((e) => (!plan || !BLIND.includes(e)) && (!localOnly || e === 'local')).map((e): [EngineId, string] => [e, ENGINE_NAMES[e]])
export const ready = (s: Snapshot, e: EngineId) => { const x = s.engines.find((y) => y.id === e); return !s.settings.off.includes(e) && (e === 'custom' || !!(x?.installed && (x.signedIn || (e === 'gemini' && x.signedIn === null)) && (e !== 'local' || x.models.length))) }
export const num = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
export const money = (a: Agent, usd: number) => (a.engine === 'local' ? 'Free' : a.engine === 'claude' ? `$${usd.toFixed(2)}` : 'Not reported')
export const clock = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export const when = (t: number) => (new Date(t).toDateString() === new Date().toDateString() ? `today at ${clock(t)}` : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))
export const running = isBusy
export const used = (s: Snapshot) => s.space.projects.filter((r) => s.space.agents.some((a) => a.projects.includes(r.id)))
/** What to know before taking a change: risky files, and other agents with waiting changes in the same files. */
export function cautions(s: Snapshot, a: Agent, w: Work): string[] {
  const mine = new Set(w.names || []), out = [...(w.flags || [])]
  for (const x of s.space.agents) { if (x.id === a.id) continue; const y = x.work.find((v) => v.project === w.project && v.changed), same = (y?.names || []).filter((n) => mine.has(n)); if (same.length) out.push(`${x.name} also changed ${same.length === 1 ? same[0] : `${same.length} of these files`}. Take one, then the other may clash`) }
  return out
}
export const Cautions = ({ list }: { list: string[] }) => (list.length ? <ul class="cautions" aria-label="Before you take it">{list.map((t) => <li key={t}>{t}</li>)}</ul> : null)
export const repo = (s: Snapshot, id: string) => s.space.projects.find((r) => r.id === id)
export const has = (s: Snapshot, a: Agent) => a.projects.map((id) => repo(s, id)).filter((r) => !!r)
export const where = (s: Snapshot, a: Agent) => { const l = has(s, a); return l.length > 1 ? `${l.length} projects` : l[0]?.name || 'no project' }
export const ProjectPick = ({ s, a, value, pick }: { s: Snapshot; a?: Agent; value: string; pick(v: string): void }) => (a && a.projects.length > 1 ? <Field label="Project"><select value={a.projects.includes(value) ? value : a.project} onChange={(e) => pick(e.currentTarget.value)}>{has(s, a).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field> : null)
/** Chooses the folder an agent works from. */
export function FolderPick({ s, act, value, pick }: Pick<Ctx, 's' | 'act'> & { value: Folder | null; pick(v: Folder): void }) {
  const take = async (n: string, ...a: unknown[]) => { const v = await act(n, ...a); if (v) pick(v) }
  return <><span class="label">Project folder</span>{value ? <><div class="row" style={{ gap: 10 }}><div class="grow"><b class="cut">{value.name}</b><div class="dim small">{value.projects.length > 1 ? `${value.projects.length} projects: ${value.projects.map((x) => x.name).join(', ')}` : 'One project'}</div></div><Btn onClick={() => take('pick')}>Change</Btn></div>{value.projects.some((x) => x.plain) && <ul class="cautions" aria-label="About this folder" style={{ marginTop: 10 }}><li>{value.name} has no Git or other version control. Orbit works in it all the same, but the folder keeps no history: you cannot go back to an older version of a file unless you keep your own backups.</li></ul>}</>
    : <><div class="seg" role="group" aria-label="Project folder">{s.recent.slice(0, 4).map((x) => <button type="button" key={x.path} title={x.path} onClick={() => take('look', x.path)}>{x.name}</button>)}<button type="button" onClick={() => take('pick')}>Choose a folder…</button></div><p class="dim small" style={{ marginTop: 8 }}>Any folder works. A Git project, or a folder that holds several, also keeps the history of every change.</p></>}</>
}
