import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('orbit', {
  call: (name: string, ...args: unknown[]) => ipcRenderer.invoke('call', name, args),
  on: (f: (p: unknown) => void) => { ipcRenderer.on('push', (_e, p) => f(p)) }
})
