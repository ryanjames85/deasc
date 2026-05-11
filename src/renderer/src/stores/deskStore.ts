/**
 * deskStore.ts
 *
 * Single source of truth for all desk state in the renderer.
 * Calls window.deskAPI (preload bridge) for all operations.
 * On first mount, App calls deskStore.init() which:
 *   1. Calls desk:init in main (starts BLE driver / mock)
 *   2. Subscribes to push events (height, state, connection)
 *   3. Loads presets, history and tracking from JSON files
 */

import { create } from 'zustand'
import type { CustomDeskProfile } from '../../../shared/deskTypes'
import { DEFAULT_CUSTOM_PROFILE } from '../../../shared/deskTypes'

export type { CustomDeskProfile }
export { DEFAULT_CUSTOM_PROFILE }

export interface Preset {
  id: string
  label: string
  height: number
  type: 'sit' | 'stand' | 'accent'
}

export interface Reminder {
  id: number
  label: string
  type: 'sit' | 'stand'
  intervalMins: number
  enabled: boolean
}

export interface HistoryPoint {
  ts: number
  h: number
}

export interface TrackingData {
  standMins: number
  sitMins: number
  goal: number
}

export interface VoiceSettings {
  enabled: boolean
  nickname: string
}

export type KeybindAction =
  | 'moveSit' | 'moveStand' | 'moveUp' | 'moveDown' | 'stop'
  | 'preset1' | 'preset2' | 'preset3' | 'preset4' | 'preset5'
  | 'toggleSettings' | 'toggleCompact'

export type KeybindMap = Partial<Record<KeybindAction, string>>

export interface AccessibilitySettings {
  reducedMotion: boolean
  highContrast: boolean
  textScaling: number
  colorBlindMode: 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia'
}

type BleStatus = 'disconnected' | 'scanning' | 'connecting' | 'connected'
type Moving = 'up' | 'down' | 'auto' | null

interface DeskState {
  // Connection
  bleStatus: BleStatus
  deviceName: string
  isMock: boolean

  // Desk
  height: number
  moving: Moving
  minHeight: number
  maxHeight: number
  standThreshold: number

  // Data
  presets: Preset[]
  history: HistoryPoint[]
  tracking: TrackingData
  reminders: Reminder[]
  customDeskProfile: CustomDeskProfile

  // Theme
  themePref: 'dark' | 'light' | 'system'

  // Accessibility
  accessibility: AccessibilitySettings

  // Voice
  voice: VoiceSettings

  // Keybinds
  keybinds: KeybindMap

  // Actions
  init: () => Promise<void>
  scan: (profile?: CustomDeskProfile) => Promise<void>
  moveUp: () => void
  moveDown: () => void
  stopMove: () => void
  moveTo: (cm: number) => Promise<void>
  savePreset: (preset: Preset) => Promise<void>
  refreshHistory: () => Promise<void>
  refreshTracking: () => Promise<void>
  setThemePref: (t: 'dark' | 'light' | 'system') => Promise<void>
  setReminders: (r: Reminder[]) => Promise<void>
  setAccessibility: (a: Partial<AccessibilitySettings>) => Promise<void>
  setCustomDeskProfile: (p: CustomDeskProfile) => Promise<void>
  setVoice: (v: VoiceSettings) => Promise<void>
  setKeybinds: (k: KeybindMap) => Promise<void>
}

export const useDeskStore = create<DeskState>((set, get) => ({
  bleStatus: 'disconnected',
  deviceName: '',
  isMock: false,
  height: 72.0,
  moving: null,
  minHeight: 62.0,
  maxHeight: 120.0,
  standThreshold: 95.0,
  presets: [],
  history: [],
  tracking: { standMins: 0, sitMins: 0, goal: 120 },
  reminders: [],
  customDeskProfile: DEFAULT_CUSTOM_PROFILE,

  themePref: 'dark',
  accessibility: {
    reducedMotion: false,
    highContrast: false,
    textScaling: 1.0,
    colorBlindMode: 'none',
  },
  voice: { enabled: false, nickname: 'desk' },
  keybinds: {},

  init: async () => {
    const api = window.deskAPI

    const settings = await api.storeGetAll() as any
    set({
      themePref: settings.theme ?? 'dark',
      reminders: settings.reminders ?? [],
      accessibility: {
        reducedMotion:  settings.accessibility?.reducedMotion  ?? false,
        highContrast:   settings.accessibility?.highContrast   ?? false,
        textScaling:    settings.accessibility?.textScaling    ?? 1.0,
        colorBlindMode: settings.accessibility?.colorBlindMode ?? 'none',
      },
      tracking: {
        ...(await api.getTracking()),
        goal: settings.standingGoalMins ?? 120,
      },
      customDeskProfile: settings.customDeskProfile ?? DEFAULT_CUSTOM_PROFILE,
      voice: settings.voice ?? { enabled: false, nickname: 'desk' },
      keybinds: settings.keybinds ?? {},
    })

    const { isMock } = await api.init()
    set({ isMock })

    const [presets, history] = await Promise.all([
      api.getPresets(),
      api.getHistory(8),
    ])
    set({ presets, history })

    api.onHeight((h) => {
      set(state => ({
        height: h,
        history: (() => {
          const last = state.history[state.history.length - 1]
          if (!last || Math.abs(last.h - h) > 0.3) {
            return [...state.history.slice(-499), { ts: Date.now(), h }]
          }
          return state.history
        })(),
      }))
    })

    api.onBleState((s) => set({ bleStatus: s as BleStatus }))
    api.onConnected((name) => set({ bleStatus: 'connected', deviceName: name }))
    api.onDisconnected(() => set({ bleStatus: 'disconnected', deviceName: '' }))
    api.onLimits?.((limits) => set({
      minHeight:      limits.min,
      maxHeight:      limits.max,
      standThreshold: limits.standThreshold ?? (limits.min + (limits.max - limits.min) * 0.57),
    }))
    api.onNativeTheme((_dark) => { set({}) })
  },

  scan: async (profile?) => {
    set({ bleStatus: 'scanning' })
    await window.deskAPI.scan(profile)
  },

  moveUp: () => {
    set({ moving: 'up' })
    window.deskAPI.moveUp()
  },

  moveDown: () => {
    set({ moving: 'down' })
    window.deskAPI.moveDown()
  },

  stopMove: () => {
    set({ moving: null })
    window.deskAPI.stopMove()
  },

  moveTo: async (cm: number) => {
    set({ moving: 'auto' })
    await window.deskAPI.moveTo(cm)
    const check = setInterval(() => {
      if (Math.abs(get().height - cm) < 0.6) {
        set({ moving: null })
        clearInterval(check)
      }
    }, 100)
  },

  savePreset: async (preset: Preset) => {
    const updated = await window.deskAPI.upsertPreset(preset) as Preset[]
    set({ presets: updated })
  },

  refreshHistory: async () => {
    const history = await window.deskAPI.getHistory(8) as HistoryPoint[]
    set({ history })
  },

  refreshTracking: async () => {
    const settings = await window.deskAPI.storeGetAll() as any
    const tracking = await window.deskAPI.getTracking() as { standMins: number; sitMins: number }
    set({ tracking: { ...tracking, goal: settings.standingGoalMins ?? 120 } })
  },

  setThemePref: async (t) => {
    set({ themePref: t })
    await window.deskAPI.storeSet('theme', t)
  },

  setReminders: async (reminders) => {
    set({ reminders })
    await window.deskAPI.storeSet('reminders', reminders)
  },

  setAccessibility: async (a) => {
    const next = { ...get().accessibility, ...a }
    set({ accessibility: next })
    await window.deskAPI.storeSet('accessibility', next)
  },

  setCustomDeskProfile: async (p) => {
    set({ customDeskProfile: p })
    await window.deskAPI.storeSet('customDeskProfile', p)
  },

  setVoice: async (v) => {
    set({ voice: v })
    await window.deskAPI.storeSet('voice', v)
  },

  setKeybinds: async (k) => {
    set({ keybinds: k })
    await window.deskAPI.storeSet('keybinds', k)
  },
}))
