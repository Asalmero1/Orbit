import fs from 'node:fs'
import path from 'node:path'

/** Reads JSON, keeping a damaged file aside instead of losing it. */
export function readJson<T>(file: string, fallback: T): T {
  let text: string
  try { text = fs.readFileSync(file, 'utf8') } catch { return fallback }
  try { return JSON.parse(text) as T } catch { try { fs.renameSync(file, `${file}.damaged-${Date.now()}`) } catch { /* keep going */ } return fallback }
}

/** Writes through a temporary file, so a crash never leaves half a file. */
export function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1), { mode: 0o600 })
  fs.renameSync(tmp, file)
}
/** Deletes all that Orbit keeps in its own folder. The Orbit folder goes too when asked, and only when it is really Orbit's: it holds our file and is nobody's project. */
export function wipe(data: string, home = '') {
  // The running app holds the Singleton files to stay the only copy open. They are replaced at the next start.
  for (const f of fs.existsSync(data) ? fs.readdirSync(data) : []) if (!f.startsWith('Singleton')) try { fs.rmSync(path.join(data, f), { recursive: true, force: true }) } catch { /* in use: the next start replaces it */ }
  if (home && fs.existsSync(path.join(home, 'orbit.json')) && !fs.existsSync(path.join(home, '.git'))) try { fs.rmSync(home, { recursive: true, force: true }) } catch { /* it stays */ }
}
export const id = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
export const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
