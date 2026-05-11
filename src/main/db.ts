/**
 * db.ts — zero-dependency JSON file persistence
 *
 * No native modules. Plain fs + JSON.
 * Three files written to Electron userData:
 *   desk-history.json   — height log (capped at 2000 points)
 *   desk-presets.json   — named presets
 *   desk-sessions.json  — sit/stand sessions for today
 */

import { readFileSync, writeFileSync, existsSync } from 'fs'
import { app } from 'electron'
import { join } from 'path'

// ── Types ─────────────────────────────────────────────────────────────────────
export interface Preset {
  id: string
  label: string
  height: number
  type: 'sit' | 'stand' | 'accent'
}

interface HistoryPoint { ts: number; h: number }

interface Session {
  id: number
  startedAt: number
  endedAt: number | null
  type: 'sit' | 'stand'
  heightCm: number
}

// ── File helpers ──────────────────────────────────────────────────────────────
function dataPath(name: string): string {
  return join(app.getPath('userData'), name)
}

function readJson<T>(name: string, fallback: T): T {
  const p = dataPath(name)
  if (!existsSync(p)) return fallback
  try { return JSON.parse(readFileSync(p, 'utf8')) as T }
  catch { return fallback }
}

function writeJson(name: string, data: unknown): void {
  writeFileSync(dataPath(name), JSON.stringify(data), 'utf8')
}

// ── In-memory state ───────────────────────────────────────────────────────────
let history: HistoryPoint[] = []
let presets: Preset[] = []
let sessions: Session[] = []
let nextSessionId = 1
let currentSession: Session | null = null

const DEFAULT_PRESETS: Preset[] = [
  { id: 'sit',   label: 'Sit',      height: 72.0,  type: 'sit'    },
  { id: 'stand', label: 'Stand',    height: 110.0, type: 'stand'  },
  { id: '1',     label: 'Preset 1', height: 85.0,  type: 'accent' },
  { id: '2',     label: 'Preset 2', height: 95.0,  type: 'accent' },
  { id: '3',     label: 'Preset 3', height: 105.0, type: 'accent' },
]

// ── Init ──────────────────────────────────────────────────────────────────────
export function initDb(): void {
  history  = readJson<HistoryPoint[]>('desk-history.json', [])
  presets  = readJson<Preset[]>('desk-presets.json', DEFAULT_PRESETS)
  sessions = readJson<Session[]>('desk-sessions.json', [])

  // Trim history older than 7 days on startup
  const week = Date.now() - 7 * 24 * 3600 * 1000
  history = history.filter(p => p.ts > week)

  // Close any unclosed session from a previous run
  sessions = sessions.map(s => s.endedAt === null ? { ...s, endedAt: s.startedAt + 1000 } : s)

  nextSessionId = sessions.reduce((max, s) => Math.max(max, s.id), 0) + 1

  // Reset dedup state so logHeight works correctly from a clean slate
  lastLoggedHeight = 0
  lastLoggedTs = 0
}

// ── Height log ────────────────────────────────────────────────────────────────
let lastLoggedHeight = 0
let lastLoggedTs = 0
let dirtyHistory = false

// Debounced write — don't hit disk on every 50ms tick
setInterval(() => {
  if (dirtyHistory) { writeJson('desk-history.json', history); dirtyHistory = false }
}, 5000)

export function logHeight(heightCm: number): void {
  const now = Date.now()
  if (Math.abs(heightCm - lastLoggedHeight) < 1 && now - lastLoggedTs < 60000) return
  history.push({ ts: now, h: heightCm })
  if (history.length > 2000) history = history.slice(-2000)
  lastLoggedHeight = heightCm
  lastLoggedTs = now
  dirtyHistory = true
}

export function getHeightHistory(limitHours = 8): HistoryPoint[] {
  const since = Date.now() - limitHours * 3600 * 1000
  return history.filter(p => p.ts > since)
}

// ── Presets ───────────────────────────────────────────────────────────────────
export function getPresets(): Preset[] {
  return presets
}

export function upsertPreset(preset: Preset): void {
  const idx = presets.findIndex(p => p.id === preset.id)
  if (idx >= 0) presets[idx] = preset
  else presets.push(preset)
  writeJson('desk-presets.json', presets)
}

// ── Sessions ──────────────────────────────────────────────────────────────────
export function startSession(type: 'sit' | 'stand', heightCm: number): void {
  endSession()
  currentSession = { id: nextSessionId++, startedAt: Date.now(), endedAt: null, type, heightCm }
  sessions.push(currentSession)
  writeJson('desk-sessions.json', sessions)
}

export function endSession(): void {
  if (!currentSession) return
  currentSession.endedAt = Date.now()
  currentSession = null
  writeJson('desk-sessions.json', sessions)
}

export function getTodayTracking(): { standMins: number; sitMins: number } {
  const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0)
  const since = startOfDay.getTime()
  const now = Date.now()

  let standMins = 0, sitMins = 0
  for (const s of sessions) {
    if (s.startedAt < since) continue
    const mins = ((s.endedAt ?? now) - s.startedAt) / 60000
    if (s.type === 'stand') standMins += mins
    else sitMins += mins
  }

  return { standMins: Math.round(standMins), sitMins: Math.round(sitMins) }
}
