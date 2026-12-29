import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface Result { code: number; out: string; err: string }
let cachedPath = ''

/** Apps opened from the Finder get a bare PATH. Ask the person's own shell for the real one. */
export async function shellPath(): Promise<string> {
  if (cachedPath) return cachedPath
  const extra = [path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.npm-global/bin'), path.join(os.homedir(), '.bun/bin')]
  let found = process.env.PATH || '/usr/bin:/bin'
  if (process.platform !== 'win32' && !process.env.ORBIT_PLAIN_PATH) {
    const r = await run(process.env.SHELL || '/bin/sh', ['-ilc', 'printf "<<%s>>" "$PATH"'], { timeout: 6000 })
    found = r.out.match(/<<(.*?)>>/s)?.[1] || found
  }
  return (cachedPath = [...new Set([...found.split(':'), ...(process.env.ORBIT_PLAIN_PATH ? [] : extra)])].join(':'))
}

export async function which(name: string): Promise<string | null> {
  for (const dir of (await shellPath()).split(':')) {
    const file = path.join(dir, name)
    try { fs.accessSync(file, fs.constants.X_OK); if (fs.statSync(file).isFile()) return file } catch { /* next */ }
  }
  return null
}

export async function childEnv(more: Record<string, string> = {}): Promise<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: await shellPath(), ...more }
  for (const k of Object.keys(env)) if (/^ELECTRON_|^ORBIT_/.test(k) && !(k in more)) delete env[k]
  return env
}

export function run(cmd: string, args: string[], o: { cwd?: string; timeout?: number; env?: NodeJS.ProcessEnv; input?: string; max?: number; signal?: AbortSignal } = {}): Promise<Result> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: o.cwd, env: o.env || process.env, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
    let out = '', err = '', over = false; const max = o.max ?? 4_000_000
    const cut = () => stopTree(p); o.signal?.addEventListener('abort', cut, { once: true })
    const timer = o.timeout ? setTimeout(() => { over = true; stopTree(p) }, o.timeout) : null
    p.stdout.on('data', (d) => { if (out.length < max) out += d }); p.stderr.on('data', (d) => { if (err.length < max) err += d })
    p.stdin.on('error', () => {}); p.stdin.end(o.input ?? '')
    p.on('error', (e) => { if (timer) clearTimeout(timer); resolve({ code: 127, out, err: e.message }) })
    p.on('close', (code) => { if (timer) clearTimeout(timer); o.signal?.removeEventListener('abort', cut); resolve({ code: over ? 124 : code ?? 1, out, err: over ? err + '\nStopped: it took too long.' : err }) })
  })
}

/** Stops a process and everything it started. Children are spawned as group leaders for this. */
export function stopTree(p: ChildProcess, signal: NodeJS.Signals = 'SIGTERM') {
  if (p.exitCode !== null || !p.pid) return
  const kill = (s: NodeJS.Signals) => { try { process.kill(-p.pid!, s) } catch { try { p.kill(s) } catch { /* gone */ } } }
  kill(signal)
  if (signal !== 'SIGINT') setTimeout(() => { if (p.exitCode === null && p.signalCode === null) kill('SIGKILL') }, 4000).unref()
}

export function lines(stream: NodeJS.ReadableStream, each: (line: string) => void) {
  let rest = ''
  stream.setEncoding('utf8')
  stream.on('data', (d: string) => { rest += d; let i: number; while ((i = rest.indexOf('\n')) >= 0) { const l = rest.slice(0, i); rest = rest.slice(i + 1); if (l.trim()) each(l) } })
  stream.on('end', () => { if (rest.trim()) each(rest) })
}
