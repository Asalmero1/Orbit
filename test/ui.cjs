// Drives the real app in an invisible window. Usage: electron --no-sandbox test/ui.cjs <scenario> <folder for pictures>
const { app, BrowserWindow } = require('electron'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { execFileSync } = require('node:child_process')
const root = path.join(__dirname, '..'), [name, shots] = process.argv.slice(-2), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-ui-'))
Object.assign(process.env, { ORBIT_OFFSCREEN: '1', ORBIT_DATA: path.join(tmp, 'data') })
if (process.env.UI_REAL !== '1') Object.assign(process.env, { ORBIT_PLAIN_PATH: '1', PATH: `${path.join(__dirname, 'fake')}:${process.env.PATH}` })
fs.mkdirSync(shots, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), work = path.join(tmp, 'Shop'), repo = path.join(work, 'Storefront'), other = path.join(work, 'Backend'), at = (cwd) => (...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }), g = at(repo)
for (const d of [repo, other]) { const h = (fs.mkdirSync(d, { recursive: true }), at(d)); h('init', '-q', '-b', 'main'); h('config', 'user.name', 'Test'); h('config', 'user.email', 't@example.com'); fs.writeFileSync(path.join(d, 'README.md'), `# ${path.basename(d)}\n`); h('add', '-A'); h('commit', '-qm', 'first') }
if (!['welcome'].includes(name)) { fs.mkdirSync(process.env.ORBIT_DATA, { recursive: true }); fs.writeFileSync(path.join(process.env.ORBIT_DATA, 'settings.json'), JSON.stringify({ settings: { direct: false, seen: name !== 'setup', ...JSON.parse(process.env.UI_SETTINGS || '{}') }, recent: [{ path: repo, name: 'Storefront' }, { path: work, name: 'Shop' }, ...(name === 'plain' ? [{ path: path.join(tmp, 'Recipes'), name: 'Recipes' }] : [])] })) }
process.env.ORBIT_HOME = path.join(tmp, 'home')
// The releases GitHub would list: a draft, an older one, one without the file for updates, and the one to find.
const rel = (v, more = {}) => ({ tag_name: 'v' + v, prerelease: /-/.test(v), draft: false, html_url: `https://github.com/Asalmero1/Orbit/releases/tag/v${v}`, body: 'Notes of ' + v, assets: [{ name: `Orbit-${v}-mac.zip`, state: 'uploaded', browser_download_url: `https://github.com/Asalmero1/Orbit/releases/download/v${v}/Orbit-${v}-mac.zip` }], ...more })
if (name === 'update') Object.assign(process.env, { ORBIT_VERSION: '0.7.0-beta.2', ORBIT_RELEASES: JSON.stringify([rel('0.9.0', { draft: true }), rel('0.7.0-beta.1'), rel('0.7.0-beta.3'), rel('0.7.0-beta.2')]) })
if (name === 'setup') process.env.ORBIT_NEWEST = JSON.stringify({ claude: '2.2.0', codex: '9.9.9' })
const errors = []
app.on('browser-window-created', (_e, win) => {
  const w = win.webContents; w.setFrameRate(30); w.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') errors.push(e.message) }); w.on('render-process-gone', (_e, d) => errors.push('gone ' + d.reason))
  const js = (c) => w.executeJavaScript(c), T = {
    tmp, repo, work, other, g, wait, js, w, win, errors, call: (n, ...a) => js(`window.orbit.call(${JSON.stringify(n)},...${JSON.stringify(a)})`), state: async () => (await js('window.orbit.call("snapshot")')).value,
    click: (t, nth = 0) => js(`(()=>{const v=(e)=>{const r=e.getBoundingClientRect();return r.width&&getComputedStyle(e).visibility!=='hidden'&&!e.disabled};const all=[...document.querySelectorAll('button,summary')].filter(v),n=(e)=>(e.getAttribute('aria-label')||e.textContent).trim();const x=${JSON.stringify(t)};const m=all.filter(e=>n(e)===x);const l=m.length?m:all.filter(e=>n(e).startsWith(x));const e=l[${nth}];if(!e)throw new Error('no button '+x+' in: '+all.map(n).join(' | '));e.click()})()`),
    // A real press of the mouse: unlike click, it fails when something lies over the button or lets the press through.
    press: async (t) => { const p = await js(`(()=>{const e=[...document.querySelectorAll('button')].find(e=>(e.getAttribute('aria-label')||e.textContent).trim()===${JSON.stringify(t)});if(!e)throw new Error('no button ${t}');const r=e.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`); w.sendInputEvent({ type: 'mouseMove', ...p }); for (const type of ['mouseDown', 'mouseUp']) w.sendInputEvent({ type, ...p, button: 'left', clickCount: 1 }); await wait(200) },
    type: (label, text) => js(`(()=>{const e=[...document.querySelectorAll('input,textarea')].find(x=>(x.getAttribute('aria-label')||x.closest('label')?.innerText||'').startsWith(${JSON.stringify(label)}));if(!e)throw new Error('no field ${label}');const s=Object.getOwnPropertyDescriptor(e.constructor.prototype,'value').set;s.call(e,${JSON.stringify(text)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`),
    enter: (label) => js(`document.querySelector('[aria-label^=${JSON.stringify(label)}]').form.requestSubmit()`),
    text: () => js('document.body.innerText'), until: async (t, ms = 15000) => { const end = Date.now() + ms; while (!(await js('document.body.innerText')).includes(t)) { if (Date.now() > end) throw new Error('never saw: ' + t + '\n' + (await js('document.body.innerText'))); await wait(80) } },
    shot: async (n) => { const i = await w.capturePage(); fs.writeFileSync(path.join(shots, n + '.png'), i.toPNG()) }
  }
  w.once('did-finish-load', async () => { let bad = ''; try { await wait(700); await require('./scenes.cjs')[name](T) } catch (e) { bad = e.stack; await T.shot('failed-' + name).catch(() => {}) } console.log(`${name}: ${bad ? 'FAILED ' + bad : 'passed'}${errors.length ? '\n  page errors: ' + [...new Set(errors)].join('\n  ') : ''}`); process.exitCode = bad || errors.length ? 1 : 0; const c = process.exitCode; app.removeAllListeners('before-quit'); setTimeout(() => { fs.rmSync(tmp, { recursive: true, force: true }); app.exit(c) }, 300) })
})
require(path.join(root, 'dist/main.cjs'))
