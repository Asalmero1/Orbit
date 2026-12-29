import type { Autonomy } from '../../shared'

export type EngineEvent =
  | { type: 'session'; id: string }
  | { type: 'thinking' }
  | { type: 'delta'; text: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: string; summary: string; detail?: string; input: string }
  | { type: 'toolEnd'; id: string; ok: boolean; output: string }
  | { type: 'usage'; tokens?: number; usd?: number; context?: number }
  | { type: 'raw'; text: string }
  | { type: 'note'; text: string }
  | { type: 'done'; text: string; data?: unknown }
  | { type: 'stopped' }
  | { type: 'error'; message: string }

export interface ApprovalRequest { kind: 'command' | 'edit' | 'tool'; title: string; code?: string; why?: string; key: string; paths?: string[] }
export interface Approval { allow: boolean; message?: string }

export interface RunOptions {
  cwd: string; prompt: string; system: string; model: string; auto: Autonomy; session?: string; command?: string
  /** Read only: the run may look but not change or execute. Used for planning. */
  readOnly?: boolean
  /** More folders a read-only run may look at. */
  also?: string[]
  /** Most this run may spend, where the engine can enforce it. */
  maxUsd?: number
  /** When present the final answer must be JSON with this shape. */
  schema?: Record<string, unknown>
  bridge: { config: { command: string; args: string[]; env: Record<string, string> } | null; servers: { name: string; command: string; args: string[] }[] }
  local: { url: string; key: string }
  /** The agent has imported skills to open. */
  skills?: boolean
  approve(r: ApprovalRequest): Promise<Approval>
  /** Orbit's own tools, for engines that do not speak MCP. */
  callTool(name: string, args: Record<string, unknown>): Promise<string>
  on(e: EngineEvent): void
}
export interface Run { send(text: string): boolean; interrupt(): void; stop(): void }
export type Start = (o: RunOptions) => Promise<Run>
