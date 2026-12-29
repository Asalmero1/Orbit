import { useEffect, useRef, useState } from 'preact/hooks'
import type { Skill, SkillFound, SkillView } from '../shared'
import { Btn, Face, Field, Modal, num, Seg, type Ctx } from './ui'

type Tab = 'mine' | 'import' | 'find'
const SHELVES: [string, string][] = [['dpearson2699/swift-ios-skills', 'Swift and iOS'], ['twostraws/swiftui-agent-skill', 'SwiftUI by Paul Hudson'], ['anthropics/skills', 'Anthropic'], ['openai/skills', 'OpenAI']]
const isRepo = (t: string) => /^(https?:\/\/|npx\s)/.test(t.trim()) || /^[\w-]+\/[\w.-]+$/.test(t.trim())
const match = (q: string, ...t: (string | undefined)[]) => { const all = t.join(' ').toLowerCase(); return q.toLowerCase().split(/\s+/).every((w) => all.includes(w)) }

export function SkillsScreen({ s, act, confirm }: Ctx) {
  const mine = s.settings.skills, agents = s.space.agents
  const [tab, setTab] = useState<Tab>(mine.length ? 'mine' : 'import'), [q, setQ] = useState(''), [here, setHere] = useState<SkillFound[] | null>(null), [extra, setExtra] = useState<SkillFound[]>([])
  const [ask, setAsk] = useState(''), [hits, setHits] = useState<{ title: string; list: SkillFound[] } | null>(null), [busy, setBusy] = useState(''), [filter, setFilter] = useState('')
  const [view, setView] = useState<{ v: SkillView; id?: string } | null>(null), [draft, setDraft] = useState<Skill | null>(null), turn = useRef(0)
  const scan = async () => { const l = await act('scanSkills'); setHere(l || []) }
  useEffect(() => { if (tab === 'import') void scan() }, [tab])
  const work = async <T,>(what: string, f: () => Promise<T>): Promise<T | undefined> => { const n = ++turn.current; setBusy(what); try { const r = await f(); return n === turn.current && r !== false ? r : undefined } finally { if (n === turn.current) setBusy('') } }
  // What is installed can change while a list is on screen, so the lists follow it.
  const mark = (key: string) => { const f = (l: SkillFound[]) => l.map((x) => (x.key === key ? { ...x, state: 'have' as const } : x)); setHere((l) => l && f(l)); setExtra(f); setHits((h) => h && { ...h, list: f(h.list) }) }
  const install = async (key: string, slug?: string) => { const id = await act('installSkill', key, slug); if (!id) return ''; mark(key); if (slug) setHits((h) => h && { ...h, list: h.list.map((x) => (x.slug === slug ? { ...x, state: 'have' as const } : x)) }); return id as string }
  const browse = async (repo: string, title: string) => { setFilter(''); const l = await work(`Opening ${title}`, () => act('browseSkills', repo)); if (l) setHits({ title, list: l }) }
  const search = async () => { const t = ask.trim(); if (!t) return; if (isRepo(t)) return browse(t, t.replace(/^.*(?:github\.com|skills\.sh)\//, '')); setFilter(''); const l = await work('Searching', () => act('findSkills', t)); if (l) setHits({ title: `Results for "${t}"`, list: l }) }
  const look = async (x: SkillFound) => { const v = await work(`Opening ${x.name}`, () => (x.key ? act('viewSkill', x.key) : act('locateSkill', x.from, x.slug))); if (v) setView({ v }) }
  const open = async (id: string) => { const v = await act('openSkill', id); if (v) setView({ v, id }) }
  const kit = view?.id ? mine.find((k) => k.id === view.id) : undefined

  const row = (x: SkillFound, verb = 'Install', source = true) => <div class="skill" key={x.key || `${x.from}/${x.slug}`}><button type="button" class="grow what" onClick={() => look(x)} aria-label={`Read ${x.name}`}><b>{x.name}</b>{x.about && <span class="about">{x.about}</span>}{source && <span class="dim small">{x.from}{x.installs ? `, ${num(x.installs)} installs` : ''}</span>}</button>
    {x.state === 'have' ? <span class="dim small">Installed</span> : x.key ? <Btn main={x.state === 'changed'} disabled={!!busy} aria-label={`${x.state === 'changed' ? 'Update' : verb} ${x.name}`} onClick={() => work(`Installing ${x.name}`, () => install(x.key))}>{x.state === 'changed' ? 'Update' : verb}</Btn> : <Btn disabled={!!busy} onClick={() => look(x)}>Read</Btn>}</div>
  const groups = (l: SkillFound[]) => [...new Set(l.map((x) => x.from))].map((from) => { const all = l.filter((x) => x.from === from), left = all.filter((x) => x.state !== 'have'); return <section key={from}><div class="row" style={{ marginTop: 26, marginBottom: 6 }}><h3 class="grow" style={{ margin: 0 }}>{from} <span class="dim" style={{ fontWeight: 400 }}>{all.length}</span></h3>{left.length > 1 && <Btn disabled={!!busy} aria-label={`Import all from ${from}`} onClick={() => work(`Importing from ${from}`, async () => { for (const x of left) if (!(await install(x.key))) break })}>Import all {left.length}</Btn>}</div>{all.map((x) => row(x, 'Import', false))}</section> })

  return <div class="page"><div class="in">
    <div class="row" style={{ alignItems: 'flex-end' }}><div class="grow"><h2>Skills</h2><p class="sub">Know-how you give to an agent. It opens a skill when a task needs it.</p></div><Btn onClick={() => setDraft({ id: '', name: '', text: '' })}>Write a skill</Btn></div>
    <div class="row wrap" style={{ margin: '20px 0 16px' }}><Seg<Tab> label="Section" value={tab} pick={setTab} list={[['mine', `Installed ${mine.length}`], ['import', 'On this computer'], ['find', 'Find online']]} /><span class="dim small" role="status">{busy && `${busy}…`}</span></div>

    {tab === 'mine' && <>
      {mine.length > 6 && <input style={{ borderRadius: 22, marginBottom: 12 }} aria-label="Search your skills" placeholder="Search your skills" value={q} onInput={(e) => setQ(e.currentTarget.value)} />}
      {mine.filter((k) => match(q, k.name, k.about, k.text, k.from)).map((k) => <div class="skill" key={k.id}><button type="button" class="grow what" onClick={() => open(k.id)} aria-label={`Open ${k.name}`}><b>{k.name}</b><span class="about">{k.about || k.text}</span><span class="dim small">{k.from || 'Written by you'}{k.files && k.files > 1 ? `, ${k.files} files` : ''}</span></button>
        <div class="give" role="group" aria-label={`Who has ${k.name}`}>{agents.map((a) => { const on = a.skills.includes(k.id); return <button type="button" key={a.id} aria-pressed={on} aria-label={`${a.name} has ${k.name}`} title={on ? `${a.name} has it` : `Give it to ${a.name}`} onClick={() => act('giveSkill', a.id, k.id, !on)}><Face a={a} mood="idle" size={36} /></button> })}</div></div>)}
      {!mine.length && <p class="dim" style={{ padding: '20px 0' }}>None yet. Import the ones your other AI tools have, find new ones, or write your own.</p>}
      {mine.length > 0 && <p class="dim small" style={{ marginTop: 16 }}>{agents.length ? 'Choose a face to give the skill to that agent. A few well-chosen skills work better than many. Small local models often do better with none, or with a short one you write yourself: long ones distract them.' : 'Generate an agent, then give it the skills it needs here.'}</p>}
    </>}

    {tab === 'import' && <>
      <div class="row"><p class="dim small grow">Skills that Claude Code, Codex and other AI tools keep on this computer. Orbit makes its own copy and leaves theirs alone.</p><Btn onClick={async () => { const l = await act('pickSkills'); if (l) setExtra(l) }}>Choose a folder…</Btn></div>
      {groups(extra)}{here && groups(here.filter((x) => !extra.some((y) => y.key === x.key)))}
      {!here && <p class="dim" style={{ padding: '20px 0' }}>Looking…</p>}{here && !here.length && !extra.length && <p class="dim" style={{ padding: '20px 0' }}>No skills from other tools here. You can choose a folder, or find new ones online.</p>}
    </>}

    {tab === 'find' && <>
      <form class="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); void search() }}><input aria-label="Search for skills" placeholder="Search, such as SwiftUI, or paste a GitHub address" style={{ borderRadius: 22 }} value={ask} onInput={(e) => setAsk(e.currentTarget.value)} /><Btn main type="submit" disabled={!!busy}>Search</Btn></form>
      <div class="row wrap" style={{ marginTop: 14, gap: 8 }}><span class="dim small">Collections</span><div class="seg" role="group" aria-label="Collections">{SHELVES.map(([r, n]) => <button type="button" key={r} title={r} disabled={!!busy} onClick={() => browse(r, n)}>{n}</button>)}</div></div>
      {hits ? <><div class="row" style={{ margin: '22px 0 6px' }}><h3 class="grow" style={{ margin: 0 }}>{hits.title} <span class="dim" style={{ fontWeight: 400 }}>{hits.list.length}</span></h3>{hits.list.length > 12 && <input style={{ maxWidth: 260, minHeight: 38, borderRadius: 20 }} aria-label="Filter this list" placeholder="Filter this list" value={filter} onInput={(e) => setFilter(e.currentTarget.value)} />}</div>{hits.list.filter((x) => match(filter, x.name, x.about, x.from)).map((x) => row(x))}{!hits.list.length && <p class="dim" style={{ padding: '14px 0' }}>Nothing found. Try another word.</p>}</>
        : <p class="dim small" style={{ marginTop: 20 }}>Your search words go to skills.sh, a public directory of skills. The skills themselves come from GitHub. Nothing about your projects is sent.</p>}
    </>}
  </div>

    {view && <Modal title={view.v.name} close={() => setView(null)}><div class="wide">
      <p class="dim small">{view.v.from}{view.v.files.length > 1 ? `, ${view.v.files.length} files` : ''}{view.v.license ? `. License: ${view.v.license}` : ''}</p>{view.v.about && <p style={{ marginTop: 10 }}>{view.v.about}</p>}
      {(!view.id || view.v.scripts > 0) && <ul class="cautions">{!view.id && <li>Agents follow a skill as if you had written it. Read it first, above all when you do not know its author.</li>}{view.v.scripts > 0 && <li>It brings {view.v.scripts} script{view.v.scripts > 1 ? 's' : ''}. Orbit does not run them. An agent may, under the same permissions as any other command.</li>}</ul>}
      <pre tabIndex={0} aria-label="Instructions">{view.v.text}</pre>
      {view.v.files.length > 1 && <details><summary class="link">Files</summary><p class="mono dim text small" style={{ marginTop: 6 }}>{view.v.files.join('\n')}</p></details>}
      {kit && agents.length > 0 && <><span class="label">Who has it</span><div class="seg">{agents.map((a) => { const on = a.skills.includes(kit.id); return <button type="button" key={a.id} aria-pressed={on} onClick={() => act('giveSkill', a.id, kit.id, !on)}>{a.name}</button> })}</div></>}
      <div class="row" style={{ marginTop: 18 }}>{!view.id && (view.v.state === 'have' ? <span class="dim">Installed</span> : <Btn main big disabled={!!busy} onClick={() => work(`Installing ${view.v.name}`, async () => { const id = await install(view.v.key, view.v.slug); if (id) await open(id) })}>{view.v.state === 'changed' ? 'Update' : 'Install'}</Btn>)}
        <Btn big main={!!view.id} onClick={() => setView(null)}>{view.id ? 'Done' : 'Close'}</Btn>{kit && !kit.origin && <Btn big onClick={() => { setDraft(kit); setView(null) }}>Edit</Btn>}{/^[\w-]+\/[\w.-]+$/.test(view.v.from) && <Btn big onClick={() => act('skillPage', view.v.from)}>See on GitHub</Btn>}
        {kit && <Btn big warn style={{ marginLeft: 'auto' }} onClick={() => { setView(null); confirm({ title: `Remove ${kit.name}?`, text: kit.origin ? 'Orbit deletes its own copy, and the agents that have it lose it. The original stays where it came from.' : 'You wrote this skill in Orbit, so it is deleted for good.', yes: 'Remove', act: () => { void act('removeSkill', kit.id).then(() => { if (tab === 'import') void scan() }) } }) }}>Remove</Btn>}</div>
    </div></Modal>}
    {draft && <Modal title={draft.id ? 'Edit skill' : 'Write a skill'} close={() => setDraft(null)}><form onSubmit={async (e) => { e.preventDefault(); if (await act('writeSkill', draft)) { setDraft(null); setTab('mine') } }}><Field label="Name"><input required maxLength={64} value={draft.name} onInput={(e) => setDraft({ ...draft, name: e.currentTarget.value })} /></Field><Field label="Instructions"><textarea required rows={10} placeholder="Such as: Use only modifiers this project already uses. Change only the view I name." value={draft.text} onInput={(e) => setDraft({ ...draft, text: e.currentTarget.value })} /></Field><div class="row" style={{ marginTop: 18 }}><Btn main big type="submit">Save</Btn><Btn big onClick={() => setDraft(null)}>Cancel</Btn></div></form></Modal>}
  </div>
}
