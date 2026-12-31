// Gemini CLI, Grok and Cursor: other makers' command line agents, run once per turn without a window.
// They stream what they do, so Orbit shows it, but they cannot ask Orbit before a step. How much they may do alone is
// set with their own flags from the agent's permission, and they still work only in the agent's copy.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Autonomy, EngineStatus, Model } from '../../shared'
import { clip } from '../store'
import { childEnv, run, stopTree, which } from '../shell'
import type { EngineEvent, RunOptions, Start } from './types'

type Kind = 'gemini' | 'grok' | 'cursor'
interface Spec {
  bin: string[]; name: string
  /** The arguments for one turn. The prompt goes last where `stdin` is false. */
  args(o: RunOptions, level: 'look' | 'edit' | 'all'): string[]
  stdin: boolean
  /** Reads one line of the stream. */
  read(m: any, on: (e: EngineEvent) => void, s: { text: string; failed: string; ended: boolean }): void
}
const level = (auto: Autonomy, readOnly?: boolean) => (readOnly ? 'look' : auto === 'alone' || auto === 'bypass' ? 'all' : auto === 'edit' ? 'edit' : 'look')
const str = (v: unknown) => (typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v))
const sum = (name: string, input: any) => clip(`${name} ${str(input?.command ?? input?.path ?? input?.file_path ?? input?.pattern ?? '')}`.trim(), 200)
const tokens = (u: any) => (u ? (u.total_tokens ?? (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)) || 0 : 0)

const SPECS: Record<Kind, Spec> = {
  gemini: {
    bin: ['gemini'], name: 'Gemini CLI', stdin: true,
    args: (o, l) => ['-o', 'stream-json', '--approval-mode', o.readOnly ? 'plan' : l === 'all' ? 'yolo' : l === 'edit' ? 'auto_edit' : 'default', ...(o.model ? ['-m', o.model] : []), ...(o.session ? ['-r', o.session] : []), '-p', 'Do the task given above.'],
    read(m, on, s) {
      if (m.type === 'init' && m.session_id) on({ type: 'session', id: m.session_id })
      else if (m.type === 'message' && m.role === 'assistant' && typeof m.content === 'string') { s.text = m.delta ? s.text + m.content : m.content; on(m.delta ? { type: 'delta', text: m.content } : { type: 'text', text: m.content }) }
      else if (m.type === 'tool_use') { s.text = ''; on({ type: 'tool', id: String(m.tool_id), name: String(m.tool_name), summary: sum(String(m.tool_name), m.parameters), detail: m.parameters?.command, input: str(m.parameters) }) }
      else if (m.type === 'tool_result') on({ type: 'toolEnd', id: String(m.tool_id), ok: m.status !== 'error', output: clip(str(m.output ?? m.error?.message), 4000) })
      else if (m.type === 'error') { if (m.severity === 'error') s.failed = str(m.message); else on({ type: 'note', text: clip(str(m.message), 300) }) }
      else if (m.type === 'result') { s.ended = true; const n = tokens(m.stats); if (n) on({ type: 'usage', tokens: n }); if (m.status === 'error') s.failed = str(m.error?.message) || 'Gemini reported an error.' }
    }
  },
  grok: {
    bin: ['grok'], name: 'Grok', stdin: false,
    args: (o, l) => ['--output-format', 'streaming-json', '--no-auto-update', '--cwd', o.cwd, '--permission-mode', o.readOnly ? 'plan' : l === 'all' ? 'bypassPermissions' : l === 'edit' ? 'acceptEdits' : 'default', ...(o.model ? ['-m', o.model] : []), ...(o.session ? ['-r', o.session] : []), '-p'],
    read(m, on, s) {
      if (m.type === 'text' && typeof m.data === 'string') { s.text += m.data; on({ type: 'delta', text: m.data }) }
      else if (m.type === 'thought') on({ type: 'thinking' })
      else if (m.type === 'tool_call') { s.text = ''; on({ type: 'tool', id: String(m.toolCallId), name: String(m.toolName || m.title), summary: sum(String(m.title || m.toolName), m.rawInput), detail: m.rawInput?.command, input: str(m.rawInput) }) }
      else if (m.type === 'tool_call_update' && m.status && m.status !== 'in_progress') on({ type: 'toolEnd', id: String(m.toolCallId), ok: m.status === 'completed', output: clip(str(m.rawOutput), 4000) })
      else if (m.type === 'error') s.failed = str(m.message) || 'Grok reported an error.'
      else if (m.type === 'end') { s.ended = true; if (m.sessionId) on({ type: 'session', id: m.sessionId }); const usd = Object.values(m.modelUsage || {}).reduce((n: number, v: any) => n + (+v?.costUSD || 0), 0), n = tokens(m.usage); if (n || usd) on({ type: 'usage', tokens: n || undefined, usd: usd || undefined }) }
    }
  },
  cursor: {
    bin: ['cursor-agent'], name: 'Cursor', stdin: false,
    args: (o, l) => ['--output-format', 'stream-json', '--workspace', o.cwd, '--trust', ...(o.readOnly ? ['--mode', 'plan'] : l === 'all' ? ['--force'] : []), ...(o.model ? ['--model', o.model] : []), ...(o.session ? ['--resume', o.session] : []), '-p'],
    read(m, on, s) {
      if (m.type === 'system' && m.subtype === 'init' && m.session_id) on({ type: 'session', id: m.session_id })
      else if (m.type === 'assistant') { const t = (m.message?.content || []).map((b: any) => (b.type === 'text' ? b.text : '')).join(''); if (t.trim()) { s.text = t; on({ type: 'text', text: t }) } }
      else if (m.type === 'tool_call') {
        const key = Object.keys(m.tool_call || {})[0] || 'tool', c = m.tool_call?.[key] || {}, name = key === 'function' ? String(c.name || 'tool') : key.replace(/ToolCall$/, ''), input = key === 'function' ? c.arguments : c.args
        if (m.subtype === 'started') on({ type: 'tool', id: String(m.call_id), name, summary: sum(name, input), detail: input?.command, input: str(input) })
        else if (m.subtype === 'completed') on({ type: 'toolEnd', id: String(m.call_id), ok: !c.result || 'success' in c.result, output: clip(str(c.result?.success?.content ?? c.result), 4000) })
      } else if (m.type === 'result') { s.ended = true; if (m.is_error) s.failed = str(m.result) || 'Cursor reported an error.'; else if (typeof m.result === 'string' && m.result) s.text = m.result }
    }
  }
}

async function find(k: Kind) { for (const b of SPECS[k].bin) { const f = await which(b); if (f) return f } return null }

const start = (k: Kind): Start => async (o) => {
  const spec = SPECS[k], bin = await find(k); if (!bin) throw new Error(`${spec.name} is not installed on this computer.`)
  const l = level(o.auto, o.readOnly)
  let child: ReturnType<typeof spawn> | null = null, stopped = false, session = o.session, queue: string[] = [], first = true
  const turn = async (prompt: string) => {
    const full = first ? `${o.system}\n\n---\n\n${prompt}` : prompt; first = false
    const args = spec.args({ ...o, session }, l), p = child = spawn(bin, spec.stdin ? args : [...args, full], { cwd: o.cwd, stdio: ['pipe', 'pipe', 'pipe'], detached: true, env: await childEnv() })
    const s = { text: '', failed: '', ended: false }; let buf = '', err = '', plain = ''
    p.stdin!.on('error', () => {}); p.stdin!.end(spec.stdin ? full : '')
    const line = (x: string) => { if (!x.trim()) return; let m: any; try { m = JSON.parse(x) } catch { plain = (plain + x + '\n').slice(-6000); return o.on({ type: 'raw', text: x }) } if (m && typeof m === 'object') spec.read(m, (e) => { if (e.type === 'session') session = e.id; o.on(e) }, s) }
    p.stdout!.on('data', (d) => { buf += d; const parts = buf.split('\n'); buf = parts.pop() || ''; parts.forEach(line) })
    p.stderr!.on('data', (d) => { err = (err + d).slice(-6000) })
    p.on('error', (e) => { s.failed = e.message })
    p.on('close', (code) => {
      line(buf); child = null
      if (stopped) return o.on({ type: 'stopped' })
      if (s.failed || code || !s.ended) return o.on({ type: 'error', message: clip(s.failed || err.trim() || plain.trim() || `${spec.name} ended unexpectedly (${code}).`, 1500) })
      const next = queue.shift(); if (next !== undefined) return void turn(next)
      o.on({ type: 'done', text: s.text.trim() })
    })
  }
  if (l !== 'all' && !o.readOnly) o.on({ type: 'note', text: k === 'cursor' ? 'Cursor only proposes changes with this permission. Choose "Work alone" to let it write.' : `${spec.name} cannot ask Orbit before a step, so with this permission it skips what would need a yes.` })
  await turn(o.prompt)
  // A message during a turn is given as the next turn of the same session.
  return { send: (t) => { if (!child || stopped) return false; queue.push(t); return true }, interrupt() { stopped = true; queue = []; if (child) stopTree(child, 'SIGINT'); const c = child; setTimeout(() => c && stopTree(c), 5000).unref() }, stop() { stopped = true; queue = []; if (child) stopTree(child) } }
}
export const gemini = start('gemini'), grok = start('grok'), cursor = start('cursor')

const GEMINI: Model[] = [{ id: 'auto', name: 'Auto', main: true }, { id: 'pro', name: 'Pro' }, { id: 'flash', name: 'Flash' }, { id: 'flash-lite', name: 'Flash Lite' }]
/** Model ids as these tools print them, one per line. Anything that does not look like an id is left out. */
export const idsIn = (out: string, like: RegExp) => [...new Set(out.split('\n').map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim().replace(/^[-*•]\s*/, '').split(/\s+/)[0]).filter((x) => like.test(x)))].slice(0, 40).map((id): Model => ({ id, name: id }))

/** What is installed, and what each tool says about being signed in. Only their own status commands are used; no file with secrets is read. */
export async function probeCli(k: Kind): Promise<EngineStatus> {
  const bin = await find(k); if (!bin) return { id: k, installed: false, signedIn: null, version: '', detail: 'Not installed', models: [] }
  const env = await childEnv(), version = (await run(bin, ['--version'], { timeout: 15_000, env })).out.match(/\d+\.\d+\.\d+/)?.[0] || ''
  if (k === 'gemini') return { id: k, installed: true, signedIn: null, version, detail: 'Installed. It uses its own sign-in', models: GEMINI }
  if (k === 'grok') { const has = !!env.XAI_API_KEY || fs.existsSync(path.join(env.GROK_HOME || path.join(os.homedir(), '.grok'), 'auth.json')), m = has ? await run(bin, ['models'], { timeout: 20_000, env }) : null; return { id: k, installed: true, signedIn: has, version, detail: has ? 'Signed in' : 'Needs sign-in', models: m && !m.code ? idsIn(m.out, /^grok-[\w.-]+$/) : [] } }
  const s = await run(bin, ['status'], { timeout: 20_000, env }), out = s.out + s.err, signedIn = !s.code && !/not (logged|signed|authenticated)|log ?in required/i.test(out), m = signedIn ? await run(bin, ['models'], { timeout: 20_000, env }) : null
  return { id: k, installed: true, signedIn, version, detail: signedIn ? 'Signed in' : 'Needs sign-in', models: m && !m.code ? idsIn(m.out, /^[a-z][a-z0-9]*([.-][a-z0-9]+)+$/) : [] }
}
