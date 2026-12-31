// Organization mode: Orbit is the chief of a department, its agents are leaders, and each leader can have sub-agents.
import { ENGINE_NAMES, ranks, today, tokensToday, tokensUsed, type Agent, type SectorView, type Snapshot } from '../shared'
import { useState } from 'preact/hooks'
import { Btn, Face, Field, Modal, modelList, modelOf, Swatches, type Act } from './ui'
import type { Drag, Grip } from './arrange'

type Go = (screen: string, agent?: string, tab?: string) => void
interface Bits { s: Snapshot; sec: number; far: boolean; go: Go; sub(lead: string): void; travel(k: number): void; name(): void; grip: Grip; drag: Drag | null }
const BLUE = '#2f80ff'
const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n))
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
/** The model as the person knows it, or the engine when it chooses by itself. */
export const modelName = (s: Snapshot, engine: Agent['engine'], model: string) => { if (engine === 'custom') return ENGINE_NAMES.custom; const now = modelOf(s, engine, model), name = modelList(s, engine, now).find(([id]) => id === now)?.[1] || model || ENGINE_NAMES[engine]; return name.match(/^Default \((.+)\)$/)?.[1] || name }
/** Usage in percent: of the sector's daily limit when it has one, otherwise each one's share of today. */
export function usage(s: Snapshot) {
  const p = s.space, cap = s.settings.limits.tokens?.day || 0, all = tokensUsed(p).day, of = (n: number) => Math.min(999, Math.round((n / (cap || all || 1)) * 100))
  return { cap, all, of, said: (n: number) => (cap ? `${of(n)}% used` : `${of(n)}% of today`), whole: cap ? `${of(all)}% of your limit` : all ? `${tok(all)} tokens` : 'Nothing yet', asked: p.org?.date === today() ? p.org : { settled: 0, reached: 0 } }
}
const teamOf = (x: { lead: Agent; subs: Agent[] }) => [x.lead, ...x.subs].reduce((n, a) => n + tokensToday(a), 0)
const chiefOf = (s: Snapshot, x: SectorView) => (x.awake ? `${x.orbit}, chief${x.chief || x.id === s.here ? ` · ${x.id === s.here && s.space.brain ? modelName(s, s.space.brain.engine, s.space.brain.model) : x.chief}` : ''}` : 'Its chief is asleep')
const stateOfDept = (x: SectorView) => (x.waiting ? `${x.waiting} need${x.waiting === 1 ? 's' : ''} you` : x.busy ? 'Working' : 'All quiet')
/** A department's share of what the whole company used today, when it has no limit of its own. */
const deptUse = (s: Snapshot, x: SectorView) => { const all = s.sectors.reduce((n, y) => n + y.tokens, 0); return x.pct !== null ? `${x.pct}% used` : all ? `${Math.round((x.tokens / all) * 100)}% of today` : 'Nothing used yet' }
const subsLine = (s: Snapshot, subs: Agent[]) => { const names = [...new Set(subs.map((a) => modelName(s, a.engine, a.model)))]; return subs.length ? `${many(subs.length, 'sub-agent')}${names.length === 1 ? ` on ${names[0]}` : ''}` : 'No sub-agents yet' }

/** The light everything flows from. It is the only warm thing on a blue screen. */
export const You = ({ at }: { at?: string }) => <div class="light" data-at={at} aria-label="You. Everything here begins with you"><i class="rays" /><i class="rays slow" /><i class="aura" /><i class="ring" /><i class="halo" /><i class="sun" /><div class="youtext"><b>You</b><span>Everything here begins with you</span></div></div>

export const Stats = ({ s }: { s: Snapshot }) => { const u = usage(s); return <>{[['Usage today', u.whole], ['Reached you', many(u.asked.reached, 'question')], ['Settled by leaders', many(u.asked.settled, 'question')]].map(([k, v]) => <div class="glass stat" key={k}><span>{k}</span><b>{v}</b></div>)}</> }

/** What stands in space next to the characters: who the chief is, one small card under each team, and the company seen from afar. */
/** The person names the Orbit of a department and gives it a colour. */
export function ChiefEdit({ s, here, act, close }: { s: Snapshot; here: SectorView; act: Act; close(): void }) {
  const [v, set] = useState({ name: s.settings.chief?.name || '', tint: s.settings.chief?.tint || '' })
  return <Modal title={`The chief of ${here.name}`} close={close}><form onSubmit={async (e) => { e.preventDefault(); if (await act('saveSettings', { chief: v }) !== false) close() }}><p class="soft" style={{ margin: '8px 0 4px' }}>Every department has its own Orbit. Give this one a name and a colour so you can tell them apart.</p><Field label="Name"><input maxLength={24} placeholder="Orbit" value={v.name} onInput={(e) => set({ ...v, name: e.currentTarget.value })} /></Field><span class="label">Colour</span><Swatches auto value={v.tint} pick={(tint) => set({ ...v, tint })} /><div class="row" style={{ marginTop: 22 }}><Btn main big type="submit">Save</Btn><Btn big onClick={close}>Cancel</Btn></div></form></Modal>
}

export function OrgLabels({ s, sec, far, sub, name, drag }: Bits) {
  const p = s.space, here = s.sectors[sec], u = usage(s)
  return <>
    <button type="button" class={`chief${drag?.over === 'orbit' ? ' drop' : ''}`} data-drop="orbit" data-at="chief:0" title="Give it a name and a colour" onClick={name}><b style={{ color: here?.tint ? undefined : '#fff' }}><i style={{ background: here?.tint || BLUE }} />{here?.orbit}</b><span>Chief of {here?.name}</span><span>{p.brain ? modelName(s, p.brain.engine, p.brain.model) : ''} · reports to you</span></button>
    {ranks(p.agents).map((x) => <div class="glass teamchip" key={x.lead.id} data-drop={x.lead.id} data-at={`team:${x.lead.id}`}><div><b>{x.lead.role} leader</b> · {modelName(s, x.lead.engine, x.lead.model)}<span title={`${u.said(teamOf(x))} by ${x.lead.name}${x.subs.length ? ' and its sub-agents' : ''}`}>{subsLine(s, x.subs)} · <em>{u.of(teamOf(x))}%</em></span></div><button type="button" class="round" aria-label={`Add a sub-agent for ${x.lead.name}`} title={`Add a sub-agent for ${x.lead.name}`} onClick={() => sub(x.lead.id)}>+</button></div>)}
    {far && s.sectors.flatMap((x) => ranks(x.agents).map(({ lead }) => <span class="mini" key={lead.id} data-at={`mini:${lead.id}`}>{lead.name}</span>))}
    {s.sectors.map((x, k) => { const R = ranks(x.agents); return <div class="glass dept" key={x.id} data-at={`dept:${k}`}>{many(R.length, 'leader')} · {many(x.agents.length - R.length, 'sub-agent')}<span>{stateOfDept(x)} · {deptUse(s, x)}</span></div> })}
    <You at="you:0" />
  </>
}
export const placeText = (s: Snapshot, x: SectorView) => chiefOf(s, x)

/** The same organization as a chart of cards, for those who want it calm. */
export function PlainChart({ s, sec, far, go, sub, travel, name, grip, drag, out, width }: Bits & { out: boolean; width: string }) {
  const p = s.space, here = s.sectors[sec], u = usage(s), R = ranks(p.agents), bar = (n: number, text: string) => <div class="meter"><i><i style={{ width: `${Math.min(100, n)}%` }} /></i><span>{text}</span></div>
  if (far) return <div class={`chart company${out ? ' out' : ''}`} style={{ width }} aria-label="The whole company"><div class="youbox"><You /></div><div class="stem warm" /><div class="cards" style={{ '--n': s.sectors.length } as any}>{s.sectors.map((x, k) => { const L = ranks(x.agents), all = s.sectors.reduce((n, y) => n + y.tokens, 0); return <section class="glass ocard" key={x.id} style={{ '--i': k } as any}>
    <button type="button" class="ohead" onClick={() => travel(k)}><span class="orb" style={{ '--c': x.tint || BLUE } as any}><Face mood={x.awake ? 'happy' : 'asleep'} size={54} /></span><span class="grow"><b>{x.name}</b><span>{chiefOf(s, x)}</span></span><em class={x.waiting ? 'hot' : ''}>{stateOfDept(x)}</em></button>
    {L.map(({ lead, subs }) => <div class="rowline" key={lead.id}><Face a={lead} size={30} /><b>{lead.name}</b><span>{subs.length ? many(subs.length, 'sub-agent') : 'Leader'}</span></div>)}{!L.length && <p class="dim small" style={{ padding: '4px 8px' }}>Nobody here yet</p>}
    {bar(x.pct ?? (all ? (x.tokens / all) * 100 : 0), deptUse(s, x))}</section> })}</div></div>
  return <div class={`chart${out ? ' out' : ''}`} style={{ width }} aria-label={`The organization of ${here?.name}`}>
    <button type="button" class={`glass ocard top${drag?.over === 'orbit' ? ' drop' : ''}`} data-drop="orbit" title="Give it a name and a colour" style={{ '--c': here?.tint || BLUE } as any} onClick={name}><span class="orb"><Face mood="happy" size={62} /></span><span><b>{here?.orbit} <em>· Chief of {here?.name}</em></b><span>{p.brain ? modelName(s, p.brain.engine, p.brain.model) : ''} · plans and reports to you</span></span></button>
    {R.length > 0 && <div class="stem" />}
    <div class="cards" style={{ '--n': R.length } as any}>{R.map((x, i) => <section class={`glass ocard${drag?.over === x.lead.id ? ' drop' : ''}`} data-drop={x.lead.id} key={x.lead.id} style={{ '--i': i } as any}>
      <button type="button" {...grip(x.lead, 'ohead')} title={x.lead.status} onClick={() => go('agent', x.lead.id)}><Face a={x.lead} size={50} /><span class="grow"><b>{x.lead.name}</b><span>{x.lead.role} leader</span><span>{modelName(s, x.lead.engine, x.lead.model)}</span></span><em class={x.lead.mood === 'asking' ? 'hot' : ''}>{x.lead.state === 'idle' ? 'Ready' : x.lead.mood === 'asking' ? 'Asking' : x.lead.state === 'error' ? 'Stuck' : x.lead.state === 'stopped' ? 'Stopped' : 'Working'}</em></button>
      {x.subs.map((a) => <button type="button" {...grip(a, 'rowline')} key={a.id} title={a.status} onClick={() => go('agent', a.id)}><Face a={a} size={30} /><b>{a.name}</b><span>{a.role} · {modelName(s, a.engine, a.model)}</span></button>)}
      <button type="button" class="add" onClick={() => sub(x.lead.id)}>+ Sub-agent</button>{bar(u.of(teamOf(x)), u.said(teamOf(x)))}</section>)}</div>
    {!R.length && <p class="dim" style={{ marginTop: 18 }}>This department has no leaders yet. Generate an agent to give it one.</p>}
    <div class="stats"><Stats s={s} /></div>
  </div>
}
