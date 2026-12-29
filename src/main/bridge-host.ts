import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

export type Handler = (name: string, args: Record<string, unknown>) => Promise<string>
const handlers = new Map<string, Handler>()
let server: net.Server | null = null, socketPath = ''

export async function startBridge() {
  // Socket paths have a short limit, so this lives in the temp folder, readable only by this account.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-')); fs.chmodSync(dir, 0o700)
  socketPath = path.join(dir, 's')
  server = net.createServer((c) => {
    let on: Handler | undefined, rest = ''
    c.setEncoding('utf8'); c.on('error', () => {})
    c.on('data', (d: string | Buffer) => {
      rest += d; let i: number
      while ((i = rest.indexOf('\n')) >= 0) {
        const line = rest.slice(0, i); rest = rest.slice(i + 1)
        let m: any; try { m = JSON.parse(line) } catch { return c.destroy() }
        if (!on) { on = handlers.get(m.token); if (!on) return c.destroy(); continue }
        const say = (r: object) => { if (!c.destroyed) c.write(JSON.stringify({ id: m.id, ...r }) + '\n') }
        on(m.name, m.args || {}).then((text) => say({ text }), (e) => say({ error: e.message }))
      }
    })
  })
  await new Promise<void>((ok, no) => { server!.once('error', no); server!.listen(socketPath, ok) })
}
export function stopBridge() { server?.close(); try { fs.rmSync(path.dirname(socketPath), { recursive: true, force: true }) } catch { /* gone */ } }

/** Gives one run its own token. Closing it makes the token useless. */
export function openChannel(on: Handler, approve: boolean, skills = false) {
  const token = randomBytes(24).toString('hex'); handlers.set(token, on)
  const env: Record<string, string> = { ORBIT_SOCKET: socketPath, ORBIT_TOKEN: token }
  if (approve) env.ORBIT_APPROVE = '1'
  if (skills) env.ORBIT_SKILLS = '1'
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
  return { config: { command: process.execPath, args: [path.join(__dirname, 'bridge.cjs')], env }, close: () => { handlers.delete(token) } }
}
