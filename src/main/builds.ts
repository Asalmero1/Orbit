// Finds how a project is built, and turns a long build log into the few lines a model needs.
import fs from 'node:fs'
import path from 'node:path'
import { clip } from './store'

const read = (f: string) => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
const list = (d: string) => { try { return fs.readdirSync(d).sort() } catch { return [] } }
const quote = (s: string) => (/^[\w./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

/** Build files go to a folder beside the agent's copy, so they never show up as changes. Orbit sets ORBIT_BUILD. */
export const SWIFT = 'swift build --scratch-path "$ORBIT_BUILD"'

interface Found { flag: string; scheme: string; platform: string }
function xcode(root: string, sub: string): Found | null {
  const dir = path.join(root, sub), all = list(dir), projects = all.filter((x) => x.endsWith('.xcodeproj')), folder = path.basename(root).toLowerCase()
  const refs = (w: string) => (read(path.join(dir, w, 'contents.xcworkspacedata')).match(/<FileRef/g) || []).length
  // A workspace matters when it joins several things, such as an app and its pods. One that only wraps the project adds nothing.
  const space = all.filter((x) => x.endsWith('.xcworkspace')).find((w) => refs(w) > 1)
  let best: (Found & { score: number }) | null = null
  for (const project of projects) {
    const name = project.slice(0, -10), pbx = read(path.join(dir, project, 'project.pbxproj')), schemes: { name: string; score: number }[] = []
    for (const at of [project, ...(space ? [space] : [])]) for (const f of list(path.join(dir, at, 'xcshareddata/xcschemes'))) {
      if (!f.endsWith('.xcscheme')) continue
      const x = read(path.join(dir, at, 'xcshareddata/xcschemes', f)), s = f.slice(0, -9)
      if (/BuildableName = "[^"]+\.app"/.test(x)) schemes.push({ name: s, score: (s === name ? 4 : 0) + (/<LaunchAction[^>]*buildConfiguration = "Debug"/.test(x) ? 2 : 0) })
    }
    // With no shared scheme, Xcode makes one for each target, with the target's name.
    if (!schemes.length) for (const m of pbx.matchAll(/isa = PBXNativeTarget;[\s\S]*?\n\t\t\};/g)) if (/product-type\.application"/.test(m[0])) { const n = m[0].match(/\n\t\t\tname = "?([^";\n]+)"?;/)?.[1]; if (n) schemes.push({ name: n, score: n === name ? 4 : 0 }) }
    schemes.sort((a, b) => b.score - a.score); const s = schemes[0]; if (!s) continue
    const has = (re: RegExp) => re.test(pbx), platform = has(/iphoneos|iphonesimulator/) ? 'iOS Simulator' : has(/SDKROOT = macosx|SUPPORTED_PLATFORMS = "?macosx/) ? 'macOS' : has(/xros/) ? 'visionOS Simulator' : has(/appletvos/) ? 'tvOS Simulator' : has(/watchos/) ? 'watchOS Simulator' : 'iOS Simulator'
    const score = s.score + (name.toLowerCase() === folder ? 8 : 0), file = path.posix.join(sub, space || project)
    if (!best || score > best.score) best = { flag: `${space ? '-workspace' : '-project'} ${quote(file)}`, scheme: s.name, platform, score }
  }
  return best
}

/** The command that shows whether a change compiles, or nothing when Orbit cannot tell. */
export function suggestCheck(root: string, os: string = process.platform): string {
  const has = (f: string) => fs.existsSync(path.join(root, f))
  if (os === 'darwin') {
    const dirs = ['', ...list(root).filter((d) => !d.startsWith('.') && !/^(Pods|Carthage|node_modules|build|DerivedData)$/.test(d) && !/\.(xcodeproj|xcworkspace)$/.test(d) && fs.statSync(path.join(root, d), { throwIfNoEntry: false })?.isDirectory())]
    for (const d of dirs) { const x = xcode(root, d); if (x) return `xcodebuild ${x.flag} -scheme ${quote(x.scheme)} -destination 'generic/platform=${x.platform}' -derivedDataPath "$ORBIT_BUILD" -quiet build CODE_SIGNING_ALLOWED=NO`; if (!d && has('Package.swift')) break }
  }
  if (has('Package.swift')) return SWIFT
  if (has('Cargo.toml')) return 'cargo check'
  if (has('go.mod')) return 'go build ./...'
  return ''
}

export interface BuildError { file: string; line: number; text: string }
/** The compiler's errors, once each, with file names as the agent knows them. */
export function buildErrors(out: string, copy: string): BuildError[] {
  const seen = new Set<string>(), list: BuildError[] = [], roots = [copy]; try { roots.push(fs.realpathSync(copy)) } catch { /* as given */ }
  const add = (file: string, line: number, text: string) => { const k = `${file}:${line}:${text}`; if (!seen.has(k)) { seen.add(k); list.push({ file, line, text }) } }
  for (const l of out.replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
    const m = l.match(/^(.+?):(\d+):(?:\d+:)? (?:fatal )?error: (.+)$/)
    if (m) { const root = roots.find((r) => m[1].startsWith(r + '/')); add(root ? m[1].slice(root.length + 1) : m[1], +m[2], m[3].trim()); continue }
    const n = l.match(/^(?:xcodebuild: |ld: |clang: )?(?:fatal )?error: (.+)$/) || l.match(/^(Undefined symbols? .+|ld: symbol.+|duplicate symbol .+)$/)
    if (n && !/^(fatalError|emit-module command failed|.*command failed with exit code)/i.test(n[1])) add('', 0, n[1].trim())
  }
  return list
}
/** What the model reads: each error with the line it is about. */
export function errorText(errors: BuildError[], copy: string, max = 12): string {
  const top = errors.slice(0, max).map((e) => {
    if (!e.file) return `- ${clip(e.text, 400)}`
    const src = path.isAbsolute(e.file) || e.file.split('/').includes('..') ? '' : read(path.join(copy, e.file)).split('\n')[e.line - 1]?.trim()
    return `- ${e.file}, line ${e.line}: ${clip(e.text, 400)}${src ? `\n    ${clip(src, 200)}` : ''}`
  })
  return top.join('\n') + (errors.length > max ? `\n\nand ${errors.length - max} more, which may go away once these are fixed.` : '')
}
/** The code around the first errors as it is now, so the agent can edit it without looking for it again. */
export function errorCode(errors: BuildError[], copy: string): string {
  const spots: { file: string; from: number; to: number }[] = []
  for (const e of errors) {
    if (!e.file || path.isAbsolute(e.file) || e.file.split('/').includes('..')) continue
    const from = Math.max(1, e.line - 8), to = e.line + 10, near = spots.find((x) => x.file === e.file && from <= x.to + 1 && to >= x.from - 1)
    if (near) { near.from = Math.min(near.from, from); near.to = Math.max(near.to, to) } else if (spots.length < 4) spots.push({ file: e.file, from, to })
  }
  return clip(spots.map((x) => { const l = read(path.join(copy, x.file)).split('\n'); return `${x.file}, lines ${x.from} to ${Math.min(x.to, l.length)}, exactly as they are now:\n${l.slice(x.from - 1, x.to).join('\n')}` }).join('\n\n'), 7000)
}
