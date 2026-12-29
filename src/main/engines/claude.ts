import { spawn } from 'node:child_process'
import path from 'node:path'
import { clip } from '../store'
import os from 'node:os'
import type { Model } from '../../shared'
import { childEnv, lines, stopTree, which } from '../shell'
import type { ApprovalRequest, Start } from './types'

/** Turns a tool call into words a person can approve. */
export function readTool(name: string, input: any, cwd: string): ApprovalRequest & { summary: string } {
  const rel = (f = '') => (path.isAbsolute(f) ? path.relative(cwd, f) || '.' : f)
  if (name === 'Bash') return { kind: 'command', title: 'Run a command?', code: input.command, why: input.description, key: `cmd:${input.command}`, summary: `Ran ${clip(input.command || '', 90)}` }
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) { const f = rel(input.file_path || input.notebook_path); const code = input.old_string !== undefined ? `- ${input.old_string}\n+ ${input.new_string}` : input.content; return { kind: 'edit', title: `Change ${f}?`, code: clip(String(code ?? ''), 4000), key: 'edit', paths: [f], summary: `${name === 'Write' ? 'Wrote' : 'Edited'} ${f}` } }
  const what = input.file_path || input.path || input.pattern || input.query || input.url || input.description || ''
  const shown = clip(what.startsWith?.('/') ? rel(what) : String(what), 90)
  return { kind: 'tool', paths: [input.file_path || input.path].filter((f) => typeof f === 'string'), title: `Use ${name.replace(/^mcp__(.+?)__/, '$1: ')}?`, code: clip(JSON.stringify(input, null, 1), 4000), key: `tool:${name}`, summary: `${({ Read: 'Read', Grep: 'Searched', Glob: 'Listed', WebFetch: 'Opened', WebSearch: 'Searched the web for', Agent: 'Asked a helper:' } as Record<string, string>)[name] || name.replace(/^mcp__(.+?)__/, '$1: ').replaceAll('_', ' ')} ${shown}`.trim() }
}

/** Asks Claude Code which models this account can use. Nothing is sent to a model, so it costs nothing. */
export async function claudeModels(): Promise<Model[]> {
  // Older versions do not answer. These names always mean the newest of each kind.
  const plain = ['fable', 'opus', 'sonnet', 'haiku'].map((x): Model => ({ id: x, name: x[0].toUpperCase() + x.slice(1) })), bin = await which('claude'); if (!bin) return []
  const p = spawn(bin, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config'], { cwd: os.homedir(), stdio: ['pipe', 'pipe', 'ignore'], detached: true, env: await childEnv() })
  const list = await new Promise<any[]>((ok) => {
    const timer = setTimeout(() => ok([]), 20_000), end = (v: any[]) => { clearTimeout(timer); ok(v) }
    p.on('error', () => end([])); p.on('close', () => end([])); p.stdin.on('error', () => {})
    lines(p.stdout, (l) => { try { const m = JSON.parse(l); if (m.type === 'control_response') end(m.response?.response?.models || []) } catch { /* not for us */ } })
    p.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } }) + '\n')
  })
  stopTree(p)
  // A short name such as "opus" moves on with each release. The full one stays what the person chose.
  const full = (m: any) => (/^[a-z]+$/.test(m.value) ? m.resolvedModel || m.value : m.value), first = list.find((m) => m.value === 'default'), out = new Map<string, Model>()
  for (const m of list) if (m !== first && m.value) { const id = full(m); if (!out.has(id)) out.set(id, { id, name: m.displayName || id, main: !!first && id === first.resolvedModel }) }
  const all = [...out.values()], kind = (m: Model) => m.name.split(' ')[0], kinds = [...new Set(all.map(kind))]
  return all.length ? kinds.flatMap((k) => all.filter((m) => kind(m) === k)) : plain
}

export const claude: Start = async (o) => {
  const bin = await which('claude')
  if (!bin) throw new Error('Claude Code is not installed on this computer.')
  const servers = Object.fromEntries(o.bridge.servers.map((s) => [s.name, { command: s.command, args: s.args }]))
  const mcp = { mcpServers: { ...servers, ...(o.bridge.config ? { orbit: { type: 'stdio', ...o.bridge.config } } : {}) } }
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--append-system-prompt', o.system]
  if (o.readOnly) args.push('--tools', 'Read,Grep,Glob', '--permission-mode', 'dontAsk', ...(o.also || []).flatMap((d) => ['--add-dir', d]))
  else args.push('--permission-mode', o.auto === 'ask' ? 'manual' : 'acceptEdits', '--permission-prompt-tool', 'mcp__orbit__approve', '--disallowedTools', 'AskUserQuestion', 'Bash(git push:*)')
  if (o.bridge.config) args.push('--mcp-config', JSON.stringify(mcp))
  if (o.model) args.push('--model', o.model)
  if (o.maxUsd) args.push('--max-budget-usd', o.maxUsd.toFixed(2))
  if (o.session) args.push('--resume', o.session)
  if (o.schema) args.push('--json-schema', JSON.stringify(o.schema))
  const p = spawn(bin, args, { cwd: o.cwd, stdio: ['pipe', 'pipe', 'pipe'], detached: true, env: await childEnv({ CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0' }) })
  let err = '', text = '', data: unknown, failed = '', open = true, stopped = false, got = false, context = 0, limit = 200_000, before = 0, counted = 0
  const perMessage = new Map<string, number>()
  const total = (u: any) => (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0)
  const count = (n: number) => { if (n > counted) { o.on({ type: 'usage', tokens: n - counted }); counted = n } }
  const write = (t: string) => { p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: t }] } }) + '\n'); return true }
  p.stdin.on('error', () => {})
  p.stderr.on('data', (d) => { err = clip(err + d, 6000) })
  lines(p.stdout, (l) => {
    let m: any; try { m = JSON.parse(l) } catch { return o.on({ type: 'raw', text: l }) }
    const inner = !!m.parent_tool_use_id
    if (m.type === 'system') {
      if (m.subtype === 'init') { o.on({ type: 'session', id: m.session_id }); const bad = (m.mcp_servers || []).find((s: any) => s.name === 'orbit' && s.status === 'failed'); if (bad) failed = 'Claude Code could not reach Orbit, so nobody could approve its actions.' }
      if (m.subtype === 'api_retry') o.on({ type: 'note', text: `Claude is retrying (${String(m.error || 'connection').replaceAll('_', ' ')}).` })
      return
    }
    if (m.type === 'stream_event') { if (inner) return; const e = m.event; if (e?.type === 'content_block_start' && e.content_block?.type === 'thinking') o.on({ type: 'thinking' }); if (e?.delta?.type === 'text_delta') o.on({ type: 'delta', text: e.delta.text }); return }
    if (m.type === 'assistant') {
      const u = m.message?.usage
      if (u && !inner) context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0)
      if (u) { perMessage.set(m.message.id, total(u)); count([...perMessage.values()].reduce((a, b) => a + b, 0)) }
      for (const b of m.message?.content || []) {
        if (b.type === 'text' && b.text.trim() && !inner) o.on({ type: 'text', text: b.text })
        if (b.type === 'tool_use' && b.name !== 'StructuredOutput') o.on({ type: 'tool', id: b.id, name: b.name, summary: readTool(b.name, b.input || {}, o.cwd).summary, detail: b.input?.command, input: JSON.stringify(b.input) })
      }
      if (context) o.on({ type: 'usage', context: Math.min(100, Math.round((context / limit) * 100)) })
      return
    }
    if (m.type === 'user') { for (const b of Array.isArray(m.message?.content) ? m.message.content : []) if (b.type === 'tool_result') { const out = typeof b.content === 'string' ? b.content : (b.content || []).map((c: any) => c.text || '').join('\n'); o.on({ type: 'toolEnd', id: b.tool_use_id, ok: !b.is_error, output: clip(out, 8000) }) } return }
    if (m.type === 'result') {
      got = true; const u = m.usage || {}
      for (const v of Object.values(m.modelUsage || {}) as any[]) if (v.contextWindow) limit = Math.max(limit, v.contextWindow)
      const usd = (m.total_cost_usd || 0) - before; before = m.total_cost_usd || before
      o.on({ type: 'usage', usd: Math.max(0, usd) }); count(total(u))
      if (m.is_error || m.subtype !== 'success') failed = m.result || (m.errors || []).join('\n') || String(m.subtype).replaceAll('_', ' '); else { failed = ''; text = m.result || text }
      data = m.structured_output ?? data
      open = false; p.stdin.end() // Messages already sent are still read before it exits.
    }
  })
  p.on('error', (e) => { failed = e.message })
  p.on('close', (code) => {
    open = false
    if (stopped) o.on({ type: 'stopped' })
    else if (failed || !got) o.on({ type: 'error', message: clip(failed || err.trim() || `Claude Code ended unexpectedly (${code}).`, 1500) })
    else o.on({ type: 'done', text, data })
  })
  write(o.prompt)
  return {
    send: (t) => open && write(t),
    interrupt() { stopped = true; open = false; stopTree(p, 'SIGINT'); setTimeout(() => stopTree(p), 5000).unref() },
    stop() { stopped = true; open = false; stopTree(p) }
  }
}
