// Everything the window and the main process both need to know.

export type EngineId = 'claude' | 'codex' | 'gemini' | 'grok' | 'cursor' | 'local' | 'custom'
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

export const ENGINE_NAMES: Record<EngineId, string> = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', grok: 'Grok', cursor: 'Cursor', local: 'Local model', custom: 'Custom command' }
/** Engines whose single steps Orbit cannot see or approve: they decide by their own rules, inside the agent's copy. */
export const BLIND: EngineId[] = ['gemini', 'grok', 'cursor', 'custom']
/** A sector takes any number of agents. Above this many, Orbit warns that things may slow down or fail. */
export const MANY_AGENTS = 20
export const MANY_NOTE = 'The window may get slower, agents may take longer or fail, and your engines reach their limits sooner.'
/** Colours a person can give an agent. The first five have their own drawn faces. */
export const PALETTE: [string, string][] = [['#1f6dff', 'Blue'], ['#0a9be8', 'Sky'], ['#14b8c4', 'Teal'], ['#4fb4ff', 'Ice'], ['#5a3ff0', 'Indigo'], ['#9b5cff', 'Violet'], ['#ff5fb8', 'Pink'], ['#ff7a59', 'Coral'], ['#ffb23f', 'Amber'], ['#35d08a', 'Mint']]

export interface LogEntry { at: number; kind: 'you' | 'say' | 'tool' | 'note' | 'error'; text: string; detail?: string; ok?: boolean }
export interface Day { date: string; tokens: number; usd: number; runs: number }

export interface FileDiff { name: string; added: number; removed: number; lines: { n: number; s: ' ' | '+' | '-' | '@'; t: string }[]; cut?: boolean; gone?: boolean }
/** Evidence that a change works. Orbit runs the command itself, so a result here is not just a claim. `ok` is null for what nobody checked. */
export interface Proof { title: string; kind: 'check' | 'command' | 'picture' | 'unchecked'; ok: boolean | null; command?: string; detail: string; picture?: string; at: number }
export interface Change { files: FileDiff[]; base: string; head: string; check?: { command: string; ok: boolean; output: string }; unchecked?: string; includes: string[] }

/** A Git project that at least one agent has in its folder. */
export interface Repo { id: string; path: string; name: string; branch: string; dirty: boolean; localOnly: boolean; check: string
  /** A folder without version control. Orbit keeps a history for it in its own data. */
  plain?: boolean
  /** The newest run on GitHub that Orbit has looked at. */
  ci?: string
  /** The check command was found by Orbit, not written by the person. */
  auto?: boolean
  /** The project failed its check before any change, so the check says nothing about an agent's work. */
  stuck?: { tree: string; why: string } }
/** What an agent has done in one project and not merged yet. Each project has its own copy. */
export interface Work { project: string; changed: number; branch: string; task: string; taskId?: string; base?: string; change?: Change; conflict?: boolean
  /** Kept without the change itself, so the window can warn about overlaps and risky files. */
  names?: string[]; flags?: string[]
  /** The last change put into the person's folder, while it can still be taken back. */
  applied?: { at: number; task: string; taskId?: string; files: number; base: string; head: string; includes: string[] } }

export interface AgentProfile {
  id: string; name: string; role: string; about: string; engine: EngineId; model: string; auto: Autonomy
  /** The folder the person chose: one project, or several side by side. */
  folder: string; projects: string[]
  tint: string; command?: string; tools: string[]; skills: string[]
  capTokens: number; capUsd: number; createdAt: number
  /** Set on a temp: an agent made for one job, named after the one it helps. It leaves when the job is in the folder. */
  temp?: string
  /** Set on a sub-agent: the leader it works for. Leaders take work from Orbit and hand parts of it down. */
  boss?: string
}
export interface Agent extends AgentProfile {
  state: RunState; status: string; mood: Mood; task: string; log: LogEntry[]; raw: string
  /** The project it is in now. A session belongs to it. */
  project: string; session?: string; context: number; days: Day[]; work: Work[]; changed: number; stopping?: boolean
  /** Set when a limit stopped it, so the window can explain why. */
  tripped?: string
  /** It was working when Orbit went away: without warning, or because Orbit was closed. Gone once it works again or the person leaves it. */
  cut?: 'crash' | 'closed'
}
/** What a leader said about work it had handed down. */
export interface LeadReview { by: string; ok: boolean; notes: string }
export interface Task { lead?: LeadReview; id: string; title: string; detail: string; agent: string; project: string; state: TaskState; deps: string[]; wait: string; goal: string; result?: string; review?: boolean; at: number; proof?: Proof[]
  /** The leader that handed it down. It hears when the task is finished. */
  from?: string
  /** How many files of it went into the person's folder. */
  placed?: number
  /** Files the person attached, by their full path. They are put into the agent's copy when it starts. */
  files?: string[] }
export interface PlanTask { id: string; title: string; detail: string; agent?: string; project: string; role: string; engine: EngineId; deps: string[]; review: boolean }
export interface Plan { goal: string; note: string; tasks: PlanTask[] }

export type AskKind = 'command' | 'edit' | 'tool' | 'question' | 'change' | 'conflict'
export interface Ask { id: string; agent: string; project: string; kind: AskKind; title: string; why: string; code?: string; options: string[]; at: number }
export interface Answered { agent: string; title: string; did: string; at: number }
export interface Message { id: string; from: string; to: string; text: string; at: number }
export interface Memory { id: string; text: string; /** Empty for every project. */ project: string; from: string; at: number
  /** Something that went wrong once. While `fresh`, the person has not kept it yet and no agent reads it. */
  lesson?: { why: string; fresh?: boolean } }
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
/** What can set a trigger off. */
export type EventId = 'done' | 'failed' | 'needs' | 'build' | 'report' | 'call'
export const EVENTS: [EventId, string][] = [['done', 'A task finishes'], ['failed', 'A task fails'], ['needs', 'An agent needs you'], ['build', 'The build fails on GitHub'], ['report', 'The morning report is ready'], ['call', 'A program on this computer calls Orbit']]
/** When something happens, send a message out or give an agent work. `url` only travels from the window when saving; it is kept sealed. */
export interface Trigger { id: string; name: string; on: EventId; do: 'send' | 'agent'; to?: string; url?: string; sealed?: string; agent?: string; prompt?: string; hold: boolean; active: boolean }
/** Something that came from outside the team, or went out. `held` ones wait for the person. */
export interface Outside { id: string; at: number; on: EventId; title: string; text: string; trigger: string; state: 'held' | 'given' | 'sent' | 'failed' | 'ignored'; note?: string; project?: string }
/** Goals the team works through while the person is away. */
export interface Night { goals: string[]; budget: number; until: string; on: boolean; startedAt?: number; at?: number; usd0?: number; tok0?: number; held?: string[]; said?: string[] }
export interface ReportTask { title: string; agent: string; project: string; state: TaskState; note: string; placed: boolean; files: number; proof: Proof[] }
export interface Report { id: string; startedAt: number; endedAt: number; why: string; usd: number; tokens: number; goals: { text: string; said: string; commit: string; tasks: ReportTask[] }[]; held: string[]; skipped: string[] }
/** Ready-made roles to start an agent from. */
export const TEMPLATES: { name: string; role: string; about: string }[] = [
  { name: 'iOS developer', role: 'iOS', about: 'Build screens in SwiftUI with the patterns this app already uses. Keep views small, use async/await, and never force unwrap. Check that it builds.' },
  { name: 'API developer', role: 'API', about: 'Build routes, models and migrations in the style of this server. Validate every input, return clear errors, and keep each change backwards compatible unless the task says otherwise.' },
  { name: 'Web developer', role: 'Web', about: 'Build pages and components with the framework and styles already here. Keep them accessible by keyboard and screen reader, and responsive down to phone width.' },
  { name: 'Test writer', role: 'Tests', about: 'Write tests for behaviour, not for implementation details. Cover the edge cases first: empty, missing, too long, wrong type. Never weaken a test to make it pass.' },
  { name: 'Bug hunter', role: 'Debugging', about: 'Reproduce the problem first and say how. Find the cause, not a symptom, and fix it with the smallest change. Add a test that fails without the fix.' },
  { name: 'Reviewer', role: 'Review', about: 'Read changes for real problems: bugs, lost data, broken callers, security. Do not comment on style. Do not change code unless asked: report what you find, with file and line.' },
  { name: 'Refactorer', role: 'Refactoring', about: 'Make the code simpler without changing what it does. Work in small steps that each keep the tests passing. Do not add features or rename public things unless asked.' },
  { name: 'Docs writer', role: 'Docs', about: 'Write for someone new to the project, in plain words and short sentences. Show one working example for each thing. Check every command and path you mention.' },
  { name: 'Security checker', role: 'Security', about: 'Look for secrets in code, missing access checks, unsafe input handling and risky dependencies. Report each finding with its file, why it matters and the smallest fix.' },
  { name: 'Database keeper', role: 'Data', about: 'Change schemas only through migrations that can be undone. Never drop data without the task saying so. Check queries for missing indexes.' },
  { name: 'Build fixer', role: 'Build', about: 'Fix what the build or the CI reports, starting with the first error. Change the cause, never silence a check. Say what you could not reproduce here.' },
  { name: 'Release helper', role: 'Release', about: 'Prepare release notes from the changes since the last tag, update version numbers where the project keeps them, and list what a person must still do by hand. Never tag, push or publish.' }
]
export interface Recipe { id: string; name: string; text: string }

export interface Settings {
  follow: boolean; notify: boolean; speak: boolean; dock: boolean; reviewPlans: boolean
  /** Organization mode: Orbit is the chief, agents are leaders and each leader can have sub-agents. `plain` shows it as a chart of cards. */
  org: boolean; plain: boolean
  /** Orbit asks GitHub now and then whether a newer version exists. */
  updates: boolean
  /** In an organization, a leader reads the work it handed down before it goes on. */
  leadReview: boolean
  /** Agents that were cut off by a crash or an update go on by themselves at the next start. */
  pickUp: boolean
  /** The name and colour the person gave this sector's Orbit. Empty ones mean Orbit, in its own blue. */
  chief?: { name: string; tint: string }
  /** Finished changes go into the person's folder by themselves, uncommitted. Off, each one waits for a yes. */
  direct: boolean
  /** What every agent here may do without asking, and whether all of them skip nearly every question. */
  allow: PermitId[]; bypass: boolean
  /** Rules every agent of the sector reads before it writes. */
  rules: string; triggers: Trigger[]
  /** Typing by voice: whether the tool and its model are on this computer. */
  voice?: { tool: boolean; model: boolean; loading?: number }
  /** The person has been shown what Orbit uses on this computer. */
  seen?: boolean
  awake: boolean; recipes: Recipe[]; localUrl: string; localModel: string; hasLocalKey: boolean
  /** Engines the person disconnected from Orbit. Their tools stay signed in. */
  off: EngineId[]
  limits: { loops: boolean; spend: boolean; silent: boolean; dayUsd: number
    /** Most tokens the whole sector may use in the last 5 hours, day, 7 days and 30 days. 0 is no limit. */
    tokens: { h5: number; day: number; week: number; month: number } }
  mcp: McpServer[]; skills: Skill[]
}
/** `main` marks the one an engine takes when nobody chose. */
export interface Model { id: string; name: string; main?: boolean }
/** A dated copy of the setup in the Orbit folder. */
export interface HomeBackup { name: string; at: number; sectors: number; agents: number }
/** Whether version `a` comes before version `b`. */
export const older = (a: string, b: string) => { const x = a.split('.').map((n) => parseInt(n, 10) || 0), y = b.split('.').map((n) => parseInt(n, 10) || 0); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false }
/** One thing Orbit uses on this computer, and what one click can do about it. */
export interface Need { id: string; name: string; group: 'base' | 'engine' | 'extra'; why: string; must: boolean; installed: boolean; version: string; newest: string; path: string
  /** Nothing to do, install it, update it, or open its page because only the person can install it. */
  can: '' | 'install' | 'update' | 'page'; via: string; busy?: string; log?: string; failed?: string; note?: string; fix?: string }
export interface EngineStatus { id: EngineId; installed: boolean; signedIn: boolean | null; version: string; detail: string; models: Model[] }

/** The settings each sector has for itself. The others are the same everywhere. */
export const SECTOR_KEYS = ['reviewPlans', 'direct', 'allow', 'bypass', 'rules', 'triggers', 'recipes', 'localModel', 'limits', 'mcp', 'skills', 'chief'] as const
export type SectorConfig = Pick<Settings, (typeof SECTOR_KEYS)[number]>
/** What the window shows of every sector, also of those it is not in. */
export interface SectorView { id: string; name: string; awake: boolean; busy: boolean; waiting: number; agents: { id: string; name: string; tint: string; mood: Mood; boss?: string }[]
  /** The model of its Orbit, tokens used today, and how much of the sector's daily limit that is. Null when it has no limit. */
  chief: string; tokens: number; pct: number | null
  /** What the person calls its Orbit, and its colour. Empty for the blue it was born with. */
  orbit: string; tint: string }

/** Everything in one sector: its Orbit, its agents and the projects they bring. */
export interface Space {
  projects: Repo[]; brain: Brain | null; core: { state: RunState; says: string }
  agents: Agent[]; tasks: Task[]; plan: Plan | null; asks: Ask[]; answered: Answered[]; messages: Message[]; memories: Memory[]; schedules: Schedule[]; orbitDays: Day[]; feed: Note[]
  /** Tokens by the hour, for limits over a few hours or weeks. */
  spent: { at: number; tokens: number }[]
  night: Night | null; reports: Report[]; outside: Outside[]
  /** Questions of sub-agents today: those a leader settled, and those that still reached the person. */
  org?: { date: string; settled: number; reached: number }
}
export interface Folder { path: string; name: string; projects: { id: string; name: string; localOnly: boolean; plain?: boolean }[] }
/** A newer Orbit: found, being downloaded, or ready for the restart. `version` is empty while none is known. `can` says this copy can replace itself. */
export interface Update { state: 'none' | 'checking' | 'found' | 'loading' | 'ready' | 'failed'; version: string; page: string; notes: string; can: boolean; note: string }
/** `space` and `settings` are those of the sector on screen, `here`. */
export interface Snapshot { here: string; sectors: SectorView[]; space: Space; recent: { path: string; name: string }[]; settings: Settings; engines: EngineStatus[]; checking: boolean; needs: Need[]; surveying: boolean; home: { path: string; backups: HomeBackup[]; note: string }; platform: string; version: string; update: Update
  /** GitHub's own tool is installed, so builds there can be watched. */
  gh: boolean
  /** Where a program on this computer can call the sector on screen. Empty while no trigger waits for calls. */
  callUrl: string }

/** What an attached file is, as far as an engine is concerned. */
export const fileKind = (name: string): 'text' | 'picture' | 'pdf' | 'other' => (/\.(png|jpe?g|gif|webp)$/i.test(name) ? 'picture' : /\.pdf$/i.test(name) ? 'pdf' : /\.(heic|tiff?|bmp|psd|ai|docx?|xlsx?|pptx?|pages|numbers|key|zip|gz|tgz|tar|7z|rar|dmg|pkg|mp[34]|mov|wav|m4a|avi|mkv|sketch|fig|exe|bin|sqlite|db)$/i.test(name) ? 'other' : 'text')
const SEES: Record<'picture' | 'pdf', EngineId[]> = { picture: ['claude', 'codex', 'gemini'], pdf: ['claude', 'gemini'] }
/** Why an engine may not be able to read an attached file. Empty when it can. */
export function cannotRead(engine: EngineId, name: string): string {
  const k = fileKind(name), n = ENGINE_NAMES[engine]; if (k === 'text' || (k !== 'other' && SEES[k].includes(engine))) return ''
  if (k === 'other') return `${n} cannot open this kind of file by itself. The agent can only try with tools on this computer`
  return engine === 'local' ? `A local model cannot see ${k === 'pdf' ? 'PDFs' : 'pictures'}` : `${n} may not be able to read ${k === 'pdf' ? 'PDFs' : 'pictures'}`
}
export type Pushed = { kind: 'state'; state: Snapshot } | { kind: 'pulse'; from: string; to: string } | { kind: 'open'; screen: string; agent?: string } | { kind: 'speak'; text: string } | { kind: 'update' }
export const today = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
/** Tokens an agent used today. */
export const tokensToday = (a: Pick<Agent, 'days'>) => (a.days.at(-1)?.date === today() ? a.days.at(-1)!.tokens : 0)
/** Leaders first, each followed by its sub-agents. A sub-agent whose leader is gone counts as a leader. */
export function ranks<T extends { id: string; boss?: string }>(list: T[]): { lead: T; subs: T[] }[] { const ids = new Set(list.filter((a) => !a.boss).map((a) => a.id)); return list.filter((a) => !a.boss || !ids.has(a.boss)).map((lead) => ({ lead, subs: list.filter((a) => a.boss === lead.id && ids.has(lead.id)) })) }
const BUSY = ['queued', 'thinking', 'working', 'waiting']
export const isBusy = (a: Agent) => BUSY.includes(a.state)
/** Finished changes that wait for the person. */
export const pending = (a: Agent) => a.work.filter((w) => w.changed && !w.conflict && (w.project !== a.project || (!isBusy(a) && !a.tripped)))
/** Tokens the sector used in the last 5 hours, today, and the last 7 and 30 days. */
export function tokensUsed(p: Pick<Space, 'spent'>, now = Date.now()) { const sum = (ms: number) => (p.spent || []).reduce((n, x) => n + (x.at > now - ms ? x.tokens : 0), 0), d = new Date(now); d.setHours(0, 0, 0, 0); return { h5: sum(5 * 3600e3), day: (p.spent || []).reduce((n, x) => n + (x.at >= d.getTime() ? x.tokens : 0), 0), week: sum(7 * 864e5), month: sum(30 * 864e5) } }
export const PERIODS: [keyof Settings['limits']['tokens'], string][] = [['h5', 'Every 5 hours'], ['day', 'Each day'], ['week', 'Every 7 days'], ['month', 'Every 30 days']]
