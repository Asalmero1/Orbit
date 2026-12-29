// What an agent may do without asking: the regular permissions of its sector, and the bypass mode.
import type { PermitId } from '../shared'
import type { ApprovalRequest } from './engines/types'
import { inside, isSecret } from './risk'

/** Codex wraps what it runs in a shell. What counts is the command inside. */
export const unwrap = (cmd: string) => { const m = cmd.trim().match(/^(?:\/\S*\/)?(?:ba|z)?sh\s+-l?c\s+([\s\S]+)$/); if (!m) return cmd.trim(); const t = m[1].trim(), q = t[0]; return (q === "'" || q === '"') && t.endsWith(q) && t.length > 1 ? (q === "'" ? t.slice(1, -1).replaceAll(`'\\''`, "'").replaceAll(`'"'"'`, "'") : t.slice(1, -1).replace(/\\(["\\$`])/g, '$1')) : t }

/** Splits a line into its single commands. Null when it builds commands while it runs, which nobody can judge beforehand. */
export function split(cmd: string): { text: string; writes: boolean }[] | null {
  const out: { text: string; writes: boolean }[] = []; let text = '', writes = false, q = ''
  const next = () => { if (text.trim()) out.push({ text: text.trim(), writes }); text = ''; writes = false }
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i], two = cmd.slice(i, i + 2)
    if (q !== "'" && (c === '`' || two === '$(')) return null
    if (!q && (two === '<(' || two === '>(' || two === '<<')) return null
    if (c === '\\' && q !== "'") { text += two; i++; continue }
    if (q) { if (c === q) q = ''; text += c; continue }
    if (c === "'" || c === '"') { q = c; text += c; continue }
    const free = cmd.slice(i).match(/^(?:[12&]?>>?\s*\/dev\/null(?![\w/])|[12]?>&[12](?!\d))/); if (free) { i += free[0].length - 1; text += ' '; continue }
    if (c === '>') { writes = true; text += c; continue }
    if (c === ';' || c === '|' || c === '&' || c === '\n') { next(); continue }
    text += c
  }
  if (q) return null
  next(); return out
}

const KINDS: [PermitId, RegExp][] = [
  ['look', /^(?:ls|cat|head|tail|wc|pwd|cd|echo|printf|true|test|\[|which|type|file|stat|du|df|date|tree|diff|cmp|sort|uniq|cut|tr|nl|column|basename|dirname|realpath|jq|plutil\s+-(?:p|lint)|sw_vers|uname|sleep)(?:\s|$)/],
  ['look', /^(?:e?grep|rg|ag|fd)(?:\s|$)(?!(?:.*\s)?(?:--pre|-x|-X|--exec\S*)[\s=])/],
  ['look', /^find\s(?!.*\s-(?:exec|execdir|ok|okdir|delete|fprint\w*|fls)\b)/],
  ['look', /^sed\s+-n\s+(?:'[\d,$]+p'|"[\d,$]+p"|[\d,$]+p)(?:\s|$)(?!.*(?:-i|--in-place))/],
  ['look', /^(?:git|swift|xcodebuild|xcrun|node|npm|pnpm|yarn|bun|python3?|cargo|go|ruby|pod)\s+(?:--version|-v|-version|version)$/],
  ['look', /^xcodebuild\s+(?:.*\s)?-(?:list|showsdks|showBuildSettings|showdestinations)\b/],
  ['look', /^git\s+(?:-C\s+\S+\s+)?(?:--no-pager\s+)?(?:status|diff|log|show|rev-parse|ls-files|ls-tree|blame|describe|shortlog|cat-file|merge-base|branch(?:\s+(?:-a|-v+|--list|--show-current))*$)(?:\s|$)/],
  ['look', /^git\s+(?:-C\s+\S+\s+)?(?:--no-pager\s+)?grep\s(?!.*\s(?:-O|--open-files))/],
  ['build', /^(?:xcodebuild|make|gmake|ninja|cmake|ctest|tsc|jest|vitest|mocha|eslint|prettier|swiftlint|swiftformat|pytest|mypy|ruff|tox|gradle|\.\/gradlew|mvn|\.\/mvnw|xcbeautify|xcpretty|rspec|rubocop)(?:\s|$)/],
  ['build', /^swift\s+(?:build|test|run|format)\b/],
  ['build', /^xcrun\s+(?:swift|swiftc|xcresulttool|swift-format)\b/],
  ['build', /^swiftc\s/],
  ['build', /^cargo\s+(?:build|check|test|clippy|fmt|run|bench)\b/],
  ['build', /^go\s+(?:build|test|vet|fmt|run)\b/],
  ['build', /^dotnet\s+(?:build|test|run)\b/],
  ['build', /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+[\w:.-]+|test|t|build|lint|start|typecheck)(?:\s|$)/],
  ['build', /^(?:npx|pnpm\s+exec|bunx)\s+(?:--no-install\s+)?(?:tsc|jest|vitest|eslint|prettier|mocha|playwright\s+test)(?:\s|$)/],
  ['build', /^node\s+--test\b/],
  ['build', /^python3?\s+-m\s+(?:pytest|unittest|mypy|ruff|compileall)\b/],
  ['files', /^(?:mkdir|touch|cp|mv|ln|rm|rmdir|tee|chmod|patch|sed|unzip|zip|tar|gzip|gunzip)(?:\s|$)/],
  ['git', /^git\s+(?:-C\s+\S+\s+)?(?:add|commit|checkout|switch|restore|stash|merge|cherry-pick|revert|reset|clean|rm|mv|tag|branch|apply|rebase)(?:\s|$)(?!(?:.*\s)?(?:-x\s|--exec))/],
  ['install', /^(?:npm|pnpm|yarn|bun)(?:\s+(?:i|install|ci|add|remove|uninstall|update|upgrade|dedupe)(?:\s|$)|$)/],
  ['install', /^(?:npx|bunx|pnpm\s+dlx)\s/],
  ['install', /^pod\s+(?:install|update|repo\s+update)\b/],
  ['install', /^(?:pip3?|python3?\s+-m\s+pip|uv(?:\s+pip)?|poetry|bundle|gem|brew|mint|carthage)\s+(?:install|sync|add|update|upgrade|bootstrap|lock|uninstall|remove)\b/],
  ['install', /^swift\s+package\s+(?:resolve|update|show-dependencies|describe|dump-package)\b/],
  ['install', /^(?:cargo\s+(?:add|fetch|update)|go\s+(?:get|mod\s+\w+))\b/],
  ['web', /^(?:curl|wget)\s/],
  ['scripts', /^(?:node|deno|python3?|ruby|perl|php|awk|swift|(?:ba|z)?sh)\s+\S/],
  ['scripts', /^\.\/[\w./-]+(?:\s|$)/],
  ['apps', /^xcrun\s+(?:simctl|devicectl)\b/],
  ['apps', /^open\s/],
  ['apps', /^(?:killall|pkill)\s+(?:-\w+\s+)*['"]?Simulator/]
]
// Some settings before a command change which program runs, so those are not looked past.
const LEAD = /^(?:(?!\w*(?:PATH|OPTIONS|COMMAND|PRELOAD|INSERT|EDITOR|PAGER|SHELL|HOME)\w*=)[A-Za-z_]\w*=(?:"[^"$]*"|'[^']*'|[^\s"'$]*)\s+|(?:time|command)\s+)+/
const paths = (cmd: string) => (cmd.match(/(?:^|[\s='":>])(~|\/[^\s'";|&)]*)/g) || []).map((m) => m.replace(/^[\s='":>]+/, ''))
/** Whether a command names a place outside the copy. Temporary folders and the system's own programs do not count. */
export const leaves = (cmd: string, cwd: string) => {
  const c = cmd.replaceAll(cwd, '.').replace(/https?:\/\/[^\s'"]*/g, '')
  return /(?:^|[\s/'"=>])\.\.(?:\/|[\s'"]|$)/.test(c) || /\$\{?(?:HOME|OLDPWD)\b/.test(c) || paths(c).some((p) => p.startsWith('~') || (!inside(cwd, p) && !/^\/(?:usr|bin|opt\/homebrew|dev\/null|tmp|private\/tmp)(?:\/|$)/.test(p)))
}

/** Steps that could carry code of a local only project away. */
export const exposes = (r: ApprovalRequest) => /^(?:net:|permissions:|tool:Web)/.test(r.key) || (r.kind === 'command' && /\b(?:curl|wget|ssh|scp|sftp|rsync|nc|ftp)\s|https?:\/\//.test(r.code || ''))

/** The regular permissions a step needs. Null when none of them covers it. */
export function needs(r: ApprovalRequest, cwd: string): PermitId[] | null {
  if ((r.paths || []).some((f) => !inside(cwd, f) || isSecret(f))) return null
  if (/^net:|^tool:Web(?:Fetch|Search)$/.test(r.key)) return ['web']
  if (/^delete:/.test(r.key)) return ['files']
  if (/^mcp:|^tool:mcp__/.test(r.key)) return ['tools']
  if (/^tool:(?:Read|Glob|Grep|LS|Agent|Task\w*|BashOutput|KillShell)$/.test(r.key)) return ['look']
  if (r.kind !== 'command') return null
  const cmd = unwrap(r.code || ''), all = split(cmd); if (!all?.length || leaves(cmd, cwd) || cmd.split(/[\s'"=:]+/).some(isSecret)) return null
  const out = new Set<PermitId>()
  for (const s of all) { const t = s.text.replace(LEAD, ''), k = KINDS.find(([, re]) => re.test(t)); if (!k) return null; out.add(k[0]); if (s.writes) out.add('files') }
  return [...out]
}

/** Why a step asks even in bypass mode, or nothing. These reach past the project and cannot be taken back. Patterns are a safety net, not a sandbox. */
export function grave(r: ApprovalRequest, cwd: string): string {
  if ((r.paths || []).some((f) => !inside(cwd, f) && isSecret(f))) return 'This file is outside the project and can hold secrets.'
  if (r.kind !== 'command') return ''
  const c = unwrap(r.code || ''), start = '(?:^|[\\s;|&(])', has = (re: string) => new RegExp(start + re).test(c)
  if (has('(?:sudo|doas)\\s')) return 'This runs as the administrator of this computer.'
  if (/\bmkfs|\bdiskutil\s+(?!list|info)|\bdd\s[^|;]*of=\/dev\//.test(c) || has('(?:shutdown|reboot|halt|csrutil|tccutil|launchctl)\\b')) return 'This changes the computer itself.'
  if (has('security\\s+(?!list-keychains|find-identity)\\w') || /(?:~|\$\{?HOME\}?|\/(?:Users|home)\/[^/\s]+)\/(?:\.(?:ssh|aws|gnupg|netrc|npmrc|config\/gh|codex|claude)\b|Library\/Keychains)/.test(c)) return 'This reaches your passwords or keys.'
  if (/(?:curl|wget)\b[^;\n]*\|\s*(?:(?:ba|z)?sh|python3?|node|ruby|perl)\b/.test(c)) return 'This runs a program straight from the internet.'
  if ((has('(?:\\/bin\\/)?(?:rm|rmdir|unlink|shred|srm)\\s') || /\s-delete\b/.test(c)) && (leaves(c, cwd) || /\$[\w{(]|`/.test(c) || /(?:^|[;&|]\s*)cd\s*(?:$|[;&|])/.test(c))) return 'This can delete things outside its copy of the project.'
  if ((c.match(/>>?\s*['"]?(?:~|\$\{?HOME|\/)[^\s'"]*/g) || []).some((m) => leaves(m, cwd))) return 'This writes to a file outside its copy of the project.'
  return ''
}
