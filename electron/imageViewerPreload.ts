import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('imageViewer', {
  onOpen: (cb: (payload: { filePath: string; name?: string }) => void) => {
    ipcRenderer.on('image-viewer:open', (_e, payload) => {
      cb(payload)
    })
  },
  copy: (filePath: string): Promise<boolean> =>
    ipcRenderer.invoke('image-viewer:copy', filePath).then((r) => !!r?.ok),
  close: () => ipcRenderer.invoke('image-viewer:close'),
})
