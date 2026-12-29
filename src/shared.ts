// Everything the window and the main process both need to know.

export type EngineId = 'claude' | 'codex' | 'local' | 'custom'
/** ask: approve every edit and command. edit: edits are free, commands ask. alone: only risky actions ask. bypass: nearly nothing asks. */
export type Autonomy = 'ask' | 'edit' | 'alone' | 'bypass'
/** Kinds of steps the person can allow once for a whole sector. `start` marks those a new sector begins with. */
export type PermitId = 'look' | 'build' | 'files' | 'git' | 'install' | 'web' | 'scripts' | 'apps' | 'tools'
export const PERMITS: { id: PermitId; name: string; about: string; start?: boolean }[] = [
  { id: 'look', name: 'Look around', about: 'List, read and search files, and see the Git history: ls, cat, grep, git status, git diff', start: true },
  { id: 'build', name: 'Build and test', about: 'Compile, test and check the code: xcodebuild, swift test, npm test, make, tsc, pytest', start: true },
  { id: 'files', name: 'Arrange files', about: 'Create, move and delete files of its copy with commands: mkdir, mv, cp, rm', start: true },
  { id: 'git', name: 'Use Git in its copy', about: 'Commit, switch branches, stash and undo, in its own copy only. Pushing stays off', start: true },
  { id: 'install', name: 'Install packages', about: 'npm install, pod install, pip install, brew install. This downloads code from the internet and runs it' },
  { id: 'web', name: 'Go online', about: 'Open web pages, search the web and send requests with curl' },
  { id: 'scripts', name: 'Run scripts', about: 'Node, Python, shell and other scripts. A script can do anything, and Orbit cannot see beforehand what it does' },
  { id: 'apps', name: 'Use the simulator and apps', about: 'Start and control the iOS Simulator, and open files and apps' },
  { id: 'tools', name: 'Use tool servers', about: 'Every tool of the MCP servers you gave the agent' }
]
export type Mood = 'idle' | 'thinking' | 'working' | 'happy' | 'asking' | 'worried' | 'asleep'
export type RunState = 'idle' | 'queued' | 'thinking' | 'working' | 'waiting' | 'paused' | 'stopped' | 'error'
export type TaskState = 'todo' | 'doing' | 'blocked' | 'done'

export const ENGINE_NAMES: Record<EngineId, string> = { claude: 'Claude Code', codex: 'Codex', local: 'Local model', custom: 'Custom command' }
export const SECTOR_SIZE = 6
/** Colours a person can give an agent. The first five have their own drawn faces. */
export const PALETTE: [string, string][] = [['#1f6dff', 'Blue'], ['#0a9be8', 'Sky'], ['#14b8c4', 'Teal'], ['#4fb4ff', 'Ice'], ['#5a3ff0', 'Indigo'], ['#9b5cff', 'Violet'], ['#ff5fb8', 'Pink'], ['#ff7a59', 'Coral'], ['#ffb23f', 'Amber'], ['#35d08a', 'Mint']]

export interface LogEntry { at: number; kind: 'you' | 'say' | 'tool' | 'note' | 'error'; text: string; detail?: string; ok?: boolean }
export interface Day { date: string; tokens: number; usd: number; runs: number }

export interface FileDiff { name: string; added: number; removed: number; lines: { n: number; s: ' ' | '+' | '-' | '@'; t: string }[]; cut?: boolean; gone?: boolean }
export interface Change { files: FileDiff[]; base: string; head: string; check?: { command: string; ok: boolean; output: string }; unchecked?: string; includes: string[] }

/** A Git project that at least one agent has in its folder. */
export interface Repo { id: string; path: string; name: string; branch: string; dirty: boolean; localOnly: boolean; check: string
  /** The check command was found by Orbit, not written by the person. */
  auto?: boolean
  /** The project failed its check before any change, so the check says nothing about an agent's work. */
  stuck?: { tree: string; why: string } }
/** What an agent has done in one project and not merged yet. Each project has its own copy. */
export interface Work { project: string; changed: number; branch: string; task: string; base?: string; change?: Change; conflict?: boolean
  /** Kept without the change itself, so the window can warn about overlaps and risky files. */
  names?: string[]; flags?: string[]
  /** The last change put into the person's folder, while it can still be taken back. */
  applied?: { at: number; task: string; files: number; base: string; head: string; includes: string[] } }

export interface AgentProfile {
  id: string; name: string; role: string; about: string; engine: EngineId; model: string; auto: Autonomy
  /** The folder the person chose: one project, or several side by side. */
  folder: string; projects: string[]
  tint: string; command?: string; tools: string[]; skills: string[]
  capTokens: number; capUsd: number; createdAt: number
}
export interface Agent extends AgentProfile {
  state: RunState; status: string; mood: Mood; task: string; log: LogEntry[]; raw: string
  /** The project it is in now. A session belongs to it. */
  project: string; session?: string; context: number; days: Day[]; work: Work[]; changed: number; stopping?: boolean
  /** Set when a limit stopped it, so the window can explain why. */
  tripped?: string
}
export interface Task { id: string; title: string; detail: string; agent: string; project: string; state: TaskState; deps: string[]; wait: string; goal: string; result?: string; review?: boolean; at: number }
export interface PlanTask { id: string; title: string; detail: string; agent?: string; project: string; role: string; engine: EngineId; deps: string[]; review: boolean }
export interface Plan { goal: string; note: string; tasks: PlanTask[] }

export type AskKind = 'command' | 'edit' | 'tool' | 'question' | 'change' | 'conflict'
export interface Ask { id: string; agent: string; project: string; kind: AskKind; title: string; why: string; code?: string; options: string[]; at: number }
export interface Answered { agent: string; title: string; did: string; at: number }
export interface Message { id: string; from: string; to: string; text: string; at: number }
export interface Memory { id: string; text: string; /** Empty for every project. */ project: string; from: string; at: number }
export interface Schedule { id: string; name: string; agent: string; project: string; prompt: string; every: 'hour' | 'day' | 'weekday' | 'week'; time: string; day: number; on: boolean; until?: string; last?: number; lastResult?: string }
/** One line of the team log. */
export interface Note { at: number; who: string; kind: 'you' | 'say' | 'tool' | 'note' | 'error'; text: string; ok?: boolean }
export interface Brain { engine: EngineId; model: string }
export interface McpServer { id: string; name: string; command: string; args: string[] }
/** Skills the person wrote keep their text here. Imported ones are folders, and only their description is kept. */
export interface Skill { id: string; name: string; text: string; about?: string; from?: string; origin?: string; hash?: string; files?: number; scripts?: number; slug?: string }
export interface SkillFound { key: string; name: string; about: string; from: string; state: 'new' | 'have' | 'changed'; installs?: number; slug?: string }
export interface SkillView extends SkillFound { text: string; license: string; files: string[]; scripts: number }
/** A command the person saved to send again with a click. */
export interface Recipe { id: string; name: string; text: string }

export interface Settings {
  follow: boolean; notify: boolean; speak: boolean; dock: boolean; reviewPlans: boolean
  /** Finished changes go into the person's folder by themselves, uncommitted. Off, each one waits for a yes. */
  direct: boolean
  /** What every agent here may do without asking, and whether all of them skip nearly every question. */
  allow: PermitId[]; bypass: boolean
  awake: boolean; recipes: Recipe[]; localUrl: string; localModel: string; hasLocalKey: boolean
  /** Engines the person disconnected from Orbit. Their tools stay signed in. */
  off: EngineId[]
  limits: { loops: boolean; spend: boolean; silent: boolean; dayUsd: number }
  mcp: McpServer[]; skills: Skill[]
}
/** `main` marks the one an engine takes when nobody chose. */
export interface Model { id: string; name: string; main?: boolean }
export interface EngineStatus { id: EngineId; installed: boolean; signedIn: boolean | null; version: string; detail: string; models: Model[] }

/** The settings each sector has for itself. The others are the same everywhere. */
export const SECTOR_KEYS = ['reviewPlans', 'direct', 'allow', 'bypass', 'recipes', 'localModel', 'limits', 'mcp', 'skills'] as const
export type SectorConfig = Pick<Settings, (typeof SECTOR_KEYS)[number]>
/** What the window shows of every sector, also of those it is not in. */
export interface SectorView { id: string; name: string; awake: boolean; busy: boolean; waiting: number; agents: { id: string; tint: string; mood: Mood }[] }

/** Everything in one sector: its Orbit, its agents and the projects they bring. */
export interface Space {
  projects: Repo[]; brain: Brain | null; core: { state: RunState; says: string }
  agents: Agent[]; tasks: Task[]; plan: Plan | null; asks: Ask[]; answered: Answered[]; messages: Message[]; memories: Memory[]; schedules: Schedule[]; orbitDays: Day[]; feed: Note[]
}
export interface Folder { path: string; name: string; projects: { id: string; name: string; localOnly: boolean }[] }
/** `space` and `settings` are those of the sector on screen, `here`. */
export interface Snapshot { here: string; sectors: SectorView[]; space: Space; recent: { path: string; name: string }[]; settings: Settings; engines: EngineStatus[]; checking: boolean; platform: string; version: string }

export type Pushed = { kind: 'state'; state: Snapshot } | { kind: 'pulse'; from: string; to: string } | { kind: 'open'; screen: string; agent?: string } | { kind: 'speak'; text: string }
export const today = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const BUSY = ['queued', 'thinking', 'working', 'waiting']
export const isBusy = (a: Agent) => BUSY.includes(a.state)
/** Finished changes that wait for the person. */
export const pending = (a: Agent) => a.work.filter((w) => w.changed && !w.conflict && (w.project !== a.project || (!isBusy(a) && !a.tripped)))
