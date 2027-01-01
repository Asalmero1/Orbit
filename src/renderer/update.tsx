// The button in the header when a newer Orbit exists, and what it opens.
import type { Snapshot, Update } from '../shared'
import { Btn, Modal, type Act } from './ui'

export const updateLabel = (u: Update) => (u.state === 'ready' ? 'Restart to update' : u.state === 'loading' ? 'Downloading update…' : 'New version available')
export function UpdateBox({ s, act, close }: { s: Snapshot; act: Act; close(): void }) {
  const u = s.update, known = !!u.version, asking = u.state === 'checking' && !known, page = <Btn big main={!u.can && u.state !== 'ready' && u.state !== 'loading'} onClick={() => act('updatePage')}>{u.can || u.state === 'ready' || u.state === 'loading' ? 'What is new' : 'Open the download page'}</Btn>
  const title = asking ? 'Looking for a newer version' : !known ? 'Orbit is up to date' : u.state === 'ready' ? `Orbit ${u.version} is ready` : `Orbit ${u.version} is available`
  const text = asking ? 'Asking GitHub…' : !known ? u.note || `You have the newest version, ${s.version}.`
    : u.state === 'ready' ? u.note || 'Restart Orbit to finish. Agents that are still working stop when it restarts, and their work so far is kept.'
    : u.state === 'loading' ? 'Downloading… You can close this and keep working. The button at the top says when it is ready.'
    : u.state === 'failed' ? `${u.note} Download it from the releases page and install it over this one.`
    : `You have ${s.version}. ${u.can ? 'Orbit can download it and replace itself.' : 'Download it from the releases page and install it over this one.'} Your agents, sectors and settings stay as they are.`
  return <Modal title={title} close={close}><p class="soft" style={{ margin: '10px 0 20px' }} role="status">{text}</p><div class="row" style={{ flexWrap: 'wrap' }}>
    {u.state === 'found' && u.can && <Btn main big onClick={() => act('loadUpdate')}>Update now</Btn>}
    {u.state === 'ready' && <Btn main big disabled={!!u.note} onClick={() => act('installUpdate')}>Restart and update</Btn>}
    {known && page}<Btn big onClick={close}>{known ? 'Later' : 'Close'}</Btn></div></Modal>
}
