// What the person does to an agent with the mouse: the menu of a right click, and dragging it to another place in the organization.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Agent, Snapshot } from '../shared'
import { Face, running, type Act, type Question } from './ui'

export interface Drag { id: string; over: string }
export interface Spot { id: string; x: number; y: number }
/** Everything an agent's button needs to open its menu and to be dragged or dropped on. */
export type Grip = (a: Agent, cls?: string) => Record<string, any>
const many = (n: number) => `${n} sub-agent${n === 1 ? '' : 's'}`
const leaderOf = (agents: Agent[], a: Agent) => (a.boss && agents.find((x) => x.id === a.boss && !x.boss)) || undefined

/** Where a dragged agent lands when dropped on something: the id of its new leader, 'orbit' for a leader of its own, or nothing when it cannot go there. */
export function landing(agents: Agent[], id: string, on: string) {
  const a = agents.find((x) => x.id === id); if (!a || a.temp) return ''
  if (on === 'orbit') return a.boss ? 'orbit' : ''
  const t = agents.find((x) => x.id === on); if (!t) return ''
  const b = leaderOf(agents, t) || t
  return b.id === a.id || b.temp || a.boss === b.id ? '' : b.id
}

/** Dragging starts after a small move, so a click stays a click. Whatever has data-drop under the pointer is where it lands. */
export function useArrange(on: boolean, agents: Agent[], drop: (id: string, to: string) => void) {
  const [drag, setDrag] = useState<Drag | null>(null), ghost = useRef<HTMLDivElement>(null), now = useRef({ agents, drop, x: 0, y: 0 }); now.current.agents = agents; now.current.drop = drop
  const from = (id: string) => (e: PointerEvent) => {
    if (!on || e.button !== 0) return
    const x0 = e.clientX, y0 = e.clientY; let live = false, dead = false, over = ''
    const move = (m: PointerEvent) => {
      if (dead) return
      if (!live) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 7) return; live = true; setDrag({ id, over: '' }) }
      now.current.x = m.clientX; now.current.y = m.clientY; if (ghost.current) ghost.current.style.transform = `translate(${m.clientX + 14}px, ${m.clientY + 14}px)`
      const to = document.elementsFromPoint(m.clientX, m.clientY).map((el) => landing(now.current.agents, id, (el.closest('[data-drop]') as HTMLElement | null)?.dataset.drop || '')).find(Boolean) || ''
      if (to !== over) { over = to; setDrag({ id, over }) }
    }
    const key = (k: KeyboardEvent) => { if (k.key === 'Escape' && live && !dead) { k.stopPropagation(); dead = true; setDrag(null) } }
    const end = (u: Event) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('keydown', key, true)
      if (!live) return
      // The click that follows a drag belongs to nobody.
      const stop = (c: Event) => { c.stopPropagation(); c.preventDefault() }; addEventListener('click', stop, true); setTimeout(() => removeEventListener('click', stop, true))
      setDrag(null); if (over && !dead && u.type === 'pointerup') now.current.drop(id, over)
    }
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('keydown', key, true)
  }
  return { drag, ghost, from, at: now.current }
}

/** What follows the pointer while an agent is carried, saying where it would land. */
export function Ghost({ s, drag, box, at, chief }: { s: Snapshot; drag: Drag; box: { current: HTMLDivElement | null }; at: { x: number; y: number }; chief: string }) {
  const all = s.space.agents, a = all.find((x) => x.id === drag.id), b = all.find((x) => x.id === drag.over), mine = all.filter((x) => x.boss === drag.id).length; if (!a) return null
  return <div class={`glass ghost${drag.over ? ' ok' : ''}`} ref={box} style={{ transform: `translate(${at.x + 14}px, ${at.y + 14}px)` }} role="status"><Face a={a} size={34} /><span><b>{a.name}</b><span>{drag.over === 'orbit' ? `Becomes a leader, under ${chief}` : b ? `Goes under ${b.name}${mine ? `, with its ${many(mine)}` : ''}` : a.boss ? `Drop it on a leader, or on ${chief}` : 'Drop it on another leader'}</span></span></div>
}

/** The menu of a right click on an agent. */
export function AgentMenu({ s, at, org, close, go, act, confirm, say }: { s: Snapshot; at: Spot; org: boolean; close(): void; go(screen: string, agent?: string, tab?: string): void; act: Act; confirm(q: Question): void; say(text: string): void }) {
  const all = s.space.agents, a = all.find((x) => x.id === at.id), box = useRef<HTMLDivElement>(null), [xy, setXY] = useState({ x: at.x, y: at.y })
  useLayoutEffect(() => { const r = box.current?.getBoundingClientRect(); if (r) setXY({ x: Math.max(8, Math.min(at.x, innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, innerHeight - r.height - 8)) }); (box.current?.querySelector('button') as HTMLElement | null)?.focus() }, [at.id, at.x, at.y])
  useEffect(() => {
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) close() }, key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return }
      const list = [...(box.current?.querySelectorAll('button') || [])] as HTMLElement[], i = list.indexOf(document.activeElement as HTMLElement)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus() }
    }
    addEventListener('pointerdown', out, true); addEventListener('keydown', key, true); addEventListener('blur', close); addEventListener('resize', close)
    return () => { removeEventListener('pointerdown', out, true); removeEventListener('keydown', key, true); removeEventListener('blur', close); removeEventListener('resize', close) }
  }, [])
  if (!a) return null
  const mine = all.filter((x) => x.boss === a.id), boss = leaderOf(all, a), leaders = org && !a.temp ? all.filter((x) => !leaderOf(all, x) && !x.temp && x.id !== a.id && x.id !== boss?.id) : []
  const item = (name: string, run: () => void, o: { title?: string; cls?: string } = {}) => <button type="button" role="menuitem" key={name} class={o.cls} title={o.title} onClick={() => { close(); run() }}>{name}</button>
  const move = (to: Agent | null) => async () => { if (await act('move', a.id, to?.id || '') !== false) say(to ? `${a.name} now reports to ${to.name}.` : `${a.name} is a leader now.`) }
  return <div class="glass menu" ref={box} role="menu" aria-label={`Actions for ${a.name}`} style={{ left: xy.x, top: xy.y }} onContextMenu={(e) => e.preventDefault()}>
    <div class="mhead"><Face a={a} size={30} /><span><b>{a.name}</b><span>{a.role}{org && boss ? `, under ${boss.name}` : org && !a.temp ? ', leader' : ''}</span></span></div>
    {item('Open', () => go('agent', a.id))}
    {item('Restart', async () => { if (await act('restart', a.id) !== false) say(`${a.name} starts again with a clear head.`) }, { title: 'It stops, forgets its conversation and begins its task again. The files it changed stay' })}
    {org && !a.temp && (boss || leaders.length > 0) && <><hr /><div class="mlabel">Reorganize</div>{boss && item('Make it a leader', move(null))}<div class="mlist">{leaders.map((x) => item(`Move under ${x.name}`, move(x), { title: mine.length ? `Its ${many(mine.length)} go with it` : undefined }))}</div></>}
    <hr />{item('Delete…', () => confirm({ title: `Delete ${a.name}?`, text: [running(a) ? `${a.name} is working now and stops at once.` : '', a.changed ? `${a.name} has ${a.changed} changed file${a.changed > 1 ? 's' : ''} that you have not applied. They will be deleted too.` : 'Its copies of the projects and its history are deleted.', mine.length ? `Its ${many(mine.length)} stay, as leaders.` : '', 'This cannot be undone.'].filter(Boolean).join(' '), yes: 'Delete', act: () => { act('remove', a.id) } }), { cls: 'bad' })}
  </div>
}
