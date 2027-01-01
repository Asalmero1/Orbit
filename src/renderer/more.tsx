// Screens and pieces of the newer features: attaching and speaking, proof, temps, triggers, the outside, the night shift.
import { useEffect, useRef, useState } from 'preact/hooks'
import { cannotRead, EVENTS, PERIODS, tokensUsed, type Agent, type EngineId, type EventId, type Proof, type Report, type Trigger } from '../shared'
import { Bar, Btn, clock, Face, Field, Modal, num, repo, running, Seg, Setting, when, type Act, type Ctx } from './ui'

export interface Attached { path: string; name: string; size: number }
// Files dropped somewhere else in the window wait here until the text box of the one they are for takes them.
const handed = new Map<string, Attached[]>()
export const handOver = (to: string, list: Attached[]) => { handed.set(to, [...(handed.get(to) || []), ...list].slice(0, 8)); dispatchEvent(new CustomEvent('orbit-files', { detail: to })) }
export const takeOver = (to: string) => { const l = handed.get(to) || []; handed.delete(to); return l }
/** Sends dropped or pasted files to Orbit, which keeps a copy. A folder, or a file that is too large, is left out and said. */
export async function upload(act: Act, list: File[]): Promise<Attached[]> {
  const got: Attached[] = []; let folder = false
  for (const f of list.slice(0, 8)) { let b: Uint8Array; try { b = new Uint8Array(await f.arrayBuffer()) } catch { folder = true; continue } const x = await act('attachBytes', f.name || 'pasted.png', b); if (x) got.push(x) }
  if (folder) await act('oops', 'A folder cannot be attached. Drop the files themselves.')
  return got
}
/** The attached files as chips. One an engine may not be able to read is marked, and the reason stands below. */
export function Chips({ files, engine, remove }: { files: Attached[]; engine?: EngineId; remove(f: Attached): void }) {
  const why = engine ? [...new Set(files.map((f) => cannotRead(engine, f.name)).filter(Boolean))] : []
  return files.length ? <><div class="chips" role="list" aria-label="Attached">{files.map((f) => { const no = engine ? cannotRead(engine, f.name) : ''; return <span role="listitem" key={f.path} class={no ? 'unsure' : ''} title={no || undefined}><span class="cut">{f.name}</span><span class="dim">{size(f.size)}</span><button type="button" aria-label={`Remove ${f.name}`} onClick={() => remove(f)}>×</button></span> })}</div>{why.map((t) => <p class="small unsure-note" role="note" key={t}>{t}.</p>)}</> : null
}
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} kB`)
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={d} /></svg>

/** A recording as a WAV file with one channel at 16 kHz, which is what the speech tool reads. */
async function toWav(blob: Blob) {
  const ctx = new AudioContext(), heard = await ctx.decodeAudioData(await blob.arrayBuffer()); void ctx.close()
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(heard.duration * 16000)), 16000), src = off.createBufferSource(); src.buffer = heard; src.connect(off.destination); src.start()
  const pcm = (await off.startRendering()).getChannelData(0), out = new DataView(new ArrayBuffer(44 + pcm.length * 2)), put = (at: number, t: string) => { for (let i = 0; i < t.length; i++) out.setUint8(at + i, t.charCodeAt(i)) }
  put(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); put(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, 16000, true); out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); put(36, 'data'); out.setUint32(40, pcm.length * 2, true)
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true)
  return new Uint8Array(out.buffer)
}

/** The box where the person writes to an agent: text, files, a screenshot, or their voice. */
export function Composer({ s, act, a, small, project, after, children }: Pick<Ctx, 's' | 'act'> & { a: Agent; small?: boolean; project?: string; after?(): void; children?: preact.ComponentChildren }) {
  const [note, setNote] = useState(''), [files, setFiles] = useState<Attached[]>([]), [mic, setMic] = useState<'' | 'on' | 'work'>(''), rec = useRef<MediaRecorder | null>(null), held = useRef(false), busy = running(a)
  useEffect(() => { setNote(''); setFiles(takeOver(a.id)); const f = (e: Event) => { if ((e as CustomEvent).detail === a.id) add(takeOver(a.id)) }; addEventListener('orbit-files', f); return () => removeEventListener('orbit-files', f) }, [a.id])
  useEffect(() => () => { try { rec.current?.stream.getTracks().forEach((t) => t.stop()) } catch { /* already closed */ } }, [])
  const add = (list: (Attached | null | false)[]) => setFiles((f) => [...f, ...list.filter((x): x is Attached => !!x && !f.some((y) => y.path === x.path))].slice(0, 8))
  const bytes = async (list: File[]) => add(await upload(act, list))
  const send = async (temp = false) => { const t = note.trim(), f = files; if (!t && !f.length) return; setNote(''); setFiles([]); after?.(); if (await act(temp ? 'temp' : 'say', a.id, t, project, f.map((x) => x.path)) === false) { setNote(t); setFiles(f) } }
  const stop = () => { held.current = false; if (rec.current?.state === 'recording') rec.current.stop() }
  const speak = async () => {
    if (mic) return stop()
    if (await act('voiceReady') !== true) return
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), r = rec.current = new MediaRecorder(stream), parts: Blob[] = []
      r.ondataavailable = (e) => parts.push(e.data)
      r.onstop = async () => { stream.getTracks().forEach((t) => t.stop()); setMic('work'); try { const text = await act('transcribe', await toWav(new Blob(parts, { type: r.mimeType }))); if (text) setNote((n) => (n.trim() ? `${n.trim()} ${text}` : text)) } catch { await act('oops', 'That recording could not be read. Try again.') } setMic('') }
      r.start(); setMic('on')
    } catch { setMic(''); await act('oops', 'Orbit could not use the microphone. Allow it in System Settings, Privacy and Security.') }
  }
  return <form class="composer" style={small ? { gap: 6 } : { padding: '12px 28px 20px', borderTop: 'var(--line)' }} onSubmit={(e) => { e.preventDefault(); void send() }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const l = [...(e.dataTransfer?.files || [])]; if (l.length) void bytes(l) }}>
    <Chips files={files} engine={a.engine} remove={(f) => setFiles(files.filter((x) => x !== f))} />
    <div class="row" style={{ gap: small ? 4 : 8 }}>
      <button type="button" class="round" aria-label="Attach files" title="Attach files" onClick={async () => add((await act('attachPick')) || [])}><Icon d="M19 11.5l-7 7a4.5 4.5 0 0 1-6.4-6.4l7.5-7.4a3 3 0 0 1 4.2 4.2l-7.4 7.4a1.5 1.5 0 0 1-2.1-2.1l6.7-6.7" /></button>
      {!small && s.platform === 'darwin' && <button type="button" class="round" aria-label="Attach a screenshot" title="Take a screenshot of part of the screen" onClick={async () => add([await act('attachShot')])}><Icon d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M9 9h6v6H9z" /></button>}
      <input aria-label={small ? `Message for ${a.name}` : `Tell ${a.name} something`} placeholder={mic === 'on' ? 'Listening… release Option or press the microphone to finish' : mic === 'work' ? 'Writing down what you said…' : busy ? `Guide ${a.name} while it works` : small ? `Give ${a.name} a task` : `Tell ${a.name} what to do`} style={{ borderRadius: 22 }} value={note} onInput={(e) => setNote(e.currentTarget.value)}
        onPaste={(e) => { const l = [...(e.clipboardData?.files || [])]; if (l.length) { e.preventDefault(); void bytes(l) } }}
        onKeyDown={(e) => { if (e.key === 'Alt' && !e.repeat && !mic && !note && s.settings.voice?.tool && s.settings.voice.model) { held.current = true; void speak() } }} onKeyUp={(e) => { if (e.key === 'Alt' && held.current) stop() }} onBlur={() => held.current && stop()} />
      <button type="button" class={`round${mic === 'on' ? ' live' : ''}`} aria-pressed={mic === 'on'} disabled={mic === 'work'} aria-label={mic === 'on' ? 'Stop listening' : 'Speak instead of typing'} title={s.settings.voice?.tool && s.settings.voice.model ? 'Speak instead of typing. Or hold Option in the empty box' : 'Typing by voice. Set it up in Settings, General'} onClick={speak}><Icon d="M12 4a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0v-5A2.5 2.5 0 0 0 12 4M6 11.5a6 6 0 0 0 12 0M12 17.5V20" /></button>
      {children}
      {!small && !a.temp && <Btn big title={`A temp is a short-lived copy of ${a.name}. It does this one job beside ${a.name} and leaves when the job is in your folder`} onClick={() => send(true)}>Give to a temp</Btn>}
      <Btn main big={!small} type="submit">Send</Btn>
    </div></form>
}

const MARK: Record<string, [string, string]> = { true: ['Passed', '#5fd0b0'], false: ['Failed', '#ff8f8f'], null: ['Not checked', '#ffc98a'] }
function Shot({ act, name, title }: { act: Act; name: string; title: string }) { const [src, set] = useState(''); useEffect(() => { let live = true; act('picture', name).then((v) => live && v && set(v)); return () => { live = false } }, [name]); return src ? <img class="shot" src={src} alt={title} /> : <p class="dim small">The picture is no longer on this computer.</p> }
/** What shows that a change works: real results of commands Orbit ran, pictures, and what was not checked. */
export const ProofList = ({ act, proof }: { act: Act; proof: Proof[] }) => <div class="proof">{proof.map((x, i) => { const [word, tone] = MARK[String(x.ok)]; return <div class="item" key={i}><div class="row" style={{ gap: 10 }}><span class="mark" style={{ color: tone, borderColor: tone }}>{x.kind === 'picture' ? 'Picture' : word}</span><b class="grow text">{x.title}</b><span class="dim small">{x.kind === 'check' ? 'The check of the project' : x.kind === 'command' ? 'Run by Orbit' : x.kind === 'unchecked' ? 'Said by the agent' : 'Made by the agent'}, {clock(x.at)}</span></div>{x.command && <pre class="mono" style={{ margin: '8px 0 0' }}>$ {x.command}</pre>}{x.kind === 'picture' && x.picture ? <Shot act={act} name={x.picture} title={x.title} /> : x.detail && (x.kind === 'unchecked' ? <div class="soft text" style={{ marginTop: 6 }}>{x.detail}</div> : <details style={{ marginTop: 6 }}><summary class="dim small">What it printed</summary><pre>{x.detail}</pre></details>)}</div> })}</div>
export function ProofTab({ s, act, a }: Pick<Ctx, 's' | 'act'> & { a: Agent }) {
  const list = s.space.tasks.filter((t) => t.agent === a.id && t.proof?.length).slice(-5).reverse()
  return list.length ? <>{list.map((t) => <section key={t.id} style={{ marginBottom: 28, maxWidth: 820 }}><div style={{ fontSize: 17, fontWeight: 500 }}>{t.title}</div><div class="dim small">{repo(s, t.project)?.name}, {when(t.at)}. {t.proof!.filter((x) => x.ok).length} passed, {t.proof!.filter((x) => x.ok === false).length} failed, {t.proof!.filter((x) => x.ok === null).length} not checked.</div><ProofList act={act} proof={t.proof!} /></section>)}</> : <p class="dim" style={{ maxWidth: 620 }}>No proof yet. When {a.name} finishes a change, the result of the project's check shows up here, with every command {a.name} asked Orbit to run to show that the change works, and what it could not check.{['gemini', 'grok', 'cursor', 'custom'].includes(a.engine) ? ' This engine cannot ask Orbit to run a proof, so only the check of the project appears.' : ''}</p>
}

/** The token limits of the sector, with how much of each is used. */
export function TokenLimits({ s, act }: Pick<Ctx, 's' | 'act'>) {
  const l = s.settings.limits, used = tokensUsed(s.space)
  return <><h3>Token limits</h3><p class="dim small">For the whole team of this sector, counted over a moving window. At a limit, agents on outside engines stop and nothing new starts. 0 means no limit. Local models are free and do not count.</p>
    {PERIODS.map(([k, name]) => <div class="item row" key={k} style={{ gap: 14 }}><span style={{ width: 150 }}>{name}</span><span class="grow row" style={{ gap: 10 }}><Bar n={l.tokens[k] ? (used[k] / l.tokens[k]) * 100 : 0} /><span class="dim small">{num(used[k])} used</span></span><input type="number" min="0" step="100000" style={{ width: 150 }} aria-label={`Token limit: ${name.toLowerCase()}`} value={l.tokens[k]} onChange={(e) => act('saveSettings', { limits: { ...l, tokens: { ...l.tokens, [k]: Math.max(0, Math.round(+e.currentTarget.value || 0)) } } })} /></div>)}</>
}

/** Rules every agent of the sector reads, and what Orbit does by itself when something happens. */
export function Rules({ s, act, go }: Pick<Ctx, 's' | 'act' | 'go'>) {
  const set = s.settings, p = s.space, [rules, setRules] = useState(set.rules), [e, edit] = useState<(Partial<Trigger> & { url?: string }) | null>(null), [copied, setCopied] = useState(false), name = (id?: string) => p.agents.find((a) => a.id === id)?.name || 'an agent that left'
  const saveAll = (list: Partial<Trigger>[]) => act('saveSettings', { triggers: list })
  const says = (t: Trigger) => `${EVENTS.find((x) => x[0] === t.on)?.[1]}: ${t.do === 'send' ? `send a message to ${t.to || 'an address'}` : `give it to ${name(t.agent)}${t.hold ? ', after you say yes' : ''}`}`
  return <>
    <h3 style={{ marginTop: 0 }}>Rules of this sector</h3><p class="dim small">Every agent here reads them before each task, and Orbit reads them when it plans. Write them as you would tell a new teammate.</p>
    <textarea rows={7} aria-label="Rules of this sector" placeholder={'Dates are always UTC.\nNever change the public API without a note in CHANGELOG.md.\nTests live next to the code they test.'} value={rules} onInput={(v) => setRules(v.currentTarget.value)} onBlur={() => rules !== set.rules && act('saveSettings', { rules })} /><div class="dim small" style={{ marginTop: 6 }}>{rules === set.rules ? (rules.trim() ? 'Saved.' : 'No rules yet.') : 'Saved when you leave the box.'}</div>
    <div class="row" style={{ marginTop: 30 }}><div class="grow"><h3 style={{ margin: 0 }}>Triggers</h3></div><Btn onClick={() => edit({ name: '', on: 'done', do: 'send', url: '', prompt: '', hold: true, active: true, agent: p.agents[0]?.id })}>Add a trigger</Btn></div>
    <p class="dim small">When something happens, Orbit sends a message out, for example to Slack, or hands the matter to an agent. They work while the app is open.</p>
    {set.triggers.map((t) => <div class="item row" key={t.id} style={{ gap: 14, opacity: t.active ? 1 : 0.6 }}><div class="grow"><b>{t.name || 'Trigger'}</b><div class="dim small">{says(t)}</div></div><Btn onClick={() => edit(t)}>Edit</Btn><button type="button" class="switch" role="switch" aria-checked={t.active} aria-label={`${t.name || 'Trigger'} is on`} onClick={() => saveAll(set.triggers.map((x) => (x.id === t.id ? { ...x, active: !t.active } : x)))}><i /></button></div>)}
    {!set.triggers.length && <p class="dim small" style={{ padding: '10px 0' }}>None yet. A first one could be: when the morning report is ready, send a message to your Slack channel.</p>}
    {set.triggers.some((t) => t.active && t.on === 'build') && <div class="item row"><div class="grow"><div>Builds on GitHub</div><div class="dim small">{s.gh ? 'Orbit looks every five minutes with GitHub\'s own tool, gh, as you signed it in. It reads the newest run of each project\'s branch.' : 'This needs GitHub\'s own command line tool, gh, installed and signed in on this computer.'}</div></div>{s.gh ? <Btn onClick={() => act('checkBuilds')}>Look now</Btn> : <Btn onClick={() => act('install', 'gh')}>How to install</Btn>}</div>}
    {s.callUrl && <div class="item"><div>Address for programs on this computer</div><div class="dim small">A script here can post text to it, for example when a nightly job fails. It works only on this computer, only while Orbit is open, and whoever knows it can hand work to your agent. Keep it to yourself.</div><div class="row" style={{ marginTop: 10, gap: 8 }}><input readOnly class="mono" aria-label="Address for programs on this computer" value={s.callUrl.replace(/\/call\/[0-9a-f]+\//, '/call/••••••/')} /><Btn onClick={async () => { await navigator.clipboard.writeText(`curl -X POST --data-binary "The nightly export failed" ${s.callUrl}`); setCopied(true); setTimeout(() => setCopied(false), 2000) }}>{copied ? 'Copied' : 'Copy as a command'}</Btn></div></div>}
    {e && <Modal title={e.id ? 'Edit trigger' : 'New trigger'} close={() => edit(null)}><form onSubmit={async (v) => { v.preventDefault(); const list = e.id ? set.triggers.map((x) => (x.id === e.id ? e : x)) : [...set.triggers, e]; if (await saveAll(list) !== false) edit(null) }}>
      <Field label="Name"><input required maxLength={60} placeholder="Tell the channel" value={e.name} onInput={(v) => edit({ ...e, name: v.currentTarget.value })} /></Field>
      <Field label="When"><select aria-label="When" value={e.on} onChange={(v) => edit({ ...e, on: v.currentTarget.value as EventId, ...(v.currentTarget.value === 'call' || v.currentTarget.value === 'build' ? { hold: true } : {}) })}>{EVENTS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
      <span class="label">Then</span><Seg label="Then" list={[['send', 'Send a message out'], ['agent', 'Give it to an agent']]} value={e.do || 'send'} pick={(d) => edit({ ...e, do: d })} />
      {e.do === 'send' ? <><Field label={e.to ? `Address (saved, ${e.to})` : 'Address'}><input type="password" autocomplete="off" class="mono" required={!e.to} placeholder={e.to ? 'Paste a new one to replace it' : 'https://hooks.slack.com/services/…'} value={e.url || ''} onInput={(v) => edit({ ...e, url: v.currentTarget.value })} /></Field><p class="dim small" style={{ marginTop: 8 }}>An incoming webhook of Slack, Discord or any service that takes a posted "text". Orbit sends what happened and a short summary of the agent's words, never code. A project kept local only sends no details. The address is stored locked and is not shown again.</p></>
        : <>{p.agents.length ? <Field label="Agent"><select value={e.agent} onChange={(v) => edit({ ...e, agent: v.currentTarget.value })}>{p.agents.map((a) => <option key={a.id} value={a.id}>{a.name}, {a.role}</option>)}</select></Field> : <p class="wait">Generate an agent first.</p>}<Field label="What it should do with it"><textarea rows={3} placeholder="Look into this and fix what you can." value={e.prompt} onInput={(v) => edit({ ...e, prompt: v.currentTarget.value })} /></Field>
          <Setting name="Ask me first" about={e.on === 'call' || e.on === 'build' ? 'What comes from outside waits in Needs you, Outside, until you say yes. Turn this off only if you trust everything that can reach it' : 'The matter waits in Needs you, Outside, until you say yes'} on={e.hold !== false} flip={(hold) => edit({ ...e, hold })} /></>}
      <div class="row" style={{ marginTop: 18 }}><Btn main big type="submit" disabled={e.do === 'agent' && !p.agents.length}>Save</Btn><Btn big onClick={() => edit(null)}>Cancel</Btn>{e.id && <Btn big warn style={{ marginLeft: 'auto' }} onClick={() => { void saveAll(set.triggers.filter((x) => x.id !== e.id)); edit(null) }}>Remove</Btn>}</div></form></Modal>}
    <p class="dim small item" style={{ marginTop: 26 }}>Rules, triggers and token limits belong to this sector. <button type="button" class="link" onClick={() => go('usage')}>Token limits</button></p>
  </>
}

/** The Orbit folder: where the readable copy of the setup and its backups are, and bringing one back. */
export function HomeFolder({ s, act, confirm }: Pick<Ctx, 's' | 'act' | 'confirm'>) {
  const h = s.home, [said, setSaid] = useState<string[] | null>(null)
  return <div class="item"><div class="row" style={{ gap: 10 }}><div class="grow"><div>Orbit folder</div><div class="dim small">A readable copy of your setup: every agent with its instructions, the rules, memory and limits of each sector, morning reports and the pictures agents made. Keys, trigger addresses and tool servers are never written there.</div><div class="mono dim" style={{ fontSize: 13, marginTop: 4, overflowWrap: 'anywhere' }}>{h.path}</div></div><Btn onClick={() => act('homeOpen')}>Open folder</Btn><Btn aria-label="Change where the Orbit folder is" onClick={() => act('homePick')}>Change…</Btn></div>
    {h.note && <ul class="cautions"><li>{h.note}</li></ul>}
    <div class="row" style={{ marginTop: 14 }}><div class="grow"><div style={{ fontSize: 15 }}>Backups</div><div class="dim small">Orbit keeps a dated copy when your setup changes, and the newest forty. Restoring adds and updates agents, rules, limits and memory. It never removes anything and never turns on bypass.</div></div><Btn onClick={() => act('homeBackup')}>Back up now</Btn></div>
    {h.backups.map((b) => <div class="row small" key={b.name} style={{ gap: 12, padding: '7px 0 0' }}><span class="grow soft">{new Date(b.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}<span class="dim">, {b.agents} agent{b.agents === 1 ? '' : 's'} in {b.sectors} sector{b.sectors === 1 ? '' : 's'}</span></span><button type="button" class="link" aria-label={`Restore the backup ${b.name}`} onClick={() => confirm({ title: 'Restore this backup?', text: `Orbit first backs up how things are now. Then agents, rules, limits and memory from ${new Date(b.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} come back. An agent that is gone is generated again if its project folder is still on this computer. Nothing is removed.`, yes: 'Restore', act: async () => { const r = await act('homeRestore', b.name); if (r !== false) setSaid(r.length ? r : ['Everything in it was already here, and is now as it was then.']) } })}>Restore</button></div>)}
    {!h.backups.length && <p class="dim small" style={{ margin: '8px 0 0' }}>No backup yet. The first one is made when you have an agent, a rule or a memory.</p>}
    {said && <ul class="steps" role="status" style={{ listStyle: 'none', paddingLeft: 0 }}>{said.map((x) => <li key={x}>{x}</li>)}</ul>}</div>
}

/** Setting up typing by voice: the tool comes from the person's package manager, the model is fetched once on their click. */
export function Voice({ s, act }: Pick<Ctx, 's' | 'act'>) {
  const v = s.settings.voice || { tool: false, model: false }
  return <div class="item"><div class="row"><div class="grow"><div>Typing by voice</div><div class="dim small">{v.tool && v.model ? 'Ready. Press the microphone beside a message box, or hold Option in the empty box, and speak. Your voice is turned into text on this computer and goes nowhere else.' : 'Speak to your agents. Your voice is turned into text on this computer, with the free whisper.cpp, and goes nowhere else.'}</div></div>{v.tool && v.model && <span class="soft small">Ready</span>}</div>
    {!(v.tool && v.model) && <ol class="steps"><li class={v.tool ? 'done' : ''}>{v.tool ? 'The speech tool is installed.' : <>Install the speech tool. With Homebrew, run <span class="mono">brew install whisper-cpp</span> in your terminal, then press Check again. <button type="button" class="link" onClick={() => act('install', 'voice')}>Other ways</button> <button type="button" class="link" onClick={() => act('check')}>Check again</button></>}</li><li class={v.model ? 'done' : ''}>{v.model ? 'The speech model is on this computer.' : v.loading !== undefined ? <>Getting the speech model… {v.loading}%</> : <>Get the speech model: one file of about 148 MB from huggingface.co, kept with Orbit's data. <Btn onClick={() => act('voiceModel')}>Get the model</Btn></>}</li></ol>}</div>
}

/** Everything agents and Orbit told each other, to search. */
export function Everyone({ s, go }: Pick<Ctx, 's' | 'go'>) {
  const p = s.space, [q, setQ] = useState(''), words = q.toLowerCase().split(/\s+/).filter(Boolean), name = (x: string) => (x === 'orbit' ? 'Orbit' : x === 'you' ? 'You' : p.agents.find((y) => y.id === x)?.name || 'A former agent')
  const all = [...p.messages.map((m) => ({ at: m.at, who: `${name(m.from)} to ${name(m.to)}`, text: m.text, agent: m.from, tone: '' })), ...p.feed.filter((n) => n.kind === 'you' || n.kind === 'say' || n.kind === 'error').map((n) => ({ at: n.at, who: n.kind === 'you' ? `You to ${name(n.who)}` : name(n.who), text: n.text, agent: n.who, tone: n.kind === 'error' ? 'bad' : n.kind === 'you' ? 'you' : '' }))].sort((a, b) => b.at - a.at)
  const list = all.filter((m) => words.every((w) => `${m.who} ${m.text}`.toLowerCase().includes(w))).slice(0, 200)
  return <><input style={{ margin: '0 0 8px', borderRadius: 22 }} aria-label="Search all messages" placeholder="Search everything that was said" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
    {list.map((m, i) => { const a = p.agents.find((x) => x.id === m.agent); return <div class="item row" key={i} style={{ alignItems: 'flex-start', gap: 12 }}><Face a={a} mood="idle" size={44} /><div class="grow"><div class="dim small">{a ? <button type="button" class="link" onClick={() => go('agent', a.id)}>{m.who}</button> : m.who}, {when(m.at)}</div><div class={`text ${m.tone}`}>{m.text}</div></div></div> })}
    {!list.length && <p class="dim" style={{ padding: '20px 0' }}>{all.length ? 'Nothing matches that search.' : 'Nobody has said anything yet.'}</p>}</>
}
const STATE: Record<string, string> = { held: 'Waits for you', given: 'Given to an agent', sent: 'Sent', failed: 'Did not work', ignored: 'Ignored' }
/** What went out of Orbit and what came in from outside. */
export function OutsideList({ s, act, go }: Pick<Ctx, 's' | 'act' | 'go'>) {
  const p = s.space, list = p.outside || [], trig = (id: string) => s.settings.triggers.find((t) => t.id === id)
  return <>{list.map((o) => { const t = trig(o.trigger), a = p.agents.find((x) => x.id === t?.agent); return <article class="item" key={o.id} style={{ padding: '16px 0' }}><div class="row" style={{ gap: 10 }}><span class="mark" style={{ color: o.state === 'failed' ? '#ff8f8f' : o.state === 'held' ? '#ffc98a' : '#8fd3ff', borderColor: 'currentColor' }}>{STATE[o.state]}</span><b class="grow text">{o.title}</b><span class="dim small">{when(o.at)}</span></div>
      <div class="dim small" style={{ marginTop: 4 }}>{t ? `Trigger "${t.name}"` : 'A trigger that was removed'}{o.note ? `. ${o.note}` : o.state === 'sent' && t?.to ? `, to ${t.to}` : ''}</div>{o.text && <details style={{ marginTop: 6 }}><summary class="dim small">{o.on === 'call' || o.on === 'build' ? 'What came from outside' : 'Details'}</summary><pre>{o.text}</pre></details>}
      {o.state === 'held' && <div class="row" style={{ gap: 8, marginTop: 12 }}><Btn main disabled={!a} onClick={() => act('give', o.id)}>{a ? `Give it to ${a.name}` : 'Its agent is gone'}</Btn><Btn onClick={() => act('ignore', o.id)}>Ignore</Btn></div>}</article> })}
    {!list.length && <p class="dim" style={{ padding: '20px 0' }}>Nothing yet. Messages that triggers send out, failed builds on GitHub and calls from programs on this computer show up here. <button type="button" class="link" onClick={() => go('settings', undefined, 'rules')}>Set up a trigger</button></p>}</>
}

const dur = (ms: number) => { const m = Math.max(1, Math.round(ms / 60_000)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min` }
function Copy({ text }: { text: string }) { const [ok, set] = useState(false); return <Btn onClick={async () => { await navigator.clipboard.writeText(text); set(true); setTimeout(() => set(false), 1800) }}>{ok ? 'Copied' : 'Copy'}</Btn> }
function ReportView({ act, r }: { act: Act; r: Report }) {
  const all = r.goals.flatMap((g) => g.tasks), done = all.filter((t) => t.state === 'done'), stuck = all.filter((t) => t.state !== 'done')
  return <div class="report"><div class="row wrap" style={{ gap: 26 }}>{[[`${done.length} of ${all.length}`, 'tasks done'], [String(stuck.length + r.held.length), 'stuck or waiting'], [r.usd ? `$${r.usd.toFixed(2)}` : num(r.tokens), r.usd ? 'spent' : 'tokens'], [dur(r.endedAt - r.startedAt), 'worked']].map(([n, t]) => <div key={t}><div style={{ fontSize: 26, fontWeight: 500 }}>{n}</div><div class="dim small">{t}</div></div>)}</div>
    <p class="dim small" style={{ marginTop: 10 }}>From {clock(r.startedAt)} to {clock(r.endedAt)}. {r.why}.</p>
    {r.held.length > 0 && <><h3>Waited for you</h3><p class="dim small">Nobody was there to say yes, so these steps were skipped. Give the task again when you are here.</p><ul class="cautions">{r.held.map((h, i) => <li key={i}>{h}</li>)}</ul></>}
    {r.goals.map((g, i) => <section key={i}><h3 class="text">{g.text}</h3>{g.said && <p class="soft small text">{g.said}</p>}
      {g.tasks.map((t, j) => <div class="item" key={j}><div class="row" style={{ gap: 10 }}><span class="mark" style={{ color: t.state === 'done' ? '#5fd0b0' : '#ffc98a', borderColor: 'currentColor' }}>{t.state === 'done' ? 'Done' : 'Stuck'}</span><b class="grow text">{t.title}</b><span class="dim small">{t.agent}{t.project ? `, ${t.project}` : ''}</span></div><div class="dim small text" style={{ marginTop: 4 }}>{t.state === 'done' ? (t.placed ? `${t.files} file${t.files === 1 ? '' : 's'} in your folder, not committed. ` : t.files ? `${t.files} file${t.files === 1 ? '' : 's'} wait for your review. ` : 'No files changed. ') : ''}{t.note}</div>{t.proof.length > 0 && <details style={{ marginTop: 6 }}><summary class="dim small">Proof: {t.proof.filter((x) => x.ok).length} passed, {t.proof.filter((x) => x.ok === false).length} failed, {t.proof.filter((x) => x.ok === null).length} not checked</summary><ProofList act={act} proof={t.proof} /></details>}</div>)}
      {!g.tasks.length && <p class="dim small">No task was started for this goal.</p>}
      {g.tasks.some((t) => t.state === 'done' && t.files) && <div class="commit"><div class="grow"><div class="dim small">Suggested commit message. Orbit never commits: you do.</div><div class="mono text">{g.commit}</div></div><Copy text={g.commit} /></div>}</section>)}
    {r.skipped.length > 0 && <><h3>Not started</h3><p class="dim small">They are still in the queue for the next night.</p>{r.skipped.map((g, i) => <div class="item text" key={i}>{g}</div>)}</>}</div>
}
/** Queue goals for the night, with a budget and an end time, and read in the morning what happened. */
export function NightScreen({ s, act, go }: Ctx) {
  const p = s.space, n = p.night || { goals: [], budget: 0, until: '', on: false }, [text, setText] = useState(''), [seen, setSeen] = useState(''), reports = p.reports || [], shown = reports.find((r) => r.id === seen) || reports[0]
  const save = (v: object) => act('setNight', v), at = n.at ?? -1, ready = !!p.brain && p.agents.length > 0
  const spent = n.on ? [...p.agents.map((a) => a.days), p.orbitDays].reduce((m, x) => m + x.reduce((k, d) => k + d.usd, 0), 0) - (n.usd0 || 0) : 0
  return <div class="page"><div class="in"><div class="row" style={{ alignItems: 'flex-end' }}><div class="grow"><h2>Night shift</h2><p class="sub">Queue goals, set a budget, and go to sleep. In the morning a report says what is done, what is stuck and what it cost.</p></div>{n.on ? <Btn big onClick={() => act('endNight')}>End the shift</Btn> : <Btn main big disabled={!n.goals.length || !ready} onClick={() => act('startNight')}>Start the shift</Btn>}</div>
    {n.on ? <div class="alert" style={{ alignItems: 'flex-start' }}><Face mood="thinking" size={76} /><div class="grow"><div style={{ fontSize: 17, fontWeight: 500 }}>The shift is running{n.until ? ` until ${n.until}` : ''}</div><div class="soft">Goal {Math.min(at + 1, n.goals.length)} of {n.goals.length}{n.budget ? `. $${Math.max(0, spent).toFixed(2)} of $${n.budget} spent` : ''}. {(n.held || []).length ? `${n.held!.length} step${n.held!.length > 1 ? 's' : ''} waited for you and were skipped.` : 'Nothing has needed you so far.'}</div><div class="dim small" style={{ marginTop: 4 }}>Agents keep their permissions. What would need your yes is skipped and written in the report. Keep the app open; with "Stay awake while agents work" the computer does not sleep.</div></div><Btn onClick={() => go('orbit')}>Watch the team</Btn></div>
      : !ready && <p class="wait" style={{ marginTop: 18 }}>{p.brain ? 'Generate an agent first.' : 'Wake Orbit first.'}</p>}
    <h3>Goals for the night</h3>
    {n.goals.map((g, i) => <div class="item row" key={i} style={{ gap: 12, alignItems: 'flex-start', opacity: n.on && i < at ? 0.55 : 1 }}><span class="dim" style={{ width: 22 }}>{i + 1}</span><div class="grow text">{g}{n.on && i === at && <div class="small" style={{ color: '#8fd3ff' }}>Working on it now</div>}{n.on && i < at && <div class="small dim">Worked through</div>}</div>{!n.on && <><button type="button" class="round" aria-label={`Move up: ${g}`} disabled={!i} onClick={() => save({ goals: n.goals.map((x, j) => (j === i - 1 ? g : j === i ? n.goals[i - 1] : x)) })}>↑</button><button type="button" class="round" aria-label={`Remove: ${g}`} onClick={() => save({ goals: n.goals.filter((_, j) => j !== i) })}>×</button></>}</div>)}
    {!n.goals.length && <p class="dim" style={{ padding: '14px 0' }}>Nothing queued. Write a goal as you would tell it to Orbit. They run one after another.</p>}
    {!n.on && <form class="row" style={{ gap: 8, marginTop: 12, alignItems: 'flex-end' }} onSubmit={async (e) => { e.preventDefault(); const t = text.trim(); if (!t) return; if (await save({ goals: [...n.goals, t] }) !== false) setText('') }}><textarea rows={2} aria-label="A goal for the night" placeholder="Add the invite flow to the app and the API, with tests" value={text} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit() } }} /><Btn big type="submit" disabled={n.goals.length >= 12}>Add</Btn></form>}
    {!n.on && <div class="two" style={{ maxWidth: 520 }}><Field label="Budget in dollars (0 for none)"><input type="number" min="0" step="1" value={n.budget} onChange={(e) => save({ budget: Math.max(0, +e.currentTarget.value || 0) })} /></Field><Field label="Start nothing new after (optional)"><input type="time" value={n.until} onChange={(e) => save({ until: e.currentTarget.value })} /></Field></div>}
    {!n.on && <p class="dim small" style={{ marginTop: 10 }}>The budget counts where the engine reports its cost; your daily and token limits hold too. At the end time running tasks may finish. {s.settings.direct ? 'Finished changes go into your folders, not committed.' : 'Finished changes wait for your review.'} Orbit never commits or pushes.{s.settings.reviewPlans ? ' Plans start without waiting for you during the shift.' : ''}</p>}
    {shown && <><div class="row" style={{ marginTop: 34 }}><h3 class="grow" style={{ margin: 0 }}>Morning report</h3>{reports.length > 1 && <select style={{ width: 'auto' }} aria-label="Which night" value={shown.id} onChange={(e) => setSeen(e.currentTarget.value)}>{reports.map((r) => <option key={r.id} value={r.id}>{when(r.endedAt)}</option>)}</select>}</div><ReportView act={act} r={shown} /></>}
  </div></div>
}
