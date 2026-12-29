import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { clip } from '../store'
import { childEnv, lines, stopTree, which } from '../shell'
import type { Start } from './types'

const toml = (v: string) => JSON.stringify(v)
const env = (e: Record<string, string>) => `{ ${Object.entries(e).map(([k, v]) => `${k} = ${toml(v)}`).join(', ')} }`

/** One `codex app-server` process speaking JSON lines. */
export class CodexServer {
  private next = 1; private waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>()
  onNotice: (method: string, params: any) => void = () => {}
  onRequest: (method: string, params: any) => Promise<unknown> = async () => { throw new Error('Not supported by Orbit') }
  onClose: (err: string) => void = () => {}
  private constructor(readonly p: ChildProcess) {
    let err = ''
    p.stderr!.on('data', (d) => { err = clip(err + d, 4000) }); p.stdin!.on('error', () => {})
    const close = (m: string) => { for (const w of this.waiting.values()) w.no(new Error(m)); this.waiting.clear(); this.onClose(m) }
    p.on('error', (e) => { err = e.message }); p.on('close', () => close(err.trim() || 'Codex closed.'))
    lines(p.stdout!, (l) => {
      let m: any; try { m = JSON.parse(l) } catch { return }
      if (m.method && m.id !== undefined) this.onRequest(m.method, m.params || {}).then((result) => this.write({ id: m.id, result }), (e) => this.write({ id: m.id, error: { code: -32601, message: e.message } }))
      else if (m.method) this.onNotice(m.method, m.params || {})
      else { const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (m.error) w?.no(new Error(m.error.message)); else w?.ok(m.result) }
    })
  }
  private write(m: object) { if (this.p.stdin!.writable) this.p.stdin!.write(JSON.stringify(m) + '\n') }
  call(method: string, params: object = {}) { return new Promise<any>((ok, no) => { const id = this.next++; this.waiting.set(id, { ok, no }); this.write({ id, method, params }) }) }
  static async open(cwd: string, extra: string[] = []) {
    const bin = await which('codex'); if (!bin) throw new Error('Codex is not installed on this computer.')
    const s = new CodexServer(spawn(bin, ['app-server', ...extra], { cwd, stdio: ['pipe', 'pipe', 'pipe'], detached: true, env: await childEnv() }))
    await s.call('initialize', { clientInfo: { name: 'orbit_agents', title: 'Orbit', version: '0.1.0' } })
    s.write({ method: 'initialized' })
    return s
  }
}

export const codex: Start = async (o) => {
  const extra: string[] = []
  const add = (name: string, c: { command: string; args: string[]; env?: Record<string, string> }) => { const k = `mcp_servers.${name.replace(/[^\w-]/g, '_')}`; extra.push('-c', `${k}.command=${toml(c.command)}`, '-c', `${k}.args=[${c.args.map(toml).join(', ')}]`, '-c', `${k}.tool_timeout_sec=86400`); if (c.env) extra.push('-c', `${k}.env=${env(c.env)}`) }
  if (o.bridge.config) add('orbit', o.bridge.config)
  for (const s of o.bridge.servers) add(s.name, s)
  // Bypass keeps the sandbox but opens the network. What still leaves it goes through Orbit, which refuses a push.
  if (o.auto === 'bypass' && !o.readOnly) extra.push('-c', 'sandbox_workspace_write.network_access=true')
  const s = await CodexServer.open(o.cwd, extra)
  let text = '', turn = '', open = false, ended = false, base = -1; const files = new Map<string, any[]>()
  const end = (f: () => void) => { if (ended) return; ended = true; open = false; f(); stopTree(s.p) }
  const rel = (f: string) => (path.isAbsolute(f) ? path.relative(o.cwd, f) : f)
  s.onClose = (m) => end(() => o.on({ type: 'error', message: m }))
  s.onRequest = async (method, q) => {
    if (method === 'item/commandExecution/requestApproval') {
      const net = q.networkApprovalContext, cmd = Array.isArray(q.command) ? q.command.join(' ') : q.command || ''
      const a = await o.approve(net ? { kind: 'tool', title: `Connect to ${net.host}?`, why: q.reason, code: cmd, key: `net:${net.host}` } : { kind: 'command', title: 'Run a command?', code: cmd, why: q.reason, key: `cmd:${cmd}` })
      return { decision: a.allow ? 'accept' : 'decline' }
    }
    if (method === 'item/fileChange/requestApproval') { const c = files.get(q.itemId) || []; const paths = c.map((x) => rel(x.path)); const a = await o.approve({ kind: 'edit', title: paths.length === 1 ? `Change ${paths[0]}?` : `Change ${paths.length || 'some'} files?`, why: q.reason, code: clip(c.map((x) => `${rel(x.path)}\n${x.diff || ''}`).join('\n\n'), 6000), key: q.grantRoot ? `root:${q.grantRoot}` : 'edit', paths: q.grantRoot ? [q.grantRoot, ...paths] : paths }); return { decision: a.allow ? 'accept' : 'decline' } }
    if (method === 'item/permissions/requestApproval') { const a = await o.approve({ kind: 'tool', title: 'Give Codex more access?', why: q.reason, code: JSON.stringify(q.permissions, null, 1), key: 'permissions:' + JSON.stringify(q.permissions) }); return { permissions: a.allow ? q.permissions : {} } }
    if (method === 'mcpServer/elicitation/request') {
      // Codex asks this way before it uses an MCP tool. Orbit's own tools need no permission.
      const own = q.serverName === 'orbit' && !Object.keys(q.requestedSchema?.properties || {}).length
      const a = own ? { allow: true } : await o.approve({ kind: 'tool', title: `Use ${q.serverName || 'a tool'}?`, code: q.message, key: `mcp:${q.serverName}:${q.message}` })
      return { action: a.allow ? 'accept' : 'decline', content: a.allow ? {} : null }
    }
    throw new Error('Not supported by Orbit')
  }
  const summary = (i: any) => i.type === 'commandExecution' ? `Ran ${clip(String(i.command), 90)}` : i.type === 'fileChange' ? `Edited ${(i.changes || []).map((c: any) => rel(c.path)).join(', ')}` : i.type === 'mcpToolCall' ? `${i.server}: ${String(i.tool).replaceAll('_', ' ')}` : i.type === 'webSearch' ? `Searched the web for ${i.query}` : ''
  s.onNotice = (method, q) => {
    const i = q.item
    if (method === 'turn/started') turn = q.turn.id
    else if (method === 'item/agentMessage/delta') o.on({ type: 'delta', text: q.delta || '' })
    else if (method === 'item/commandExecution/outputDelta') o.on({ type: 'raw', text: q.delta || '' })
    else if (method === 'item/started' && i) { if (i.type === 'reasoning') o.on({ type: 'thinking' }); if (i.type === 'fileChange') files.set(i.id, i.changes || []); const t = summary(i); if (t) o.on({ type: 'tool', id: i.id, name: i.type, summary: t, detail: i.type === 'commandExecution' ? i.command : undefined, input: JSON.stringify(i.command || i.changes || i.arguments || i.query || '') }) }
    else if (method === 'item/completed' && i) { if (i.type === 'agentMessage' && i.text?.trim()) { text = i.text; o.on({ type: 'text', text }) } else if (summary(i)) o.on({ type: 'toolEnd', id: i.id, ok: i.status !== 'failed' && i.status !== 'declined' && !i.exitCode && !i.error, output: clip(i.aggregatedOutput || i.error?.message || '', 8000) }) }
    else if (method === 'thread/tokenUsage/updated') { const u = q.tokenUsage || {}, total = u.total?.totalTokens || 0, last = u.last?.totalTokens || 0; if (base < 0) base = total - last; o.on({ type: 'usage', tokens: total - base, context: u.modelContextWindow ? Math.min(100, Math.round((last / u.modelContextWindow) * 100)) : undefined }); base = total }
    else if (method === 'error' && q.willRetry) o.on({ type: 'note', text: `Codex is retrying: ${clip(q.error?.message || '', 200)}` })
    else if (method === 'turn/completed') {
      const t = q.turn
      if (t.status === 'failed') end(() => o.on({ type: 'error', message: t.error?.message || 'Codex could not finish.' }))
      else if (t.status === 'interrupted') end(() => o.on({ type: 'stopped' }))
      else end(() => { let data: unknown; if (o.schema) try { data = JSON.parse(text) } catch { /* the caller checks */ } o.on({ type: 'done', text, data }) })
    }
  }
  const policy = { cwd: o.cwd, approvalPolicy: o.readOnly ? 'never' : 'on-request', sandbox: o.readOnly || o.auto === 'ask' ? 'read-only' : 'workspace-write', ...(o.model ? { model: o.model } : {}) }
  let thread = ''
  ;(async () => {
    let fresh = !o.session
    if (o.session) try { thread = (await s.call('thread/resume', { threadId: o.session, excludeTurns: true, ...policy })).thread.id } catch { fresh = true; o.on({ type: 'note', text: 'The earlier Codex session is gone, so this starts fresh.' }) }
    if (fresh) thread = (await s.call('thread/start', policy)).thread.id
    o.on({ type: 'session', id: thread })
    const r = await s.call('turn/start', { threadId: thread, input: [{ type: 'text', text: fresh ? `${o.system}\n\n---\n\n${o.prompt}` : o.prompt }], ...(o.schema ? { outputSchema: o.schema } : {}) })
    turn = r.turn.id; open = !ended
  })().catch((e) => end(() => o.on({ type: 'error', message: e.message })))
  return {
    send(t) { if (!open) return false; s.call('turn/steer', { threadId: thread, input: [{ type: 'text', text: t }], expectedTurnId: turn }).catch(() => o.on({ type: 'note', text: 'That message arrived too late for this turn. Send it again.' })); return true },
    interrupt() { if (!open) return end(() => o.on({ type: 'stopped' })); s.call('turn/interrupt', { threadId: thread, turnId: turn }).catch(() => {}); setTimeout(() => end(() => o.on({ type: 'stopped' })), 5000).unref() },
    stop() { end(() => o.on({ type: 'stopped' })) }
  }
}
