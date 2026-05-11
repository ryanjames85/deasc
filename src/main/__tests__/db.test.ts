import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mocks (hoisted before all imports) ───────────────────────────────────────

vi.mock('electron', () => ({
  app: { getPath: () => '/mock-userdata' },
}))

// File system: existsSync returns false so initDb uses fallback defaults.
// writeFileSync is a no-op. readFileSync should not be called in these tests.
vi.mock('fs', () => ({
  existsSync:    vi.fn(() => false),
  readFileSync:  vi.fn(() => '[]'),
  writeFileSync: vi.fn(),
}))

// Prevent the 5 s flush interval from running during tests
vi.useFakeTimers()

// ── Import module under test ──────────────────────────────────────────────────
// Must come after vi.mock() calls so the mocks are in place on first require.

import {
  initDb,
  logHeight,
  getHeightHistory,
  getPresets,
  upsertPreset,
  startSession,
  endSession,
  getTodayTracking,
} from '../db'

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Reset all in-module state to a known empty baseline. */
function reset() {
  vi.setSystemTime(new Date('2025-01-15T09:00:00Z'))
  initDb()
}

// ── Height history ────────────────────────────────────────────────────────────

describe('logHeight / getHeightHistory', () => {
  beforeEach(reset)

  it('logs a new height point', () => {
    logHeight(75.0)
    const pts = getHeightHistory(8)
    expect(pts).toHaveLength(1)
    expect(pts[0].h).toBe(75.0)
  })

  it('deduplicates: ignores change smaller than 1 cm within 60 s', () => {
    logHeight(75.0)
    logHeight(75.4)          // < 1 cm change, < 60 s → should be ignored
    expect(getHeightHistory(8)).toHaveLength(1)
  })

  it('logs again after 1 cm change', () => {
    logHeight(75.0)
    logHeight(76.5)          // ≥ 1 cm change → must log
    expect(getHeightHistory(8)).toHaveLength(2)
  })

  it('logs again after 60 s even with tiny height change', () => {
    logHeight(75.0)
    vi.setSystemTime(new Date('2025-01-15T09:01:01Z'))  // > 60 s
    logHeight(75.2)
    expect(getHeightHistory(8)).toHaveLength(2)
  })

  it('filters to the requested hour window', () => {
    logHeight(75.0)                                      // now (09:00)
    vi.setSystemTime(new Date('2025-01-15T10:00:30Z'))  // 1 h later
    logHeight(110.0)
    // Request only the last 0.5 h — should see only the second point
    const pts = getHeightHistory(0.5)
    expect(pts).toHaveLength(1)
    expect(pts[0].h).toBe(110.0)
  })

  it('caps history at 2000 points', () => {
    // Start each logHeight call 70 s apart so none get deduplicated,
    // and each height differs by 1 cm so the height-delta check also passes.
    for (let i = 0; i < 2010; i++) {
      vi.setSystemTime(Date.now() + i * 70_000)
      logHeight(62 + (i % 58))  // oscillate within desk range, 1 cm steps
    }
    // getHeightHistory uses a time window; use a very large one.
    const pts = getHeightHistory(10_000)
    expect(pts.length).toBeLessThanOrEqual(2000)
  })
})

// ── Presets ───────────────────────────────────────────────────────────────────

describe('getPresets / upsertPreset', () => {
  beforeEach(reset)

  it('returns the default presets on first run', () => {
    const presets = getPresets()
    expect(presets.length).toBeGreaterThan(0)
    expect(presets.some(p => p.type === 'sit')).toBe(true)
    expect(presets.some(p => p.type === 'stand')).toBe(true)
  })

  it('updates an existing preset by id', () => {
    const [first] = getPresets()
    upsertPreset({ ...first, height: 99.9 })
    const updated = getPresets().find(p => p.id === first.id)!
    expect(updated.height).toBe(99.9)
  })

  it('adds a new preset when id is unknown', () => {
    const before = getPresets().length
    upsertPreset({ id: 'custom-1', label: 'Gaming', height: 88.0, type: 'accent' })
    expect(getPresets()).toHaveLength(before + 1)
    expect(getPresets().find(p => p.id === 'custom-1')?.height).toBe(88.0)
  })

  it('upsert does not duplicate', () => {
    const [first] = getPresets()
    upsertPreset({ ...first, height: 80.0 })
    upsertPreset({ ...first, height: 81.0 })
    const matches = getPresets().filter(p => p.id === first.id)
    expect(matches).toHaveLength(1)
    expect(matches[0].height).toBe(81.0)
  })
})

// ── Session tracking ──────────────────────────────────────────────────────────

describe('getTodayTracking', () => {
  beforeEach(reset)

  it('returns zero minutes when no sessions exist', () => {
    const { standMins, sitMins } = getTodayTracking()
    expect(standMins).toBe(0)
    expect(sitMins).toBe(0)
  })

  it('counts a completed stand session', () => {
    const now = Date.now()
    startSession('stand', 110.0)
    // Advance 30 minutes
    vi.setSystemTime(now + 30 * 60_000)
    endSession()

    const { standMins } = getTodayTracking()
    expect(standMins).toBe(30)
  })

  it('counts a completed sit session', () => {
    const now = Date.now()
    startSession('sit', 72.0)
    vi.setSystemTime(now + 45 * 60_000)
    endSession()

    const { sitMins } = getTodayTracking()
    expect(sitMins).toBe(45)
  })

  it('counts an ongoing session using current time', () => {
    const now = Date.now()
    startSession('stand', 110.0)
    // Do NOT call endSession — session is still open
    vi.setSystemTime(now + 20 * 60_000)

    const { standMins } = getTodayTracking()
    expect(standMins).toBe(20)
  })

  it('starting a new session ends the previous one', () => {
    const t0 = Date.now()
    startSession('stand', 110.0)
    vi.setSystemTime(t0 + 15 * 60_000)
    startSession('sit', 72.0)         // should auto-close the stand session
    vi.setSystemTime(t0 + 30 * 60_000)
    endSession()

    const { standMins, sitMins } = getTodayTracking()
    expect(standMins).toBe(15)
    expect(sitMins).toBe(15)
  })

  it('excludes sessions from before today', () => {
    // Create a stand session yesterday
    vi.setSystemTime(new Date('2025-01-14T10:00:00Z'))
    startSession('stand', 110.0)
    vi.setSystemTime(new Date('2025-01-14T10:30:00Z'))
    endSession()

    // Back to today — should see nothing
    vi.setSystemTime(new Date('2025-01-15T09:00:00Z'))
    const { standMins } = getTodayTracking()
    expect(standMins).toBe(0)
  })

  it('accumulates multiple sessions of the same type', () => {
    const t0 = Date.now()
    startSession('stand', 110.0)
    vi.setSystemTime(t0 + 20 * 60_000)
    endSession()

    startSession('stand', 110.0)
    vi.setSystemTime(t0 + 50 * 60_000)
    endSession()

    const { standMins } = getTodayTracking()
    expect(standMins).toBe(50)  // 20 + 30
  })
})
