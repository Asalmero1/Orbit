import path from 'node:path'

const NEVER = [/\bgit\b(?![^|;&\n]*\bstash\s+push\b)[^|;&\n]*\s['\x22]?push\b/, /\bgit\b[^|;&\n]*\bsend-pack\b/, /\b(?:npm|pnpm|yarn|bun|cargo|gem|poetry|twine)\s+publish\b/, /\bpod\s+trunk\s+push\b/, /\bgh\s+(?:pr|release|repo|issue|api)\b/]
const RISKY = [/\brm\s/, /\bsudo\b/, /\bdd\s+if=/, /\bmkfs/, /\b(?:shutdown|reboot|killall|pkill|launchctl|systemctl)\b/, /\bkill\s/, /\bchmod\s+-R\b/, /\bchown\b/, /(?:curl|wget)\b[^|;]*\|\s*(?:sh|bash|zsh|python)/, /\bgit\s+(?:reset|clean|checkout|rebase|remote|config)\b/, /\bfind\b.*-delete\b/, /\b(?:curl|wget|scp|rsync|ssh|nc)\b/, /\b(?:osascript|open|security|defaults)\s/, />\s*\/(?!dev\/null)/, /\$\(|`/, /\beval\b/]

/** Things agents never do, whatever they were allowed. */
export const forbidden = (cmd: string) => NEVER.some((r) => r.test(cmd))
/** Things that ask even when an agent works alone. A pattern list is a safety net, not a sandbox. */
export function risky(cmd: string, cwd: string) {
  if (RISKY.some((r) => r.test(cmd))) return true
  return (cmd.match(/(?:^|[\s='"])(~|\.\.|\/[^\s'"]*)/g) || []).some((m) => { const p = m.replace(/^[\s='"]+/, ''); return p.startsWith('~') || p === '..' || (p !== '/dev/null' && !inside(cwd, p) && !/^\/(?:usr|bin|opt\/homebrew)\//.test(p)) }) || /(?:^|[\s/'"])\.\.\//.test(cmd)
}
export function inside(root: string, file: string) { const r = path.relative(root, path.resolve(root, file)); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)) }
export const isSecret = (file: string) => /(^|\/)(\.env(\.(?!example|sample|template).*)?|.*\.(pem|p12|key|mobileprovision|keystore)|id_(rsa|ed25519|ecdsa)|\.netrc|\.npmrc|credentials(\.json)?)$/i.test(file)
export const isGitInternal = (file: string) => file.split(/[\\/]/).includes('.git')

/** What a person should know before taking a change, read from the names of its files. */
export function flagsOf(files: { name: string; added: number; removed: number; gone?: boolean }[]): string[] {
  const n = (re: RegExp) => files.filter((f) => re.test(f.name)).length, out: string[] = [], gone = files.filter((f) => f.gone).length, lines = files.reduce((t, f) => t + f.added + f.removed, 0)
  if (gone) out.push(`Deletes ${gone} file${gone > 1 ? 's' : ''}`)
  if (n(/\.pbxproj$|\.xcworkspace\//)) out.push('Changes the Xcode project file')
  if (n(/(^|\/)(Package\.(swift|resolved)|package(-lock)?\.json|Podfile(\.lock)?|Cargo\.(toml|lock)|go\.(mod|sum)|requirements[^/]*\.txt|Gemfile(\.lock)?|pyproject\.toml)$/)) out.push('Changes dependencies')
  if (n(/(^|\/)(\.github\/|\.gitlab-ci|Dockerfile|docker-compose|fastlane\/)|\.(xcconfig|entitlements)$|(^|\/)Info\.plist$/)) out.push('Changes build, signing or CI settings')
  if (n(/(^|\/)migrations?\//i)) out.push('Changes database migrations')
  if (files.some((f) => isSecret(f.name))) out.push('Touches a file that can hold secrets')
  if (lines > 400) out.push(`Large: ${lines} changed lines`)
  return out
}
