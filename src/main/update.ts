// Looks on GitHub for a newer Orbit. Where the system can replace the app in place, it hands the download to the system's own updater.
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Update } from '../shared'
import { clip } from './store'

const REPO = 'https://github.com/Asalmero1/Orbit/'
export const RELEASES = `${REPO}releases`, FEED = 'https://api.github.com/repos/Asalmero1/Orbit/releases?per_page=20'
const parts = (v: string) => { const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v).trim()); return m && { n: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } }
export const isBeta = (v: string) => !!parts(v)?.pre.length
/** True when version `a` comes after `b`. A beta comes before the version it leads to, and beta.10 after beta.9. */
export function newer(a: string, b: string) {
  const x = parts(a), y = parts(b); if (!x || !y) return false
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i]
  if (!x.pre.length || !y.pre.length) return !x.pre.length && !!y.pre.length
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i]; if (p === undefined || q === undefined) return q === undefined; if (p === q) continue
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q); return pn && qn ? +p > +q : pn !== qn ? qn : p > q
  }
  return false
}
export interface Release { version: string; page: string; zip: string; notes: string }
/** The newest release above `now` in GitHub's list. Betas reach only people who are on a beta. Drafts and anything not from Orbit's own page are left out. */
export function choose(list: unknown, now: string): Release | null {
  let best: Release | null = null
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || r.draft || typeof r.tag_name !== 'string') continue
    const version = r.tag_name.replace(/^v/, ''); if (!parts(version) || ((r.prerelease || isBeta(version)) && !isBeta(now)) || !newer(version, best?.version || now)) continue
    const ours = (u: unknown) => (typeof u === 'string' && u.startsWith(REPO) ? u : ''), zip = (Array.isArray(r.assets) ? r.assets : []).find((a: any) => typeof a?.name === 'string' && /-mac\.zip$/.test(a.name) && a.state === 'uploaded')
    best = { version, page: ours(r.html_url) || RELEASES, zip: ours(zip?.browser_download_url), notes: clip(String(r.body || '').trim(), 1500) }
  }
  return best
}
/** The system's updater asks an address what to fetch. This answers it on this computer only, with the one file that was chosen. */
export async function serve(r: Release): Promise<{ url: string; close(): void }> {
  const s = http.createServer((_q, a) => { a.writeHead(200, { 'Content-Type': 'application/json' }); a.end(JSON.stringify({ url: r.zip, name: `Orbit ${r.version}`, notes: r.notes, pub_date: new Date().toISOString() })) })
  await new Promise<void>((ok, no) => { s.once('error', no); s.listen(0, '127.0.0.1', ok) })
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}/update`, close: () => s.close() }
}

/** What replaces the app: the system's updater in the real app, a stand-in under test. */
export interface Driver { start(feed: string): void; install(): void }
export class Updater {
  state: Update = { state: 'none', version: '', page: RELEASES, notes: '', can: false, note: '' }
  private found: Release | null = null; private feed: { close(): void } | null = null; private busy: Promise<void> | null = null
  constructor(private o: { version: string; latest(): Promise<unknown>; changed(): void; driver?: Driver }) {}
  private set(v: Partial<Update>) { this.state = { ...this.state, ...v }; this.o.changed() }
  /** Asks GitHub once. A download that is running or finished is left alone. */
  check(): Promise<void> { return (this.busy ||= this.ask().finally(() => { this.busy = null })) }
  private async ask() {
    if (this.state.state === 'loading' || this.state.state === 'ready') return
    const was = this.state; this.set({ state: 'checking', note: '' })
    let list: unknown; try { list = await this.o.latest() } catch { this.set(this.found ? { ...was, note: '' } : { state: 'none', note: 'Orbit could not reach GitHub to look for a newer version. Try again when you are online.' }); return }
    const r = choose(list, this.o.version); this.found = r
    this.set(r ? { state: 'found', version: r.version, page: r.page, notes: r.notes, can: !!(this.o.driver && r.zip), note: '' } : { state: 'none', version: '', page: RELEASES, notes: '', can: false, note: '' })
  }
  /** Starts the download. The system's updater fetches the file, checks that it is signed by the same developer, and keeps it until the restart. */
  async load() {
    const r = this.found; if (!r || this.state.state !== 'found' || !this.state.can || !this.o.driver) return
    this.set({ state: 'loading', note: '' })
    try { this.feed?.close(); const f = await serve(r); this.feed = f; this.o.driver.start(f.url) } catch (e: any) { this.failed(String(e?.message || e)) }
  }
  loaded() { if (this.state.state !== 'loading') return; this.feed?.close(); this.feed = null; this.set({ state: 'ready', note: '' }) }
  failed(why: string) { if (this.state.state !== 'loading') return; this.feed?.close(); this.feed = null; this.set({ state: 'failed', can: false, note: `The update could not be downloaded here. ${clip(why.replace(/\s+/g, ' ').trim(), 200)}` }) }
  install() { if (this.state.state !== 'ready' || !this.o.driver) return; this.set({ note: 'Restarting…' }); this.o.driver.install() }
  stop() { this.feed?.close(); this.feed = null }
}
