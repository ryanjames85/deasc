import { describe, it, expect } from 'vitest'
import { buildBleProfile } from '../ble'
import type { CustomDeskProfile } from '../../shared/deskTypes'

// ── Fixtures ──────────────────────────────────────────────────────────────────

const base: CustomDeskProfile = {
  enabled:        true,
  name:           'TestDesk',
  serviceUuid:    '99fa0001-338a-1024-8a49-009c0215f78a',
  charHeight:     '99fa0021-338a-1024-8a49-009c0215f78a',
  charMove:       '99fa0031-338a-1024-8a49-009c0215f78a',
  charControl:    '99fa0002-338a-1024-8a49-009c0215f78a',
  minHeight:      62.0,
  maxHeight:      120.0,
  standThreshold: 95.0,
  heightEncoding: 'linak',
  heightScale:    0.01,
  heightOffset:   62.0,
}

/** Build a little-endian uint16 buffer as the desk sends for height. */
function uint16LE(value: number): Buffer {
  const b = Buffer.alloc(4)
  b.writeUInt16LE(value, 0)
  return b
}

// ── LINAK encoding ─────────────────────────────────────────────────────────────

describe('buildBleProfile — linak encoding', () => {
  const profile = buildBleProfile({ ...base, heightEncoding: 'linak' })

  it('converts raw=0 to 62.0 cm (minimum height)', () => {
    expect(profile.rawToCm(uint16LE(0))).toBe(62.0)
  })

  it('converts raw=4800 to ~110.0 cm (typical stand height)', () => {
    // (4800 / 100) + 62 = 48 + 62 = 110
    expect(profile.rawToCm(uint16LE(4800))).toBe(110.0)
  })

  it('converts raw=5800 to 120.0 cm (maximum height)', () => {
    // (5800 / 100) + 62 = 58 + 62 = 120
    expect(profile.rawToCm(uint16LE(5800))).toBe(120.0)
  })

  it('round-trips a cm value through cmToRaw → rawToCm', () => {
    const heights = [62.0, 72.0, 95.0, 110.0, 120.0]
    for (const h of heights) {
      const raw = profile.cmToRaw!(h)
      expect(profile.rawToCm(raw)).toBeCloseTo(h, 1)
    }
  })

  it('cmToRaw packs the target twice (LINAK requires duplicate word)', () => {
    const buf = profile.cmToRaw!(110.0)
    expect(buf).toHaveLength(4)
    expect(buf.readUInt16LE(0)).toBe(buf.readUInt16LE(2))
  })
})

// ── Jiecang encoding ──────────────────────────────────────────────────────────

describe('buildBleProfile — jiecang encoding', () => {
  const profile = buildBleProfile({ ...base, heightEncoding: 'jiecang', minHeight: 62.0 })

  it('reads cm from byte[3] of a valid Jiecang frame', () => {
    const frame = Buffer.from([0xf1, 0xf1, 0x01, 90, 0x7e])
    expect(profile.rawToCm(frame)).toBe(90)
  })

  it('falls back to minHeight when frame header is wrong', () => {
    const badFrame = Buffer.from([0x00, 0x00, 0x00, 90, 0x00])
    expect(profile.rawToCm(badFrame)).toBe(62.0)
  })

  it('falls back to minHeight for a short buffer', () => {
    expect(profile.rawToCm(Buffer.from([0xf1]))).toBe(62.0)
  })
})

// ── Linear encoding ───────────────────────────────────────────────────────────

describe('buildBleProfile — linear encoding', () => {
  // cm = raw * 0.1 + 60  →  raw = (cm - 60) / 0.1
  const profile = buildBleProfile({
    ...base,
    heightEncoding: 'linear',
    heightScale:  0.1,
    heightOffset: 60.0,
  })

  it('converts raw=0 to 60 cm', () => {
    expect(profile.rawToCm(uint16LE(0))).toBe(60.0)
  })

  it('converts raw=100 to 70 cm', () => {
    // 100 * 0.1 + 60 = 70
    expect(profile.rawToCm(uint16LE(100))).toBeCloseTo(70.0, 1)
  })

  it('converts raw=600 to 120 cm', () => {
    expect(profile.rawToCm(uint16LE(600))).toBeCloseTo(120.0, 1)
  })

  it('round-trips cm through cmToRaw → rawToCm', () => {
    for (const h of [60, 75, 90, 105, 120]) {
      expect(profile.rawToCm(profile.cmToRaw!(h))).toBeCloseTo(h, 1)
    }
  })
})

// ── Profile field mapping ─────────────────────────────────────────────────────

describe('buildBleProfile — field mapping', () => {
  it('normalises UUIDs to lowercase with no dashes', () => {
    const p = buildBleProfile(base)
    expect(p.serviceUuid).toBe('99fa0001338a10248a49009c0215f78a')
    expect(p.charHeight).toBe('99fa0021338a10248a49009c0215f78a')
    expect(p.charMove).toBe('99fa0031338a10248a49009c0215f78a')
    expect(p.charControl).toBe('99fa0002338a10248a49009c0215f78a')
  })

  it('uses the provided name as the profile name', () => {
    const p = buildBleProfile({ ...base, name: 'MyDesk' })
    expect(p.name).toBe('MyDesk')
  })

  it('falls back to "Custom Desk" when name is empty', () => {
    const p = buildBleProfile({ ...base, name: '' })
    expect(p.name).toBe('Custom Desk')
  })

  it('populates matchNames from the provided name (lowercased)', () => {
    const p = buildBleProfile({ ...base, name: 'Idasen' })
    expect(p.matchNames).toContain('idasen')
  })

  it('passes through minHeight, maxHeight, standThreshold', () => {
    const p = buildBleProfile({ ...base, minHeight: 60, maxHeight: 125, standThreshold: 98 })
    expect(p.minHeight).toBe(60)
    expect(p.maxHeight).toBe(125)
    expect(p.standThreshold).toBe(98)
  })

  it('leaves charHeight undefined when the UUID is empty', () => {
    const p = buildBleProfile({ ...base, charHeight: '' })
    expect(p.charHeight).toBeUndefined()
  })
})
