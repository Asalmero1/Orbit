import fs from 'node:fs'
import path from 'node:path'
import { clip, id, readJson, writeJson } from '../store'
import { childEnv, run } from '../shell'
import { inside, isGitInternal, isSecret } from '../risk'
import { ORBIT_TOOLS, SKILL_TOOL } from '../tools'
import type { Start } from './types'

const BUDGET = 56_000 // characters of conversation to start with. It is then measured: code can take a token for every three characters
const PROMPT_TOKENS = 19_000 // small models usually have a 32k window, and the answer needs room too
const HINT = `\n\nHow to do a task with your tools:\n1. Find the place: start with the files named under the task, or search for a name from it, then read the one file that matters. Never guess a path. Do not list or read the same thing twice: what you saw is still above.\n2. Change it: use edit_file. For find copy one to three whole lines exactly as they are in the file, next to the place you want, and repeat them in replace together with what you add. Never write find from memory. Keep the change small, in as few files as the task needs.\n3. Call finish and say what you changed and what you did not check.\nIf something is unclear, choose the simplest reading of the task and say so in your summary.`
const STEPS = 60
const MOST = 3500 // tokens of one answer. Enough for a new file of 300 lines; a longer one is a rewrite of a big file, or a model that got stuck
interface Call { id: string; type: 'function'; function: { name: string; arguments: string } }
interface Msg { role: string; content: string; tool_calls?: Call[]; tool_call_id?: string }

const tool = (name: string, description: string, props: Record<string, string>, need = Object.keys(props)) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties: Object.fromEntries(Object.entries(props).map(([k, d]) => [k, { type: 'string', description: d }])), required: need } } })
const LOOK = [
  tool('list_files', 'List project files. Use a folder to narrow it.', { folder: 'Relative folder, "." for everything' }),
  tool('search', 'Find text in the code and in file names. Returns file:line:text.', { text: 'One name or a few words' }),
  tool('read_file', 'Read a file.', { file: 'Relative path', from_line: 'First line, for long files' }, ['file'])
]
const ACT = [
  // Models fill in the fields by alphabet, so these names make them quote the old text before they write the new one.
  tool('edit_file', 'Replace text that appears exactly once in a file.', { file: 'Relative path', find: 'One to three whole lines exactly as they are now', replace: 'What goes in their place, with those lines included if they stay' }),
  tool('write_file', 'Create a new file. For a file that exists use edit_file, unless it is very short.', { file: 'Relative path', text: 'Full content' }),
  tool('delete_file', 'Delete a file.', { file: 'Relative path' }),
  tool('run_command', 'Run a shell command in the project folder, such as its tests. It must end by itself: never start a server or a watcher, since you would wait for it forever. To try a server, write a short script that starts it, checks it and closes it.', { command: 'Command' }),
  tool('finish', 'End the task. Call it only when the work is complete.', { summary: 'What you changed and how you checked it, honestly' })
]

/** Exact match first, then a match that forgives indentation, because small models often lose it. */
export function replaceOnce(text: string, old: string, neu: string): string {
  if (!old.trim()) throw new Error('find is empty.')
  const n = text.split(old).length - 1
  if (n === 1) return text.replace(old, () => neu)
  if (n > 1) throw new Error(`find appears ${n} times. Include more lines around it.`)
  const L = text.split('\n'), O = old.replace(/^\n+|\s+$/g, '').split('\n'), hits: number[] = []
  for (let i = 0; i + O.length <= L.length; i++) if (O.every((o, j) => o.trim() === L[i + j].trim())) hits.push(i)
  if (hits.length !== 1) throw new Error(hits.length ? 'find matches several places. Include more lines around it.' : 'find is not in the file. Read the file again and copy the text exactly.')
  const pad = (s: string) => s.match(/^\s*/)![0], k = O.findIndex((s) => s.trim()), want = pad(L[hits[0] + k]), had = pad(O[k])
  const fixed = neu.replace(/^\n+|\s+$/g, '').split('\n').map((s) => (s.trim() ? (s.startsWith(had) ? want + s.slice(had.length) : s) : s))
  return [...L.slice(0, hits[0]), ...fixed, ...L.slice(hits[0] + O.length)].join('\n')
}

/** When find is not in the file, shows where it nearly is and what the file really says there, so the next try can copy it. */
export function nearest(text: string, old: string): string {
  const L = text.split('\n'), T = L.map((l) => l.trim()), O = old.split('\n').map((l) => l.trim()).filter(Boolean); if (!O.length) return ''
  let best = { at: -1, n: 0, j: 0, o: 0 }
  // The longest run of its lines that sits in the file in order, blank lines aside.
  for (let o = 0; o < Math.min(O.length, 6); o++) for (let i = 0; i < T.length; i++) {
    if (T[i] !== O[o]) continue
    let j = i, k = o, n = 0; while (k < O.length && j < T.length) { if (!T[j]) { j++; continue } if (T[j] !== O[k]) break; n++; j++; k++ }
    if (n > best.n) best = { at: i, n, j, o }
  }
  if (!best.n) return `None of the first lines of find is in the file. Line 1 of your find is:\n${clip(O[0], 200)}\nSearch for a short name near the place you want, read the file from the line that search returns, and copy find from there.`
  const end = Math.min(L.length, best.j + 8), from = Math.max(0, best.at - 2), miss = O[best.o + best.n], has = T.slice(best.j).find(Boolean)
  return `${best.o ? `The first ${best.o} line${best.o > 1 ? 's' : ''} of your find are not in the file. ` : ''}${best.n} line${best.n > 1 ? 's' : ''} of it match${best.n > 1 ? '' : 'es'} at line ${best.at + 1}${miss ? `, but then you wrote:\n${clip(miss, 200)}\nand the file has:\n${clip(has || '(the end of the file)', 200)}` : ''}\n\nLines ${from + 1} to ${end} of the file are exactly:\n${clip(L.slice(from, end).join('\n'), 2500)}\n\nCopy find from these lines. One to three lines that appear only once are enough: repeat them in replace together with what you add.`
}

/** The lines of a failed command that say what went wrong, repeated at the end where small models look first. */
export function keyLines(t: string): string {
  const L = t.split('\n').map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim()), hit = (l: string) => /(^|\s)(\w*Error\b|error[:\[ ]|fatal:|FAIL(ED)?\b|not ok\b|expected\b|actual\b|Expected|Received|panicked|undefined:)/.test(l) || /^(file:\/\/)?[^\s:]+\.\w{1,6}:\d+(:\d+)?(:|$)/.test(l)
  return [...new Set(L.filter((l) => l && l.length < 400 && hit(l) && !/node:internal|node_modules|^at /.test(l)))].slice(0, 14).join('\n')
}

/** They also paste line numbers they saw somewhere into the code. */
export function plain(t: string): string {
  const L = t.split('\n'), f = L.filter((l) => l.trim()); return f.length && f.every((l) => /^\s*\d+\t/.test(l)) ? L.map((l) => l.replace(/^\s*\d+\t/, '')).join('\n') : t
}

/** Small models often send the same insertion again. Say so instead of adding it twice. */
export function applyEdit(text: string, old: string, neu: string): string {
  if (!text.includes(old)) { if (plain(old) !== old) { old = plain(old); neu = plain(neu) } else if (!old.includes('\n') && old.includes('\\n') && text.includes(old.replaceAll('\\n', '\n'))) { old = old.replaceAll('\\n', '\n'); neu = neu.replaceAll('\\n', '\n') } }
  else if (plain(neu) !== neu && plain(old) === old) neu = plain(neu)
  if (old === neu) throw new Error('find and replace are the same, so nothing would change.')
  const flat = (t: string) => t.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'), fo = flat(old), fn = flat(neu)
  if (fn.length > fo.length && fn.includes(fo) && `\n${flat(text)}\n`.includes(`\n${fn}\n`)) throw new Error('This change is already in the file. Do not repeat it. Go on with the next step.')
  return replaceOnce(text, old, neu)
}
/** Finds the one place that find means when a line or two of it is wrong: it starts and ends right, and nearly all of the rest agrees. */
export function nearly(text: string, old: string): { from: number; to: number; wrong: string[] } | null {
  const L = text.split('\n').map((l) => l.trim()), O = old.split('\n').map((l) => l.trim()).filter(Boolean); if (O.length < 5) return null
  const most = O.length < 12 ? 1 : 2, hits: { from: number; to: number; wrong: string[] }[] = []
  for (let i = 0; i < L.length; i++) {
    if (L[i] !== O[0]) continue
    let j = i, k = 0; const wrong: string[] = []; let end = i
    while (k < O.length && j < L.length && wrong.length <= most) {
      if (!L[j]) { j++; continue }
      if (L[j] === O[k]) { end = j; j++; k++; continue }
      const n = L.findIndex((l, x) => x > j && !!l)
      if (k + 1 < O.length && L[j] === O[k + 1]) { wrong.push(O[k]); k++ } // a line that is not in the file
      else if (n > 0 && L[n] === O[k]) { wrong.push(L[j]); j++ } // a line of the file it left out
      else { wrong.push(O[k]); j++; k++ } // a line it wrote differently
    }
    if (k >= O.length && wrong.length <= most && L[end] === O.at(-1)) hits.push({ from: i, to: end, wrong })
  }
  return hits.length === 1 ? hits[0] : null
}

const CURLY = /\.(swift|kt|kts|java|js|jsx|ts|tsx|mjs|cjs|c|h|m|mm|cc|cpp|hpp|cs|go|rs|php|css|scss|dart)$/i
/** Brackets left open, leaving out strings and comments. Only the difference an edit makes is used, so odd files do no harm. */
export function open3(t: string): Record<string, number> {
  const code = t.replace(/"""[\s\S]*?"""|\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"/g, ''), n = (c: string) => code.split(c).length - 1
  return { '{': n('{') - n('}'), '(': n('(') - n(')'), '[': n('[') - n(']') }
}
/** What an edit broke that can be seen without a compiler. */
export function damage(file: string, before: string, after: string): string {
  if (/\.(json|xcstrings)$/i.test(file)) { try { JSON.parse(before) } catch { return '' } try { JSON.parse(after); return '' } catch (e: any) { return `the file would no longer be valid JSON (${clip(e.message, 160)}). Check the commas and brackets around the place` } }
  if (!CURLY.test(file)) return ''
  const a = open3(before), b = open3(after), pair: Record<string, string> = { '{': '}', '(': ')', '[': ']' }
  return Object.keys(a).filter((k) => b[k] !== a[k] && Math.abs(b[k]) > Math.abs(a[k])).map((k) => { const d = b[k] - a[k]; return d > 0 ? `${d} "${k}" ${d > 1 ? 'are' : 'is'} never closed` : `there ${d < -1 ? 'are' : 'is'} ${-d} "${pair[k]}" too many` }).join(' and ')
}

const COMMON = new Set('the and for with that this from into add show make change new all when then them they each where which what have has are was not does without its own also only next same using use should must can how now one two file files view views screen page app code swift text button label number name list task please bottom top left right menu sort first last letter word words english spanish everywhere before after everything filter search bar between called helper returns'.split(' '))
/** Files whose names fit the words of a task, best first. Rare words count more than common ones. */
export function likely(files: string[], text: string, max = 8): string[] {
  const all = [...new Set(text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2).map((w) => (w.length > 4 ? w.replace(/(ies|es|s)$/, '') : w)))], words = all.filter((w) => !COMMON.has(w)), low = files.map((f) => f.toLowerCase()), code = /\.(swift|kt|java|m|mm|c|h|cc|cpp|cs|go|rs|py|rb|php|js|jsx|ts|tsx|vue|svelte|css|scss|html|json|xcstrings|sql|md|leaf)$/i
  // Two words that follow each other in the task and are written together in a name ("checklist list", ChecklistListView) say a lot.
  const run2 = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean), pairs = [...new Set(run2.slice(1).map((w, i) => run2[i] + w))].filter((p) => p.length > 7)
  const weigh = (list: string[], by: number) => list.map((w) => { const n = low.filter((f) => f.includes(w)).length; return { w, k: n ? by * Math.log(1 + files.length / n) : 0 } }).filter((x) => x.k); const ws = [...weigh(words, 1), ...weigh(all.filter((w) => COMMON.has(w)), 0.15)]; if (!ws.some((x) => !COMMON.has(x.w))) return []
  return files.map((f, i) => { if (!code.test(f)) return { f, n: 0 }; const base = low[i].slice(low[i].lastIndexOf('/') + 1); let n = 0; for (const x of ws) n += base.includes(x.w) ? 2 * x.k : low[i].includes(x.w) ? x.k : 0; if (n && pairs.some((p) => base.includes(p))) n += 6; if (/tests?\//i.test(f) && !all.includes('test')) n *= 0.5; if (/\.(md|json|py)$/i.test(f)) n *= 0.5; return { f, n } }).filter((x) => x.n > 1.5).sort((x, y) => y.n - x.n || x.f.length - y.f.length).slice(0, max).map((x) => x.f)
}
/** A path that does not exist gets the real ones that look like it, so the next step is not another guess. */
export function missing(p: string, files: string[]): string {
  const top = [...new Set(files.map((f) => (f.includes('/') ? f.split('/').slice(0, 2).join('/') : '')).filter((d) => d && !/\.\w+$/.test(d)))].slice(0, 40), near = likely(files, p.split('/').slice(-1)[0] || p) 
  return `${p || 'That'} does not exist. Do not guess paths.${near.length ? ` Files with a similar name:\n${near.join('\n')}` : top.length ? ` The folders are:\n${top.join('\n')}` : ''}`
}

/** The changed lines with a little context, so the model sees what it did. */
export function around(before: string, after: string): string {
  const A = before.split('\n'), B = after.split('\n'); let i = 0, j = 0
  while (i < B.length && i < A.length && A[i] === B[i]) i++
  while (j < B.length - i && j < A.length - i && A.at(-1 - j) === B.at(-1 - j)) j++
  const from = Math.max(0, i - 3), L = B.slice(from, B.length - j + 3)
  return clip(L.slice(0, 80).join('\n'), 4000)
}

/** Keeps the newest messages whole and empties old tool results first. */
export function fit(all: Msg[], BUDGET = 56_000): Msg[] {
  const fine = (t: string) => { try { JSON.parse(t); return true } catch { return false } }
  // One call with damaged arguments would make the server refuse the whole conversation from then on.
  const m = all.map((x) => ({ ...x, ...(x.tool_calls ? { tool_calls: x.tool_calls.map((c) => (fine(c.function.arguments) ? c : { ...c, function: { ...c.function, arguments: '{}' } })) } : {}) })), size = () => m.reduce((n, x) => n + x.content.length + JSON.stringify(x.tool_calls || '').length, 0)
  for (let i = 0; i < m.length - 6 && size() > BUDGET; i++) if (m[i].role === 'tool' && m[i].content.length > 200) m[i].content = '[Older result removed. Run the tool again if you need it.]'
  while (size() > BUDGET && m.length > 8) { let e = 3; while (e < m.length && m[e].role !== 'user' && m[e].role !== 'assistant') e++; m.splice(2, Math.max(1, e - 2)); while (m[2]?.role === 'tool') m.splice(2, 1) }
  return m
}

/** True when the end of a text is the same piece over and over: a small model that got stuck and would go on until its limit. */
export function repeats(t: string): boolean {
  const end = t.slice(-2400); if (end.length < 800) return false
  for (let p = 8; p <= end.length / 4; p++) {
    if (end[end.length - 1] !== end[end.length - 1 - p]) continue
    let n = 0; while (n < end.length - p && end[end.length - 1 - n] === end[end.length - 1 - n - p]) n++
    if (n >= Math.max(700, p * 3) && /\w/.test(end.slice(-p))) return true
  }
  return false
}

export async function chat(local: { url: string; key: string }, body: object, signal: AbortSignal, on: { text(t: string): void; think(): void }) {
  const r = await fetch(`${local.url.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/chat/completions`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...(local.key ? { Authorization: `Bearer ${local.key}` } : {}) }, body: JSON.stringify({ stream: true, stream_options: { include_usage: true }, ...body }) }).catch((e) => { if (signal.aborted) throw e; throw new Error(`Cannot reach the local model at ${local.url}. Is it running?`) })
  if (!r.ok) { const t = await r.text(); let m = t; try { const j = JSON.parse(t); m = j.error?.message || j.error || t } catch { /* plain text */ } throw new Error(r.status === 401 ? 'The local model rejected the key. Check it in Settings.' : clip(String(m), 600)) }
  let content = '', usage: any, reason = '', rest = '', thought = '', seen = 0; const calls: Call[] = [], dec = new TextDecoder()
  read: for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) {
    rest += dec.decode(part, { stream: true }); let i: number
    while ((i = rest.indexOf('\n')) >= 0) {
      const l = rest.slice(0, i).trim(); rest = rest.slice(i + 1)
      if (!l.startsWith('data:') || l.endsWith('[DONE]')) continue
      let d: any; try { d = JSON.parse(l.slice(5)) } catch { reason = 'broken'; break read }
      // The server could not read the tool call the model wrote. The next try usually goes well, so the task does not end here.
      if (d.error) { const m = String(d.error.message || d.error); if (/JSON|pars(e|ing)|tool.?call|invalid character/i.test(m)) { reason = 'broken'; break read } throw new Error(clip(m, 600)) }
      usage = d.usage || usage; const c = d.choices?.[0]; if (!c) continue
      reason = c.finish_reason || reason
      if (c.delta?.reasoning || c.delta?.reasoning_content) { thought += c.delta.reasoning || c.delta.reasoning_content; on.think() }
      if (c.delta?.content) { content += c.delta.content; on.text(c.delta.content) }
      for (const t of c.delta?.tool_calls || []) { const k = t.index ?? calls.length; const x = (calls[k] ||= { id: t.id || id(), type: 'function', function: { name: '', arguments: '' } }); if (t.function?.name) x.function.name += t.function.name; if (t.function?.arguments) x.function.arguments += t.function.arguments }
      // Leaving the loop closes the connection, and the model stops writing.
      const now = calls.at(-1)?.function.arguments || content || thought; if (now.length - seen > 300 || now.length < seen) { seen = now.length; if (repeats(now)) { reason = 'repeat'; break read } }
    }
  }
  return { content, calls: calls.filter(Boolean), reason, usage }
}

/** Commands that usually start a server or a watcher and so never end. */
export const SERVER = /\b(node|bun|deno run|python3?)\s+(\S+\/)?(server|app|main|index)\.\w+|\b(npm|pnpm|yarn|bun)\s+(run\s+)?(start|dev|serve|watch)\b|--watch\b|http\.server|\b(flask|rails|uvicorn|gunicorn)\b|\b(vite|next)(\s+dev)?\s*$/
export const local: Start = async (o) => {
  if (!o.local.url) throw new Error('Set the address of your local model in Settings.')
  const cut = new AbortController(), queue: string[] = []; let open = true, stopped = false; const ran = new Map<string, number>(), saw = new Map<string, { edits: number; id: string }>(); const first = new Map<string, string>(), missed = new Map<string, number>(), made = new Set<string>(), states = new Map<string, string[]>(); let edits = 0, idle = 0, served = false, budget = BUDGET, push = false
  const dir = path.join(path.dirname(o.cwd), 'sessions'), sid = o.session && fs.existsSync(path.join(dir, `${o.session}.json`)) ? o.session : id(), file = path.join(dir, `${sid}.json`)
  const msgs = readJson<Msg[]>(file, []); if (!msgs.length) msgs.push({ role: 'system', content: '' })
  msgs[0].content = o.system + (o.readOnly ? '' : HINT); msgs.push({ role: 'user', content: o.prompt })
  const fresh = msgs.length === 2 && !o.readOnly && !o.schema
  const root = fs.realpathSync(o.cwd)
  const at = (p: unknown, write = false) => {
    if (typeof p !== 'string' || !p.trim()) throw new Error('A path is missing.')
    const full = path.resolve(root, p); let real = full; while (!fs.existsSync(real)) real = path.dirname(real)
    if (!inside(root, full) || !inside(root, fs.realpathSync(real))) throw new Error('That path is outside the project.')
    if (isGitInternal(path.relative(root, full))) throw new Error('Git internals are off limits.')
    if (!write && isSecret(full)) throw new Error('That file can hold secrets, so it stays unread.')
    return full
  }
  const files = async () => (await run('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', 'ls-files', '-co', '--exclude-standard'], { cwd: root })).out.split('\n').filter((f) => f && !isSecret(f))
  const ok = async (r: Parameters<typeof o.approve>[0]) => { const a = await o.approve(r); if (!a.allow) throw new Error(`Not allowed. ${a.message || 'Find another way or finish.'}`) }
  /** Everything the agent has changed in a file up to now, as a diff, so it does not lose track and do it twice. */
  const sofar = async (f: string, was: string, now: string) => { const d = (await run('git', ['-c', 'core.fsmonitor=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '-U2', 'HEAD', '--', f], { cwd: root, timeout: 20_000 })).out.split('\n').slice(4).join('\n').trim(); return d && d.length < 6000 ? `All your changes to this file so far (+ added, - removed):\n${d}` : `It now reads:\n${around(was, now)}` }
  async function use(name: string, a: Record<string, any>): Promise<string> {
    if (name === 'list_files') { const f = String(a.folder || '.').replace(/^\.?\/?/, '').replace(/\/$/, ''), l = (await files()).filter((x) => !f || x.startsWith(f + '/')); if (l.length > 120) { const here: string[] = [], dirs = new Map<string, number>(); for (const x of l) { const rest = x.slice(f ? f.length + 1 : 0), i = rest.indexOf('/'); if (i < 0) here.push(rest); else dirs.set(rest.slice(0, i), (dirs.get(rest.slice(0, i)) || 0) + 1) } return clip(`${l.length} files in ${f || 'the project'}, too many to list. Folders:\n${[...dirs].map(([d, n]) => `${f ? f + '/' : ''}${d}/ (${n} files)`).join('\n')}${here.length ? `\nFiles here:\n${here.slice(0, 80).join('\n')}` : ''}\nList one folder, or better, use search with a name from the task.`, 6000) } return l.length ? clip(l.slice(0, 400).join('\n') + (l.length > 400 ? `\n… ${l.length - 400} more. Pick a folder.` : ''), 12_000) : missing(f, await files()) }
    if (name === 'search') {
      const q = String(a.text ?? '').trim(), grep = async (...p: string[]) => (await run('git', ['-c', 'core.fsmonitor=false', 'grep', '-nIF', '--untracked', '--no-textconv', ...p], { cwd: root, timeout: 20_000 })).out.split('\n').filter((x) => x && !isSecret(x.split(':')[0])).map((x) => clip(x, 220)); if (!q) throw new Error('Say what to search for.')
      let l = await grep('-e', q), how = ''; const names = likely(await files(), q, 12)
      if (!l.length) { l = await grep('-i', '-e', q); if (!l.length) { const w = [...new Set(q.split(/[^\p{L}\p{N}_]+/u).filter((x) => x.length > 2))].slice(0, 5); if (w.length > 1) { l = await grep('-i', ...w.flatMap((x, i) => [...(i ? ['--and'] : []), '-e', x])); how = 'No line has exactly that text. These have all its words:\n' } } }
      return `${names.length ? `Files with a name like that:\n${names.join('\n')}\n\n` : ''}${l.length ? how + l.slice(0, 50).join('\n') + (l.length > 50 ? `\n… ${l.length - 50} more` : '') : names.length ? 'No line of code has that text.' : 'Nothing found. Try one shorter word.'}`
    }
    if (name === 'read_file') { const L = fs.readFileSync(at(a.path), 'utf8').split('\n'), from = Math.max(1, parseInt(a.from_line) || 1); let out = '', i = from - 1; for (; i < L.length && out.length < 14_000; i++) out += `${clip(L[i], 500)}\n`; return (from > 1 || i < L.length ? `[Lines ${from} to ${i} of ${L.length}]\n` : '') + out + (i < L.length ? `… continues. Read again from line ${i + 1}.` : '') || '(empty file)' }
    if (name === 'edit_file') {
      const f = at(a.path), t = fs.readFileSync(f, 'utf8'), old = String(a.old_text ?? ''), neu = String(a.new_text ?? ''); let n: string, note = ''
      try { n = applyEdit(t, old, neu) } catch (e: any) {
        if (!/not in the file/.test(e.message)) throw e
        const near = nearly(t, plain(old))
        if (near) { const L = t.split('\n'); n = applyEdit(t, L.slice(near.from, near.to + 1).join('\n'), plain(neu).replace(/^\n+|\s+$/g, '')); note = `\n\nYour find was not exact. It differed from the file here: ${near.wrong.map((w) => clip(w, 120)).join(' | ')}. The place was clear, so the change was made. Look at the result above.` }
        else throw new Error(`find is not in the file as you wrote it. ${nearest(t, plain(old))}`)
      }
      // Small models lose track and make a change again, or swing between two versions. Both would go on until the time runs out.
      const past = states.get(f) || [], key = JSON.stringify([f, old.trim(), neu.trim()])
      if (made.has(key)) throw new Error('You already made exactly this edit and it is in the file. Do not make it again. If the task is complete, call finish.')
      if (past.includes(n)) throw new Error('This edit would put the file back to how it was a few steps ago, so it was not made. Decide on one version. If the file is right as it is now, call finish.')
      const broke = damage(a.path, t, n)
      if (broke) throw new Error(`Not changed: with this edit ${broke}. Your find and replace must have the same brackets, apart from complete pairs that you add. Use a smaller find, one to three lines, and send the edit again.`)
      await ok({ kind: 'edit', title: `Change ${a.path}?`, code: `- ${a.old_text}\n+ ${a.new_text}`, key: 'edit', paths: [a.path] }); if (!first.has(f)) first.set(f, t); missed.delete(f); edits++; idle = 0; made.add(key); states.set(f, [...past, t].slice(-12)); fs.writeFileSync(f, n)
      return `Changed ${a.path}.${note}\n\n${await sofar(f, t, n)}\n\nThese changes are done: do not make them again. If they do what the task asks, call finish now. If a part is missing, change only that part.`
    }
    if (name === 'write_file') { a.content = plain(String(a.content ?? '')); const f = at(a.path, true); await ok({ kind: 'edit', title: `${fs.existsSync(f) ? 'Replace' : 'Create'} ${a.path}?`, code: clip(String(a.content ?? ''), 6000), key: 'edit', paths: [a.path] }); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, String(a.content ?? '')); edits++; idle = 0; return `Wrote ${a.path}.` }
    if (name === 'delete_file') { const f = at(a.path); await ok({ kind: 'edit', title: `Delete ${a.path}?`, key: `delete:${a.path}`, paths: [a.path] }); fs.unlinkSync(f); edits++; return `Deleted ${a.path}.` }
    if (name === 'run_command') { const c = String(a.command ?? '').trim(); if (ran.get(c) === edits) throw new Error('You already ran this and no file changed since, so the result is the same. Look at the error you got, read the file and line it names, and fix that before you run it again. If a test expects a wrong value, work the value out by hand and correct the test.'); if (served && SERVER.test(c)) throw new Error('This starts a server that never ends, as before. Test it with a short script that closes it, or finish and say that you did not try it.'); await ok({ kind: 'command', title: 'Run a command?', code: c, key: `cmd:${c}` }); const server = SERVER.test(c), t0 = Date.now(), r = await run('/bin/sh', ['-c', c], { cwd: root, timeout: server ? 20_000 : 600_000, env: await childEnv(), max: 400_000, signal: cut.signal }); const t = (r.out + (r.err ? `\n${r.err}` : '')).trim(); if (r.code) ran.set(c, edits); if (server && r.code && Date.now() - t0 > 19_000) { served = true; return `Exit code 1\n${clip(t, 3000)}\nIt was still running after 20 seconds, so it was stopped. It looks like a server, and a server never ends. That is not a mistake in your code. Do not start it again: write a short script that starts it, checks it and closes it, or finish and say that you did not try it.` } const why = r.code ? keyLines(t) : ''; return `Exit code ${r.code}\n${t.length > 7000 ? `${t.slice(0, 2500)}\n…\n${t.slice(-4500)}` : t}${why ? `\n\nWhat went wrong:\n${why}` : ''}` }
    return o.callTool(name, a)
  }
  const say = (a: Record<string, any>, name: string) => ({ list_files: `Listed ${a.folder || 'files'}`, search: `Searched "${clip(String(a.text), 60)}"`, read_file: `Read ${a.path}`, edit_file: `Edited ${a.path}`, write_file: `Wrote ${a.path}`, delete_file: `Deleted ${a.path}`, run_command: `Ran ${clip(String(a.command), 90)}` } as Record<string, string>)[name] || name.replaceAll('_', ' ')
  const own = [...ORBIT_TOOLS, ...(o.skills ? [SKILL_TOOL] : [])].map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }))
  const tools = o.readOnly ? [] : [...LOOK, ...ACT, ...own], acting = [...ACT, ...own], size = (m: Msg[]) => m.reduce((n, x) => n + x.content.length + JSON.stringify(x.tool_calls || '').length, 0)
  const work = async () => {
    // A start: small models are weak at finding their way in a project they have never seen.
    if (fresh) { const l = likely(await files(), o.prompt); if (l.length) msgs[1].content += `\n\nFiles whose names fit this task, found by Orbit (there may be others):\n${l.join('\n')}` }
    let nudged = 0, bad = 0, long = 0, broken = 0, lastCall = ''
    for (let step = 0; step < STEPS; step++) {
      while (queue.length) msgs.push({ role: 'user', content: queue.shift()! })
      // It changed something and now only looks at the same things: ask for the summary instead of more steps.
      if (idle === 3) msgs.push({ role: 'user', content: 'You keep repeating the same steps and nothing changes. Stop here. In a few sentences, say what you changed, what you checked, and what is still missing, if anything.' })
      // It looks at the same things again and has changed nothing: for one turn it may only act.
      const forced = push; push = false
      if (forced) msgs.push({ role: 'user', content: 'You keep repeating steps, and what they returned is already above. You have looked enough. Act now: make the change with edit_file, copying find exactly from the file you read, or with write_file. If you really cannot, call finish and say what stops you.' })
      const offer = !tools.length || idle >= 3 ? [] : forced ? acting : tools, sent = fit(msgs, budget), chars = size(sent) + JSON.stringify(offer).length
      const r = await chat(o.local, { model: o.model, messages: sent, temperature: bad > 1 ? 0.9 : bad ? 0.6 : 0.3, max_tokens: o.schema ? 8000 : MOST, ...(process.env.ORBIT_THINK ? { reasoning_effort: process.env.ORBIT_THINK } : {}), ...(offer.length ? { tools: offer } : {}), ...(o.schema ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', schema: o.schema, strict: true } } } : {}) }, cut.signal, { text: (t) => o.on({ type: 'delta', text: t }), think: () => o.on({ type: 'thinking' }) }).catch((e) => {
        // An answer or a request the server cannot read is worth another try. Everything else ends the task.
        if (cut.signal.aborted || !/JSON|tool call/i.test(e.message)) throw e
        if (process.env.ORBIT_DEBUG) console.log('UNREADABLE', e.stack)
        return { content: '', calls: [] as Call[], reason: 'broken', usage: undefined }
      })
      // Fit the conversation to what the model really counts, so it never loses the task off the top of its window.
      if (process.env.ORBIT_DEBUG && r.reason === 'length') console.log('LENGTH', JSON.stringify({ text: r.content, calls: r.calls }))
      if (process.env.ORBIT_DEBUG) console.log('USAGE', JSON.stringify(r.usage), 'chars', chars, 'budget', budget, 'msgs', sent.length, 'calls', r.calls.map((c) => c.function.name + c.function.arguments.slice(0, 80)).join(' | '), 'text', r.content.slice(0, 200).replace(/\n/g, ' '))
      if (r.usage?.prompt_tokens > 800) budget = Math.max(16_000, Math.floor(PROMPT_TOKENS * Math.min(5, Math.max(2, chars / r.usage.prompt_tokens))) - JSON.stringify(tools).length)
      if (r.usage) o.on({ type: 'usage', tokens: r.usage.total_tokens || 0, context: Math.min(100, Math.round(((r.usage.prompt_tokens || r.usage.total_tokens || 0) / 32768) * 100)) })
      // Cut off in the middle: nothing of it can be used, and keeping it would only fill the memory and invite the same again.
      if (!o.schema && r.reason === 'broken') {
        if (++broken > 4) throw new Error('The model kept sending tool calls that cannot be read. Try again, or try a smaller task.')
        bad++; msgs.push({ role: 'assistant', content: r.content || '(A tool call that could not be read.)' }, { role: 'user', content: 'Your last tool call was not complete, so nothing was done. Send it again, one call, as short as you can.' }); writeJson(file, msgs); continue
      }
      if (!o.schema && (r.reason === 'length' || r.reason === 'repeat')) {
        if (++long > 3) throw new Error('The model kept writing answers without an end. Try a smaller task, or say which file and place you mean.')
        const what = r.calls.at(-1)?.function.name; bad++; o.on({ type: 'text', text: r.reason === 'repeat' ? 'I got stuck repeating myself, so I am starting this step again.' : 'My answer was too long and was cut off, so I am taking a smaller step.' })
        msgs.push({ role: 'assistant', content: `(This answer${what ? `, a ${what} call,` : ''} was ${r.reason === 'repeat' ? 'the same text over and over' : 'too long'} and was thrown away.)` }, { role: 'user', content: `Your last answer was ${r.reason === 'repeat' ? 'stopped because it repeated the same text' : 'cut off because it was too long'}, so nothing was changed. Never write out a whole existing file. ${what === 'write_file' ? 'Use edit_file' : 'Take one small step: use edit_file'} with one to three lines of find and only the lines you add or change in replace. If the change is large, make it in several small edits.` }); writeJson(file, msgs); continue
      }
      msgs.push({ role: 'assistant', content: r.content, ...(r.calls.length ? { tool_calls: r.calls } : {}) })
      if (o.schema) { let data: unknown; try { data = JSON.parse(r.content.replace(/^```(?:json)?|```$/gm, '')) } catch { /* the caller checks */ } return { text: r.content, data } }
      if (r.content.trim()) o.on({ type: 'text', text: r.content })
      if (!r.calls.length) { if (queue.length) continue; if (r.content.trim() && r.reason !== 'length') return { text: r.content }; idle = 0; if (nudged++ > 1) throw new Error('The model stopped answering. Try a smaller task.'); msgs.push({ role: 'user', content: 'Continue with the tools. When the task is complete, call finish.' }); continue }
      let finish: string | null = null
      for (const c of r.calls) {
        if (cut.signal.aborted) throw new Error('stopped')
        let a: Record<string, any> = {}, out = '', good = true
        try { a = JSON.parse(c.function.arguments || '{}') } catch { good = false; out = 'The arguments were not valid JSON.' }
        if (!/^use_skill$/.test(c.function.name)) { a.path ??= a.file; a.old_text ??= a.find; a.new_text ??= a.replace; a.content ??= c.function.name === 'write_file' ? a.text : undefined }
        if (good && c.function.name === 'finish') { finish = String(a.summary || 'Done.'); msgs.push({ role: 'tool', tool_call_id: c.id, content: 'Finished.' }); continue }
        o.on({ type: 'tool', id: c.id, name: c.function.name, summary: say(a, c.function.name), detail: a.command, input: c.function.arguments })
        const key = c.function.name + c.function.arguments, look = /^(list_files|search|read_file|use_skill)$/.test(c.function.name), was = saw.get(key), again = !!was && was.edits === edits
        // The same look twice returns nothing new, so it gets a reminder instead of the whole result again, unless that result has left the window.
        const still = again && look && fit(msgs, budget).some((m) => m.tool_call_id === was!.id && !m.content.startsWith('[Older result removed'))
        if (good && forced && look) { good = false; out = 'Looking is not available in this step. Use edit_file, write_file or finish.' }
        else if (good && still) { idle++; if (!edits && idle >= 2) { push = true; idle = 0 } out = `You already did exactly this, and its result is still above. Nothing has changed since, so it is not shown again. ${edits ? 'If the task is complete, call finish with a short summary. Otherwise do the next step.' : 'Use what you have: make the change with edit_file, or look at something you have not seen yet.'}` }
        else if (good) try { out = await use(c.function.name, a); good = !/^Exit code [1-9]/.test(out) } catch (e: any) { if (process.env.ORBIT_DEBUG) console.log('REFUSED', e.message.slice(0, 900), '\nOLD:', String(a.old_text).slice(0, 500)); good = false; out = e.code === 'ENOENT' ? missing(String(a.path || ''), await files()) : e.code === 'EISDIR' ? 'That is a folder.' : e.message }
        if (good && !still && (look || c.function.name === 'run_command')) { if (again) { if (edits) idle++; out += `\n\n(You already did this and no file changed since. ${edits ? 'If the task is complete, call finish now with a short summary. Otherwise do the next step.' : 'Do the next step.'})` } saw.set(key, { edits, id: c.id }) }
        const done = !good && c.function.name === 'edit_file' && /already in the file|already made exactly|put the file back/.test(out); if (done && edits) idle++
        // Several edits in a row that do not fit: the file is probably no longer what it has in mind.
        if (!good && !done && c.function.name === 'edit_file' && typeof a.path === 'string') try {
          const f = at(a.path), n = (missed.get(f) || 0) + 1; missed.set(f, n)
          if (n === 3 && first.has(f)) { fs.writeFileSync(f, first.get(f)!); first.delete(f); made.clear(); states.delete(f); edits++; out = `Three edits in a row did not fit ${a.path}, so it was put back as it was when you started: your earlier changes in it are gone. Read the part you need again, then make the whole change with small edits of one to three lines.` }
          else if (n >= 5) push = true
        } catch { /* a path that is not there */ }
        const same = key === lastCall; lastCall = key; bad = good && !same ? 0 : bad + 1
        if (!good && same) { let whole = ''; if (c.function.name === 'edit_file') try { const t = fs.readFileSync(at(a.path), 'utf8'); if (t.length < 9000) whole = ` Use write_file with the complete new content instead. The file ${a.path} is now:\n${t}` } catch { /* the first message says enough */ } out += `\nThis is the same call as before and it fails the same way. Do something different.${whole}` }
        o.on({ type: 'toolEnd', id: c.id, ok: good, output: clip(out, 8000) })
        msgs.push({ role: 'tool', tool_call_id: c.id, content: out })
      }
      writeJson(file, msgs)
      if (finish !== null) { if (queue.length) continue; o.on({ type: 'text', text: finish }); return { text: finish } }
    }
    throw new Error(`Stopped after ${STEPS} steps without finishing.`)
  }
  // Let the caller receive the handle before the first event.
  setImmediate(() => { o.on({ type: 'session', id: sid }); work().then((d) => { open = false; writeJson(file, msgs); o.on({ type: 'done', ...d }) }, (e) => { open = false; o.on(stopped ? { type: 'stopped' } : { type: 'error', message: e.message }) }) })
  const stop = () => { stopped = true; open = false; cut.abort() }
  return { send(t) { if (open) queue.push(t); return open }, interrupt: stop, stop }
}
