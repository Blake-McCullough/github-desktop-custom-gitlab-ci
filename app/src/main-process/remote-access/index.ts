import { app } from 'electron'
import * as path from 'path'
import * as ipcMain from '../ipc-main'
import * as ipcWebContents from '../ipc-webcontents'
import { AppWindow } from '../app-window'
import { RemoteAccessServer } from './remote-access-server'
import {
  IRemoteConfirmation,
  IRemoteRequest,
  IRemoteResponse,
  needsDesktopConfirmation,
} from '../../lib/remote-access/shared'

/**
 * Set up remote access: the server, its Options IPC, and passing phone
 * requests to the app's window. Starts the server if it was left on.
 */
export function installRemoteAccess(getMainWindow: () => AppWindow | null) {
  const pending = new Map<
    string,
    { resolve: (r: IRemoteResponse) => void; reject: (e: Error) => void }
  >()

  const server = new RemoteAccessServer(
    path.join(app.getPath('userData'), 'remote-access.json'),
    path.join(__dirname, 'static', 'remote'),
    {
      forward: (request: IRemoteRequest) =>
        new Promise((resolve, reject) => {
          const window = getMainWindow()
          if (window === null || window.webContents.isDestroyed()) {
            reject(new Error('GitHub Desktop Custom is not open.'))
            return
          }
          pending.set(request.id, { resolve, reject })
          ipcWebContents.send(
            window.webContents,
            'remote-access-request',
            request
          )
        }),
      onStateChanged: state => {
        const window = getMainWindow()
        if (window !== null && !window.webContents.isDestroyed()) {
          ipcWebContents.send(
            window.webContents,
            'remote-access-state-changed',
            state
          )
        }
      },
    }
  )

  ipcMain.on('remote-access-response', (event, id, response) => {
    // Only the app's own window answers phone requests.
    if (event.sender !== getMainWindow()?.webContents) {
      return
    }
    const entry = pending.get(id)
    if (entry !== undefined) {
      pending.delete(id)
      entry.resolve(response)
    }
  })

  ipcMain.handle('remote-access-get-state', async () => server.getState())
  ipcMain.handle('remote-access-update-settings', async (_, changes) =>
    server.updateSettings(changes)
  )
  ipcMain.handle('remote-access-start-pairing', async () =>
    server.startPairing()
  )
  ipcMain.handle('remote-access-cancel-pairing', async () =>
    server.cancelPairing()
  )
  ipcMain.handle('remote-access-revoke-device', async (_, id) =>
    server.revokeDevice(id)
  )
  ipcMain.handle('remote-access-allow-address', async (_, address, allow) =>
    server.allowAddress(address, allow)
  )
  ipcMain.handle(
    'remote-access-confirm',
    async (_, confirmation: IRemoteConfirmation) => {
      if (
        !needsDesktopConfirmation(server.getConfirmMode(), confirmation.risky)
      ) {
        return true
      }
      const window = getMainWindow()
      if (window === null) {
        return false
      }
      const response = await window.showMessageBox({
        type: confirmation.risky ? 'warning' : 'question',
        buttons: ['Allow', 'Deny'],
        defaultId: 1,
        cancelId: 1,
        title: 'Remote access',
        message: `${confirmation.deviceName} wants to ${confirmation.action}.`,
        detail:
          'This request came from a phone paired in Options → Remote access.',
      })
      return response === 0
    }
  )

  app.on('will-quit', () => {
    server.flush()
    server.stop()
  })

  // Reject anything left waiting when the window goes away or reloads.
  const failPending = () => {
    for (const [id, entry] of pending) {
      pending.delete(id)
      entry.reject(new Error('The app reloaded. Try again.'))
    }
  }
  const window = getMainWindow()
  window?.webContents.on('did-start-navigation', (_e, _url, inPage) => {
    if (!inPage) {
      failPending()
    }
  })
  window?.webContents.on('destroyed', failPending)

  server
    .load()
    .then(() => server.start())
    .catch(e => log.error('Remote access: failed to start', e))
  return server
}
