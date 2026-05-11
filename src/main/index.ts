import { app, BrowserWindow, nativeTheme, shell } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { createTray } from './tray'
import { setupIpc } from './ipc'
import { initDb } from './db'
import { initStore } from './store'

let mainWindow: BrowserWindow | null = null

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

function createMainWindow(): BrowserWindow {
  const store = initStore()
  const theme = store.get('theme', 'dark') as string

  mainWindow = new BrowserWindow({
    width: 440,
    height: 780,
    minWidth: 400,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    // Frameless on all platforms — we draw our own header
    frame: false,
    backgroundColor: theme === 'light' ? '#f0f2f7' : '#0f1117',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow!.show()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

app.whenReady().then(() => {
  initDb()
  setupIpc()

  const win = createMainWindow()
  createTray(win)

  // Tell renderer when OS theme changes (for 'system' theme pref)
  nativeTheme.on('updated', () => {
    win.webContents.send('native-theme-changed', nativeTheme.shouldUseDarkColors)
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
