import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Change, FileDiff } from '../shared'
import { run } from './shell'

// Agents may touch the .git folder of their own copy, so nothing configured there may run code here.
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.sshCommand=false', '-c', 'protocol.ext.allow=never', '-c', 'commit.gpgsign=false', '-c', 'gc.auto=0', '-c', 'core.quotepath=false']
const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }

// A folder without version control gets a history that Orbit keeps in its own data. Git reads the folder through it, and nothing is written into the folder.
const plain = new Map<string, string>(), envOf = (cwd: string) => { const g = plain.get(cwd); return g ? { ...ENV, GIT_DIR: g, GIT_WORK_TREE: cwd } : ENV }, from = (repo: string) => plain.get(repo) || repo
export const adopt = (folder: string, store: string) => { plain.set(folder, store) }
export const drop = (folder: string) => { plain.delete(folder) }
// Heavy things that can be made again are left out of the history and of the agents' copies.
const SKIP = ['node_modules/', '.venv/', 'venv/', '__pycache__/', 'DerivedData/', '.build/', '.DS_Store']
/** Records a plain folder as it is now, so the next change is measured from here. */
async function note(folder: string) {
  await git(folder, ['add', '-A'])
  if (!(await git(folder, ['rev-parse', '--verify', 'HEAD'], false)).trim() || (await git(folder, ['status', '--porcelain'])).trim()) await git(folder, ['-c', 'user.name=Orbit', '-c', 'user.email=orbit@localhost', 'commit', '--quiet', '--allow-empty', '-m', 'Your folder as Orbit found it'])
}
/** Begins, or takes up again, the history of a folder without version control. */
export async function start(folder: string, store: string) {
  adopt(folder, store)
  if (!fs.existsSync(path.join(store, 'HEAD'))) { fs.mkdirSync(store, { recursive: true, mode: 0o700 }); await git(folder, ['init', '--quiet', '-b', 'main']); fs.mkdirSync(path.join(store, 'info'), { recursive: true }); fs.writeFileSync(path.join(store, 'info', 'exclude'), SKIP.join('\n') + '\n') }
  await note(folder)
}

export async function git(cwd: string, args: string[], ok = true): Promise<string> {
  const r = await run('git', [...SAFE, ...args], { cwd, env: envOf(cwd), timeout: 120_000, max: 20_000_000 })
  if (r.code && ok) throw new Error((r.err || r.out).trim().split('\n').slice(0, 4).join('\n') || `git ${args[0]} failed`)
  return r.out
}

export async function describe(dir: string) {
  if (plain.has(dir)) await note(dir)
  const root = (await git(dir, ['rev-parse', '--show-toplevel'])).trim()
  const head = (await git(root, ['rev-parse', '--verify', 'HEAD'], false)).trim()
  if (!head) throw new Error('This project has no commits yet. Make a first commit, then open it again.')
  const branch = (await git(root, ['branch', '--show-current'])).trim() || 'detached'
  return { root, head, branch, dirty: !!(await git(root, ['status', '--porcelain'])).trim() }
}

const who = async (repo: string) => {
  const name = (await git(repo, ['config', 'user.name'], false)).trim() || 'Orbit', mail = (await git(repo, ['config', 'user.email'], false)).trim() || 'orbit@localhost'
  return ['-c', `user.name=${name}`, '-c', `user.email=${mail}`]
}

/** Puts back the settings Orbit wrote, so nothing an agent added to its copy's Git settings can run. */
const restore = (copy: string) => { const kept = path.join(path.dirname(copy), 'git-config'); if (fs.existsSync(kept)) fs.copyFileSync(kept, path.join(copy, '.git', 'config')) }

/** A full separate copy with no remotes: an agent has nowhere to push to. */
export async function makeCopy(repo: string, copy: string, branch: string) {
  if (!fs.existsSync(path.join(copy, '.git'))) {
    fs.rmSync(copy, { recursive: true, force: true }); fs.mkdirSync(path.dirname(copy), { recursive: true, mode: 0o700 })
    await git(path.dirname(copy), ['clone', '--no-hardlinks', '--no-checkout', '--quiet', from(repo), copy])
    for (const r of (await git(copy, ['remote'])).split('\n').filter(Boolean)) await git(copy, ['remote', 'remove', r])
    fs.copyFileSync(path.join(copy, '.git', 'config'), path.join(path.dirname(copy), 'git-config'))
  }
  await refresh(repo, copy, branch)
}

/** Brings a copy to the folder as it is now. Ignored files, such as installed packages, stay. */
export async function refresh(repo: string, copy: string, branch: string) {
  restore(copy)
  await fetchAny(copy, repo, await snapshot(repo))
  await git(copy, ['checkout', '--quiet', '--force', '-B', branch, 'FETCH_HEAD'])
  await git(copy, ['clean', '-fdq'])
  return (await git(copy, ['rev-parse', 'HEAD'])).trim()
}

/** Adds another agent's finished work to this copy. */
export async function bring(copy: string, from: string, repo: string) {
  restore(copy)
  await git(copy, ['fetch', '--quiet', '--no-tags', from, 'HEAD'])
  const r = await run('git', [...SAFE, ...(await who(repo)), 'merge', '--quiet', '--no-edit', 'FETCH_HEAD'], { cwd: copy, env: ENV, timeout: 60_000 })
  if (r.code) { await git(copy, ['merge', '--abort'], false); throw new Error('The work of two agents does not fit together. Merge one of them first.') }
  return (await git(copy, ['rev-parse', 'HEAD'])).trim()
}

/** Records whatever the agent left in its copy. Returns the commit it ends on. */
export async function record(repo: string, copy: string, message: string) {
  restore(copy)
  await git(copy, ['add', '-A'])
  if ((await git(copy, ['diff', '--cached', '--name-only'])).trim()) await git(copy, [...(await who(repo)), 'commit', '--quiet', '--no-verify', '-m', message])
  return (await git(copy, ['rev-parse', 'HEAD'])).trim()
}

export async function changeBetween(copy: string, base: string, head: string): Promise<Change | undefined> {
  const text = await git(copy, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '-U3', '-M', base, head])
  const files = parseDiff(text)
  return files.length ? { files, base, head, includes: [] } : undefined
}

export function parseDiff(text: string): FileDiff[] {
  const files: FileDiff[] = []
  let f: FileDiff | null = null, a = 0, b = 0, inHunk = false
  for (const l of text.split('\n')) {
    if (l.startsWith('diff --git ')) { f = { name: l.match(/ b\/(.*)$/)?.[1] || l, added: 0, removed: 0, lines: [] }; files.push(f); inHunk = false; continue }
    if (!f) continue
    const h = l.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (h) { a = +h[1]; b = +h[2]; if (f.lines.length) f.lines.push({ n: 0, s: '@', t: '' }); inHunk = true; continue }
    if (!inHunk) { if (l.startsWith('deleted file mode')) f.gone = true; if (l.startsWith('Binary files')) f.lines.push({ n: 0, s: '@', t: 'Binary file' }); continue }
    const s = l[0], t = l.slice(1)
    if (s === '+') f.added++; else if (s === '-') f.removed++; else if (s !== ' ') continue
    if (f.lines.length < 800) f.lines.push({ n: s === '-' ? a : b, s: s as '+', t: t.slice(0, 400) }); else f.cut = true
    if (s !== '+') a++; if (s !== '-') b++
  }
  return files
}

/**
 * The person's folder exactly as it is now, uncommitted work included, as a commit that no branch points to.
 * It uses its own index file, so the folder, its staging area and its history stay as they were.
 */
export async function snapshot(repo: string) {
  const head = (await git(repo, ['rev-parse', 'HEAD'])).trim(), real = path.resolve(repo, (await git(repo, ['rev-parse', '--git-path', 'index'])).trim())
  const idx = path.join(os.tmpdir(), `orbit-index-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`), env = { ...envOf(repo), GIT_INDEX_FILE: idx }
  const go = async (args: string[]) => { const r = await run('git', [...SAFE, ...args], { cwd: repo, env, timeout: 120_000, max: 20_000_000 }); if (r.code) throw new Error((r.err || r.out).trim().split('\n')[0] || 'Git could not read your folder.'); return r.out.trim() }
  try {
    if (fs.existsSync(real)) fs.copyFileSync(real, idx)
    await go(['add', '-A']); const tree = await go(['write-tree'])
    if (tree === (await git(repo, ['rev-parse', 'HEAD^{tree}'])).trim()) return head
    return await go([...(await who(repo)), 'commit-tree', tree, '-p', head, '-m', 'Your folder as Orbit found it'])
  } finally { fs.rmSync(idx, { force: true }); fs.rmSync(`${idx}.lock`, { force: true }) }
}
const fetchAny = (copy: string, repo: string, commit: string) => git(copy, ['fetch', '--quiet', '--no-tags', '--upload-pack', 'git -c uploadpack.allowAnySHA1InWant=true upload-pack', from(repo), commit])

/** The only function that writes to the person's folder. It changes files and commits nothing: the person does that. All or nothing. */
export const patchOf = (copy: string, base: string, head: string) => git(copy, ['diff', '--binary', '--full-index', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', base, head])
export async function applyInto(repo: string, copy: string, base: string, head: string) { return applyPatch(repo, await patchOf(copy, base, head)) }
/** Puts a patch into the folder, or takes it out again. Git does all of it or none. */
export async function applyPatch(repo: string, patch: string, back = false) {
  if (!patch.trim()) return true
  const r = await run('git', [...SAFE, 'apply', ...(back ? ['-R'] : []), '--whitespace=nowarn', '-'], { cwd: repo, env: envOf(repo), input: patch, timeout: 120_000 })
  return r.code === 0
}
export const abortMerge = (copy: string) => git(copy, ['merge', '--abort'], false)
export const within = async (copy: string, commit: string, head: string) => (await run('git', [...SAFE, 'merge-base', '--is-ancestor', commit, head], { cwd: copy, env: ENV })).code === 0
export const contains = async (repo: string, commit: string) => (await run('git', [...SAFE, 'merge-base', '--is-ancestor', commit, 'HEAD'], { cwd: repo, env: envOf(repo) })).code === 0

/** Starts bringing the project's newer work into a copy, leaving any clash marked in the files. Returns the clashing files. */
export async function beginRebase(repo: string, copy: string) {
  restore(copy)
  await fetchAny(copy, repo, await snapshot(repo))
  const base = (await git(copy, ['rev-parse', 'FETCH_HEAD'])).trim()
  await run('git', [...SAFE, ...(await who(repo)), 'merge', '--quiet', '--no-edit', 'FETCH_HEAD'], { cwd: copy, env: ENV, timeout: 60_000 })
  return { base, files: (await git(copy, ['diff', '--name-only', '--diff-filter=U'])).split('\n').filter(Boolean) }
}
export const keep = (copy: string, name: string) => git(copy, ['branch', '--force', name], false)
export const fileList = async (repo: string) => (await git(repo, ['ls-files', '-co', '--exclude-standard'])).split('\n').filter(Boolean)
