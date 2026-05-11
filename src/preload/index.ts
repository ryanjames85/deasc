/**
 * preload/index.ts
 *
 * Exposes a typed `window.deskAPI` object to the renderer via contextBridge.
 * Nothing from Node/Electron leaks through — only these explicit methods.
 */

import { contextBridge, ipcRenderer } from 'electron'
import type { CustomDeskProfile } from '../shared/deskTypes'

const deskAPI = {
  platform: process.platform,

  // ── BLE / Desk ──────────────────────────────────────────────────────────────
  init:      ()                          => ipcRenderer.invoke('desk:init'),
  scan:      (profile?: CustomDeskProfile) => ipcRenderer.invoke('desk:scan', profile),

  moveTo:    (cm: number)  => ipcRenderer.invoke('desk:moveTo', cm),
  stop:      ()            => ipcRenderer.invoke('desk:stop'),
  moveUp:    ()            => ipcRenderer.invoke('desk:moveUp'),
  moveDown:  ()            => ipcRenderer.invoke('desk:moveDown'),
  stopMove:  ()            => ipcRenderer.invoke('desk:stopMove'),
  getHeight: ()            => ipcRenderer.invoke('desk:getHeight'),
  getState:  ()            => ipcRenderer.invoke('desk:getState'),

  // ── Database ─────────────────────────────────────────────────────────────────
  getPresets:   ()           => ipcRenderer.invoke('db:getPresets'),
  upsertPreset: (p: unknown) => ipcRenderer.invoke('db:upsertPreset', p),
  getHistory:   (h?: number) => ipcRenderer.invoke('db:getHistory', h),
  getTracking:  ()           => ipcRenderer.invoke('db:getTracking'),
  startSession: (type: 'sit' | 'stand', height: number) =>
                               ipcRenderer.invoke('db:startSession', type, height),
  endSession:   ()           => ipcRenderer.invoke('db:endSession'),

  // ── Settings ──────────────────────────────────────────────────────────────────
  storeGet:    (key: string)               => ipcRenderer.invoke('store:get', key),
  storeSet:    (key: string, val: unknown) => ipcRenderer.invoke('store:set', key, val),
  storeGetAll: ()                          => ipcRenderer.invoke('store:getAll'),

  // ── Event listeners (main → renderer pushes) ──────────────────────────────────
  onHeight:       (cb: (h: number) => void)      => ipcRenderer.on('desk:height',          (_e, h)      => cb(h)),
  onBleState:     (cb: (s: string) => void)      => ipcRenderer.on('desk:ble-state',        (_e, s)      => cb(s)),
  onConnected:    (cb: (name: string) => void)   => ipcRenderer.on('desk:connected',        (_e, name)   => cb(name)),
  onDisconnected: (cb: () => void)               => ipcRenderer.on('desk:disconnected',     ()           => cb()),
  onLimits:       (cb: (l: { min: number; max: number; standThreshold: number }) => void) =>
                                                    ipcRenderer.on('desk:limits',           (_e, l)      => cb(l)),
  onNativeTheme:  (cb: (dark: boolean) => void)  => ipcRenderer.on('native-theme-changed',  (_e, dark)   => cb(dark)),

  // ── Window controls ───────────────────────────────────────────────────────────
  minimise:    () => ipcRenderer.send('window:minimise'),
  maximise:    () => ipcRenderer.send('window:maximise'),
  closeToTray: () => ipcRenderer.send('window:close'),
  compact:     () => ipcRenderer.send('window:compact'),
  expand:      () => ipcRenderer.send('window:expand'),
  notify:      (title: string, body: string) => ipcRenderer.send('app:notify', title, body),
}

contextBridge.exposeInMainWorld('deskAPI', deskAPI)

export type DeskAPI = typeof deskAPI
