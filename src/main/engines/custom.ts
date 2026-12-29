import { spawn } from 'node:child_process'
import { clip } from '../store'
import { childEnv, stopTree } from '../shell'
import type { Start } from './types'

/** Any command line. The task arrives on standard input and in $ORBIT_PROMPT. Orbit cannot see or approve its single steps. */
export const custom: Start = async (o) => {
  if (!o.command?.trim()) throw new Error('Write the command this agent should run.')
  const prompt = `${o.system}\n\n---\n\n${o.prompt}`
  const p = spawn('/bin/sh', ['-c', o.command], { cwd: o.cwd, stdio: ['pipe', 'pipe', 'pipe'], detached: true, env: await childEnv({ ORBIT_PROMPT: prompt }) })
  let out = '', err = '', stopped = false
  p.stdin.on('error', () => {}); p.stdin.end(prompt)
  p.stdout.on('data', (d) => { out = (out + d).slice(-60_000); o.on({ type: 'raw', text: String(d) }) })
  p.stderr.on('data', (d) => { err = (err + d).slice(-6000); o.on({ type: 'raw', text: String(d) }) })
  p.on('error', (e) => { err = e.message })
  p.on('close', (code) => o.on(stopped ? { type: 'stopped' } : code ? { type: 'error', message: clip(err.trim() || out.trim().slice(-600) || `The command ended with code ${code}.`, 1500) } : { type: 'done', text: clip(out.trim().split('\n').slice(-12).join('\n'), 3000) }))
  const stop = () => { stopped = true; stopTree(p) }
  return { send: () => false, interrupt: stop, stop }
}
