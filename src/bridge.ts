// A tiny MCP server that a CLI starts. It holds no logic: it passes each call to the app over a private socket.
import net from 'node:net'
import { APPROVE_TOOL, ORBIT_TOOLS, SKILL_TOOL } from './main/tools'

const waiting = new Map<number, (r: { text?: string; error?: string }) => void>()
let next = 1, gone = false
const socket = net.connect(process.env.ORBIT_SOCKET!)
socket.setEncoding('utf8')
socket.write(JSON.stringify({ token: process.env.ORBIT_TOKEN }) + '\n')
const fail = () => { gone = true; for (const f of waiting.values()) f({ error: 'Orbit is not available.' }); waiting.clear() }
socket.on('error', fail); socket.on('close', fail)
const feed = (on: (l: string) => void) => { let rest = ''; return (d: string) => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { const l = rest.slice(0, i); rest = rest.slice(i + 1); if (l.trim()) on(l) } } }
socket.on('data', feed((l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); waiting.delete(m.id) }) as (d: string | Buffer) => void)
const ask = (name: string, args: unknown) => new Promise<{ text?: string; error?: string }>((ok) => { if (gone) return ok({ error: 'Orbit is not available.' }); const id = next++; waiting.set(id, ok); socket.write(JSON.stringify({ id, name, args }) + '\n') })
const reply = (id: unknown, result: unknown) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')

process.stdin.setEncoding('utf8')
process.stdin.on('data', feed(async (l) => {
  let m: { id?: unknown; method?: string; params?: any }
  try { m = JSON.parse(l) } catch { return }
  if (m.id === undefined) return
  if (m.method === 'initialize') reply(m.id, { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'orbit', version: '0.1.0' } })
  else if (m.method === 'ping') reply(m.id, {})
  else if (m.method === 'tools/list') reply(m.id, { tools: [...ORBIT_TOOLS, ...(process.env.ORBIT_SKILLS ? [SKILL_TOOL] : []), ...(process.env.ORBIT_APPROVE ? [APPROVE_TOOL] : [])] })
  else if (m.method === 'tools/call') { const r = await ask(m.params.name, m.params.arguments || {}); reply(m.id, { content: [{ type: 'text', text: r.error ?? r.text ?? '' }], ...(r.error ? { isError: true } : {}) }) }
  else process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Unknown method' } }) + '\n')
}))
process.stdin.on('end', () => process.exit(0))
