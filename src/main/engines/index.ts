import os from 'node:os'
import type { EngineId, EngineStatus } from '../../shared'
import { childEnv, run, stopTree, which } from '../shell'
import { claude } from './claude'
import { codex, CodexServer } from './codex'
import { custom } from './custom'
import { local } from './local'
import type { Start } from './types'

export const ENGINES: Record<EngineId, Start> = { claude, codex, local, custom }

/** Looks at what is installed and signed in, using only each tool's own status command. */
export async function probe(l: { url: string; key: string }): Promise<EngineStatus[]> {
  const cli = async (id: 'claude' | 'codex', status: string[], models: () => Promise<string[]>): Promise<EngineStatus> => {
    const bin = await which(id); if (!bin) return { id, installed: false, signedIn: null, version: '', detail: 'Not installed', models: [] }
    const env = await childEnv(), [v, s] = await Promise.all([run(bin, ['--version'], { timeout: 15_000, env }), run(bin, status, { timeout: 20_000, env })])
    const signedIn = s.code === 0
    return { id, installed: true, signedIn, version: v.out.match(/\d+\.\d+\.\d+/)?.[0] || '', detail: signedIn ? 'Ready' : 'Needs sign-in', models: signedIn ? await models().catch(() => []) : [] }
  }
  const codexModels = async () => { const s = await CodexServer.open(os.homedir()); try { return ((await s.call('model/list', { limit: 30 })).data || []).map((m: any) => m.model || m.id) } finally { stopTree(s.p) } }
  const localOne = async (): Promise<EngineStatus> => {
    const base = { id: 'local' as const, version: '', models: [] as string[] }
    if (!l.url) return { ...base, installed: false, signedIn: null, detail: 'No address yet' }
    try {
      const r = await fetch(`${l.url.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/models`, { headers: l.key ? { Authorization: `Bearer ${l.key}` } : {}, signal: AbortSignal.timeout(6000) })
      if (r.status === 401 || r.status === 403) return { ...base, installed: true, signedIn: false, detail: 'Needs its key' }
      const models = ((await r.json()) as any).data?.map((m: any) => m.id) || []
      return { ...base, installed: true, signedIn: true, detail: models.length ? 'Ready' : 'No models there', models }
    } catch { return { ...base, installed: false, signedIn: null, detail: 'Not answering' } }
  }
  return Promise.all([cli('claude', ['auth', 'status'], async () => ['opus', 'sonnet', 'haiku']), cli('codex', ['login', 'status'], codexModels), localOne(), { id: 'custom', installed: true, signedIn: null, version: '', detail: 'Any command line', models: [] }])
}
