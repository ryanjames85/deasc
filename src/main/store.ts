/**
 * store.ts — electron-store for lightweight settings
 * (theme pref, reminder config, standing goal, custom desk profile)
 */

import Store from 'electron-store'
import type { CustomDeskProfile } from '../shared/deskTypes'
import { DEFAULT_CUSTOM_PROFILE } from '../shared/deskTypes'

export type { CustomDeskProfile }

export interface AccessibilitySettings {
  reducedMotion: boolean
  highContrast: boolean
  textScaling: number
  colorBlindMode: 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia'
}

export interface Reminder {
  id: number
  label: string
  type: 'sit' | 'stand'
  intervalMins: number
  enabled: boolean
}

export interface VoiceSettings {
  enabled: boolean
  nickname: string
}

export type KeybindMap = Record<string, string>

export interface AppSettings {
  theme: 'dark' | 'light' | 'system'
  standingGoalMins: number
  reminders: Reminder[]
  windowBounds: { width: number; height: number; x?: number; y?: number }
  accessibility: AccessibilitySettings
  customDeskProfile: CustomDeskProfile
  voice: VoiceSettings
  keybinds: KeybindMap
}

const schema: Store.Schema<AppSettings> = {
  theme: { type: 'string', enum: ['dark', 'light', 'system'], default: 'dark' },
  standingGoalMins: { type: 'number', default: 120 },
  reminders: {
    type: 'array',
    default: [
      { id: 1, label: 'Time to stand', type: 'stand', intervalMins: 60, enabled: true },
      { id: 2, label: 'Time to sit',   type: 'sit',   intervalMins: 30, enabled: true },
    ],
  },
  windowBounds: {
    type: 'object',
    default: { width: 440, height: 780 },
  },
  accessibility: {
    type: 'object',
    default: { reducedMotion: false, highContrast: false, textScaling: 1.0, colorBlindMode: 'none' },
  },
  customDeskProfile: {
    type: 'object',
    default: DEFAULT_CUSTOM_PROFILE,
  },
  voice: {
    type: 'object',
    default: { enabled: false, nickname: 'desk' },
  },
  keybinds: {
    type: 'object',
    default: {},
  },
}

let store: Store<AppSettings>

export function initStore(): Store<AppSettings> {
  if (!store) {
    store = new Store<AppSettings>({ schema })
  }
  return store
}

export function getStore(): Store<AppSettings> {
  return store
}
