import { app, BrowserWindow, Menu, Tray, nativeImage } from 'electron'

import { getBleState } from './ble'

let tray: Tray | null = null

export function createTray(mainWindow: BrowserWindow): void {
  // Use a blank 16x16 icon — replace with your real icon in resources/
  const icon = nativeImage.createEmpty()
  tray = new Tray(icon)

  tray.setToolTip('Deasc')
  updateTrayTitle('--.- cm')

  // Single click shows/hides the main window
  tray.on('click', () => {
    if (mainWindow.isVisible()) {
      mainWindow.hide()
    } else {
      mainWindow.show()
      mainWindow.focus()
    }
  })

  tray.setContextMenu(buildMenu(mainWindow))
}

function buildMenu(mainWindow: BrowserWindow): Menu {
  return Menu.buildFromTemplate([
    {
      label: 'Open Deasc',
      click: () => { mainWindow.show(); mainWindow.focus() }
    },
    { type: 'separator' },
    {
      label: 'Connection',
      sublabel: getBleState(),
      enabled: false
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => app.quit()
    }
  ])
}

// Called from IPC whenever height updates — shows live cm in tray tooltip
export function updateTrayTitle(label: string): void {
  if (!tray) return
  tray.setToolTip(`Deasc: ${label}`)
}
