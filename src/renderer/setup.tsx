import { useEffect } from 'preact/hooks'
import { older, type Need } from '../shared'
import { Btn, type Ctx } from './ui'

const GROUPS: [Need['group'], string, string][] = [['base', 'The groundwork', 'What everything else stands on.'], ['engine', 'Agent engines', 'The tools your agents run on. You need at least one, and only the ones you use. You sign in to each under Engines.'], ['extra', 'Extras', 'Optional. Each one turns on one feature.']]
const names = (l: Need[]) => (l.length > 1 ? `${l.slice(0, -1).map((n) => n.name).join(', ')} and ${l.at(-1)!.name}` : l[0]?.name || '')

/** What Orbit uses on this computer. Shown once at the first start, and always under Settings. */
export function Requirements({ s, act, go, confirm, first }: Ctx & { first: boolean }) {
  useEffect(() => { act('setupCheck') }, [])
  const list = s.needs, open = list.filter((n) => !n.busy), inst = open.filter((n) => n.can === 'install'), upd = open.filter((n) => n.can === 'update'), busy = list.some((n) => n.busy)
  const git = list.find((n) => n.id === 'git')?.installed, engine = list.some((n) => n.group === 'engine' && n.installed), todo = inst.length + upd.length
  const sum = !list.length ? 'Looking at this computer…' : !git ? 'Git is missing. Orbit cannot work without it.' : !engine ? 'No agent engine is installed yet. Install at least one.' : busy ? 'Working on it. You can leave this page; it continues.' : todo ? `${todo === 1 ? 'One thing' : `${todo} things`} can be installed or updated with one click. All of them are optional.` : 'Everything Orbit can set up is here.'
  const all = () => confirm({ title: 'Set up everything?', text: `${[inst.length ? `Orbit installs ${names(inst)}` : '', upd.length ? `${inst.length ? 'and updates' : 'Orbit updates'} ${names(upd)}` : ''].filter(Boolean).join(' ')} on this computer, one after another. Each comes from its maker, through Homebrew or npm where they are used. This can take a few minutes.`, yes: 'Set up', act: () => act('setupAll') })
  return <>
    {first && <div class="glass" style={{ padding: '18px 22px', borderRadius: 18, marginBottom: 18 }}><div class="row" style={{ gap: 18 }}><div class="grow"><div style={{ fontSize: 19, fontWeight: 500 }}>Before you start</div><div class="soft" style={{ fontSize: 15, marginTop: 4 }}>This is what Orbit uses on this computer. What is already here is marked ready; the rest installs with one click. You can come back any time: Settings, Requirements.</div></div><Btn main big onClick={async () => { await act('saveSettings', { seen: true }); go('orbit') }}>Continue to Orbit</Btn></div></div>}
    <div class="row" style={{ gap: 14, marginBottom: 4 }}><div class="grow"><div style={{ fontSize: 17, fontWeight: 500 }}>{list.filter((n) => n.installed).length} of {list.length} ready</div><div class="dim small" role="status">{sum}</div></div><Btn disabled={s.surveying} onClick={() => act('setupCheck', true)}>{s.surveying ? 'Checking…' : 'Check again'}</Btn><Btn main disabled={!todo} onClick={all}>Set up everything</Btn></div>
    {GROUPS.map(([g, title, about]) => { const l = list.filter((n) => n.group === g); return l.length > 0 && <section key={g}><h3 style={{ marginBottom: 2 }}>{title}</h3><p class="dim small" style={{ marginBottom: 6 }}>{about}</p>
      {l.map((n) => { const behind = n.installed && !!n.newest && !!n.version && older(n.version, n.newest), state = n.busy || (!n.installed ? 'Not installed' : n.can === 'update' ? `Version ${n.newest} is out` : behind && !n.note ? `Version ${n.newest} is out` : n.newest && n.version ? 'Ready, newest version' : 'Ready')
        return <div class="item" key={n.id}><div class="row" style={{ gap: 16 }}><span class={`dot${n.installed ? ' on' : ''}`} /><div class="grow"><div style={{ fontSize: 17, fontWeight: 500 }}>{n.name}{n.must && <span class="dim small" style={{ fontWeight: 400 }}> · required</span>}</div><div class="dim small">{n.why}</div>{n.installed && n.path && <div class="mono dim" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{n.path}{n.version && `, version ${n.version}`}</div>}</div>
          <span class="soft" style={{ fontSize: 15, textAlign: 'right' }}>{state}</span>
          {!n.busy && n.can === 'install' && <Btn main aria-label={`${n.failed ? 'Try again to install' : 'Install'} ${n.name}`} onClick={() => act('setupDo', n.id)}>{n.failed ? 'Try again' : n.id === 'model' ? 'Get it' : 'Install'}</Btn>}
          {!n.busy && n.can === 'update' && <Btn main aria-label={`Update ${n.name}`} onClick={() => act('setupDo', n.id)}>{n.failed ? 'Try again' : 'Update'}</Btn>}
          {!n.busy && n.can === 'page' && <Btn aria-label={`How to install ${n.name}`} onClick={() => act('setupDo', n.id)}>How to install</Btn>}</div>
          <div style={{ paddingLeft: 26 }}>{n.failed && <ul class="cautions"><li>{n.failed}</li></ul>}{n.note && <p class="dim small" style={{ margin: '8px 0 0' }}>{n.note}</p>}{!n.note && !n.busy && behind && n.can !== 'update' && <p class="dim small" style={{ margin: '8px 0 0' }}>Orbit cannot tell how it was installed. Update it the way you installed it.</p>}
            {(n.busy || n.failed) && n.log && <pre style={{ maxHeight: 170, fontSize: 12.5 }}>{n.log}</pre>}{n.fix && <div class="row" style={{ gap: 12, marginTop: 10 }}><span class="mono grow" style={{ overflowWrap: 'anywhere' }}>{n.fix}</span><Btn aria-label={`Fix it in my terminal, for ${n.name}`} onClick={() => act('setupFix', n.id)}>Fix it in my terminal</Btn></div>}</div></div> })}</section> })}
  </>
}
