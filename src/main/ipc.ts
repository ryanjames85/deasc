/**
 * ipc.ts — all IPC channel handlers
 *
 * Channel naming convention:  'desk:action' / 'db:action' / 'store:action'
 *
 * Renderer calls:  window.deskAPI.xxx()
 * Main replies:    ipcMain.handle('channel', handler)
 * Main pushes:     mainWindow.webContents.send('channel', data)
 */

import { ipcMain, Notification } from 'electron'
import type { DeskDriver } from './driver'
import type { CustomDeskProfile } from '../shared/deskTypes'
import bleManager from './ble'
import {
  getPresets, upsertPreset, getHeightHistory,
  getTodayTracking, logHeight, startSession, endSession
} from './db'
import { getStore } from './store'
import { getMainWindow } from './index'
import { updateTrayTitle } from './tray'

// Active driver — swap this out for an ESP32/REST driver without touching anything below
const driver: DeskDriver = bleManager

export function setupIpc(): void {
  // ── BLE / Desk ────────────────────────────────────────────────────────────────
  ipcMain.handle('desk:init', async () => {
    await driver.init()

    let lastType: 'sit' | 'stand' | null = null

    driver.on('height', (h: number) => {
      logHeight(h)
      updateTrayTitle(`${h.toFixed(1)} cm`)

      const type = h > driver.standThreshold ? 'stand' : 'sit'
      if (type !== lastType) {
        startSession(type, h)
        lastType = type
      }

      getMainWindow()?.webContents.send('desk:height', h)
    })

    driver.on('state', (state: string) => {
      getMainWindow()?.webContents.send('desk:ble-state', state)
    })

    driver.on('connected', (name: string) => {
      getMainWindow()?.webContents.send('desk:connected', name)
    })

    driver.on('disconnected', () => {
      getMainWindow()?.webContents.send('desk:disconnected')
    })

    driver.on('limits', (limits: { min: number; max: number; standThreshold: number }) => {
      getMainWindow()?.webContents.send('desk:limits', limits)
    })

    return { isMock: driver.isMock }
  })

  ipcMain.handle('desk:scan', async (_e, profile?: CustomDeskProfile) => {
    await driver.scan(profile)
  })

  ipcMain.handle('desk:moveTo',   async (_e, cm: number) => { await driver.moveTo(cm) })
  ipcMain.handle('desk:stop',     async () => { await driver.stop() })
  ipcMain.handle('desk:moveUp',   () => { driver.moveUp() })
  ipcMain.handle('desk:moveDown', () => { driver.moveDown() })
  ipcMain.handle('desk:stopMove', () => { driver.mockStop(); driver.stop() })
  ipcMain.handle('desk:getHeight', () => driver.height)
  ipcMain.handle('desk:getState',  () => driver.state)

  // ── Database ──────────────────────────────────────────────────────────────────
  ipcMain.handle('db:getPresets', () => getPresets())

  ipcMain.handle('db:upsertPreset', (_e, preset) => {
    upsertPreset(preset)
    return getPresets()
  })

  ipcMain.handle('db:getHistory',  (_e, hours?: number) => getHeightHistory(hours ?? 8))
  ipcMain.handle('db:getTracking', () => getTodayTracking())

  ipcMain.handle('db:startSession', (_e, type: 'sit' | 'stand', height: number) => {
    startSession(type, height)
  })

  ipcMain.handle('db:endSession', () => endSession())

  // ── Settings store ────────────────────────────────────────────────────────────
  ipcMain.handle('store:get',    (_e, key: string) => getStore().get(key))
  ipcMain.handle('store:set',    (_e, key: string, value: unknown) => { getStore().set(key, value) })
  ipcMain.handle('store:getAll', () => getStore().store)

  // ── Window controls (frameless) ───────────────────────────────────────────────
  ipcMain.on('window:minimise', () => getMainWindow()?.minimize())
  ipcMain.on('window:maximise', () => {
    const win = getMainWindow()
    if (!win) return
    win.isMaximized() ? win.unmaximize() : win.maximize()
  })
  ipcMain.on('window:close', () => getMainWindow()?.hide())

  ipcMain.on('window:compact', () => {
    const win = getMainWindow()
    if (!win) return
    win.setMinimumSize(380, 72)
    win.setSize(400, 72, true)
    win.setResizable(false)
  })

  ipcMain.on('window:expand', () => {
    const win = getMainWindow()
    if (!win) return
    win.setResizable(true)
    win.setMinimumSize(400, 600)
    win.setSize(440, 780, true)
  })

  ipcMain.on('app:notify', (_e, title: string, body: string) => {
    new Notification({ title, body, silent: false }).show()
  })
}
