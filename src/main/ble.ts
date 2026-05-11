/**
 * ble.ts — LINAK / IKEA Idasen / Jiecang BLE driver
 *
 * Implements DeskDriver via noble BLE, with a mock fallback for dev/no-BLE.
 *
 * Built-in profiles (auto-detected):
 *   IKEA Idasen  — same LINAK GATT UUIDs, matched by name "idasen"
 *   LINAK        — 99fa0001 service, matched by name "linak" / "dpg" / "desk"
 *   Jiecang      — ffe0 service (serial), matched by name "uplift" / "jiecang" / etc.
 *
 * Custom profile (user-configured):
 *   Matched first; allows any BLE desk to work when auto-detection fails.
 *   The encoding type (linak / jiecang / linear) determines how raw BLE data
 *   is converted to centimetres.
 *
 * Transport contract: implements DeskDriver from driver.ts.
 * To add an ESP32/REST transport, create a new class that implements DeskDriver.
 */

import { EventEmitter } from 'events'
import type { DeskDriver } from './driver'
import type { CustomDeskProfile } from '../shared/deskTypes'

// ── Internal profile type (built-ins have functions; custom profiles are converted) ──

interface BleProfile {
  name: string
  matchNames: string[]      // lowercase substrings to match against peripheral name
  serviceUuid: string       // normalised: no dashes, lowercase
  charHeight?: string
  charMove?: string
  charControl?: string
  charSerial?: string       // single-char serial protocol (Jiecang)
  minHeight: number
  maxHeight: number
  standThreshold: number
  commands?: {
    wake?: Buffer
    stop?: Buffer
    up?: Buffer
    down?: Buffer
  }
  rawToCm: (data: Buffer) => number
  cmToRaw?: (cm: number) => Buffer
}

// ── Helper: strip dashes and lowercase a UUID ─────────────────────────────────────

function norm(uuid: string): string {
  return uuid.replace(/-/g, '').toLowerCase()
}

// ── LINAK/Idasen shared encoding ──────────────────────────────────────────────────

const linakRawToCm = (data: Buffer): number =>
  Math.round((data.readUInt16LE(0) / 100 + 62.0) * 10) / 10

const linakCmToRaw = (cm: number): Buffer => {
  const raw = Math.round((cm - 62.0) * 100)
  const buf = Buffer.alloc(4)
  buf.writeUInt16LE(raw, 0)
  buf.writeUInt16LE(raw, 2)
  return buf
}

const LINAK_COMMANDS = {
  wake: Buffer.from([0xff, 0x00]),
  stop: Buffer.from([0xff, 0x00]),
  up:   Buffer.from([0x47, 0x00]),
  down: Buffer.from([0x48, 0x00]),
}

const LINAK_CHARS = {
  charHeight:  '99fa0021338a10248a49009c0215f78a',
  charMove:    '99fa0031338a10248a49009c0215f78a',
  charControl: '99fa0002338a10248a49009c0215f78a',
}

// ── Built-in profiles ─────────────────────────────────────────────────────────────
//
// Discovery order matters: name matching is tried first across ALL profiles,
// then service-UUID matching. Put more-specific profiles (Idasen) before
// generic ones (LINAK) so that name 'idasen' wins over the service-UUID match.

const PROFILES: BleProfile[] = [
  {
    name: 'IKEA Idasen',
    matchNames: ['idasen'],
    serviceUuid: '99fa0001338a10248a49009c0215f78a',
    ...LINAK_CHARS,
    commands: LINAK_COMMANDS,
    rawToCm: linakRawToCm,
    cmToRaw: linakCmToRaw,
    minHeight: 62.0,
    maxHeight: 120.0,
    standThreshold: 95.0,
  },
  {
    name: 'LINAK',
    matchNames: ['linak', 'dpg', 'desk'],
    serviceUuid: '99fa0001338a10248a49009c0215f78a',
    ...LINAK_CHARS,
    commands: LINAK_COMMANDS,
    rawToCm: linakRawToCm,
    cmToRaw: linakCmToRaw,
    minHeight: 62.0,
    maxHeight: 120.0,
    standThreshold: 95.0,
  },
  {
    name: 'Jiecang / Uplift',
    matchNames: ['uplift', 'jiecang', 'autonomous', 'progressa', 'standing'],
    serviceUuid: 'ffe0',
    charSerial: 'ffe1',
    commands: {
      up:   Buffer.from([0xf1, 0xf1, 0x01, 0x00, 0x01, 0x7e]),
      down: Buffer.from([0xf1, 0xf1, 0x02, 0x00, 0x02, 0x7e]),
      stop: Buffer.from([0xf1, 0xf1, 0x2b, 0x00, 0x2b, 0x7e]),
    },
    rawToCm: (data) => {
      if (data.length >= 5 && data[0] === 0xf1) return data[3]
      return 72.0
    },
    minHeight: 62.0,
    maxHeight: 120.0,
    standThreshold: 95.0,
  },
]

// ── Convert a user CustomDeskProfile → internal BleProfile ───────────────────────

export function buildBleProfile(c: CustomDeskProfile): BleProfile {
  let rawToCm: (data: Buffer) => number
  let cmToRaw: ((cm: number) => Buffer) | undefined

  switch (c.heightEncoding) {
    case 'linak':
      rawToCm = linakRawToCm
      cmToRaw = linakCmToRaw
      break
    case 'jiecang':
      rawToCm = (data) => (data.length >= 5 && data[0] === 0xf1) ? data[3] : c.minHeight
      break
    case 'linear':
      rawToCm = (data) =>
        Math.round((data.readUInt16LE(0) * c.heightScale + c.heightOffset) * 10) / 10
      cmToRaw = (cm) => {
        const raw = Math.round((cm - c.heightOffset) / c.heightScale)
        const buf = Buffer.alloc(4)
        buf.writeUInt16LE(raw, 0)
        buf.writeUInt16LE(raw, 2)
        return buf
      }
      break
  }

  return {
    name: c.name || 'Custom Desk',
    matchNames: c.name ? [c.name.toLowerCase()] : [],
    serviceUuid: norm(c.serviceUuid),
    charHeight:  c.charHeight  ? norm(c.charHeight)  : undefined,
    charMove:    c.charMove    ? norm(c.charMove)    : undefined,
    charControl: c.charControl ? norm(c.charControl) : undefined,
    minHeight:      c.minHeight,
    maxHeight:      c.maxHeight,
    standThreshold: c.standThreshold,
    rawToCm,
    cmToRaw,
  }
}

// ── BLE Manager ───────────────────────────────────────────────────────────────────

class BleManager extends EventEmitter implements DeskDriver {
  private noble: any = null
  private activeProfile: BleProfile | null = null
  private _customProfile: CustomDeskProfile | null = null
  private peripheral: any = null
  private moveChar: any = null
  private controlChar: any = null
  private heightChar: any = null
  private _state: 'disconnected' | 'scanning' | 'connecting' | 'connected' = 'disconnected'
  private _height: number = 72.0
  private _useMock: boolean = false

  // Mock state
  private mockHeight: number = 72.0
  private mockMoving: 'up' | 'down' | null = null
  private mockTarget: number | null = null
  private mockInterval: ReturnType<typeof setInterval> | null = null

  get state(): string { return this._state }
  get height(): number { return this._height }
  get minHeight(): number { return this.activeProfile?.minHeight ?? 62.0 }
  get maxHeight(): number { return this.activeProfile?.maxHeight ?? 120.0 }
  get standThreshold(): number { return this.activeProfile?.standThreshold ?? 95.0 }
  get isMock(): boolean { return this._useMock }

  // ── Initialise noble ──────────────────────────────────────────────────────────

  async init(): Promise<void> {
    try {
      const nobleModule = await import('@stoprocent/noble')
      this.noble = nobleModule.default || nobleModule

      this.noble.on('stateChange', (state: string) => {
        this.emit('ble-state', state)
        if (state === 'poweredOn') this.emit('ready')
      })

      // Single consolidated discover handler — custom profile checked first
      this.noble.on('discover', (peripheral: any) => {
        const name     = (peripheral.advertisement?.localName ?? '').toLowerCase()
        const services = (peripheral.advertisement?.serviceUuids ?? []) as string[]

        // 1. Custom profile (user-configured) — highest priority
        if (this._customProfile?.enabled) {
          const c    = this._customProfile
          const svc  = norm(c.serviceUuid)
          const nm   = c.name.toLowerCase()
          const hit  = (svc && services.includes(svc)) || (nm && name.includes(nm))
          if (hit) {
            this.activeProfile = buildBleProfile(c)
            this.noble.stopScanning()
            this._connect(peripheral)
            return
          }
        }

        // 2. Built-in profiles — name match first (more specific), then service UUID
        const profile =
          PROFILES.find(p => p.matchNames.some(n => name.includes(n))) ??
          PROFILES.find(p => services.includes(p.serviceUuid))

        if (profile) {
          this.activeProfile = profile
          this.noble.stopScanning()
          this._connect(peripheral)
        }
      })

    } catch (err) {
      console.warn('[BLE] noble not available, falling back to mock:', err)
      this._startMock()
    }
  }

  // ── Scan ──────────────────────────────────────────────────────────────────────

  async scan(profile?: CustomDeskProfile): Promise<void> {
    if (!this.noble) { this._startMock(); return }

    this._customProfile = profile ?? null
    this._state = 'scanning'
    this.emit('state', this._state)

    // Collect all service UUIDs to scan for (de-duplicated)
    const uuids = [...new Set([
      ...PROFILES.map(p => p.serviceUuid),
      ...(profile?.enabled && profile.serviceUuid
        ? [norm(profile.serviceUuid)]
        : []),
    ])]

    this.noble.startScanning(uuids, false)

    setTimeout(() => {
      if (this._state === 'scanning') {
        this.noble.stopScanning()
        this._state = 'disconnected'
        this.emit('state', this._state)
        this.emit('scan-timeout')
      }
    }, 15000)
  }

  // ── Connect ───────────────────────────────────────────────────────────────────

  private async _connect(peripheral: any): Promise<void> {
    this._state = 'connecting'
    this.emit('state', this._state)
    this.peripheral = peripheral

    peripheral.on('disconnect', () => {
      this._state = 'disconnected'
      this.emit('state', this._state)
      this.emit('disconnected')
      setTimeout(() => this.scan(this._customProfile ?? undefined), 3000)
    })

    await peripheral.connectAsync()

    const profile = this.activeProfile!
    const uuids = [profile.charHeight, profile.charMove, profile.charControl, profile.charSerial]
      .filter(Boolean) as string[]

    const { characteristics } = await peripheral.discoverSomeServicesAndCharacteristicsAsync(
      [profile.serviceUuid],
      uuids,
    )

    this.heightChar  = null
    this.moveChar    = null
    this.controlChar = null

    for (const char of characteristics) {
      if (profile.charHeight  && char.uuid === profile.charHeight)  this.heightChar  = char
      if (profile.charMove    && char.uuid === profile.charMove)    this.moveChar    = char
      if (profile.charControl && char.uuid === profile.charControl) this.controlChar = char
      // Serial-protocol desks: one char handles all commands
      if (profile.charSerial  && char.uuid === profile.charSerial) {
        this.controlChar = char
        this.moveChar    = char
      }
    }

    if (this.heightChar) {
      this.heightChar.on('data', (data: Buffer) => {
        this._height = profile.rawToCm(data)
        this.emit('height', this._height)
      })
      await this.heightChar.subscribeAsync()
    }

    this._state = 'connected'
    this.emit('state', this._state)
    this.emit('connected', `${profile.name}: ${peripheral.advertisement?.localName ?? 'Desk'}`)
    this.emit('limits', {
      min: profile.minHeight,
      max: profile.maxHeight,
      standThreshold: profile.standThreshold,
    })
  }

  // ── Desk commands ─────────────────────────────────────────────────────────────

  async moveTo(targetCm: number): Promise<void> {
    if (this._useMock) { this._mockMoveTo(targetCm); return }
    if (!this.activeProfile) return
    if (this.controlChar && this.activeProfile.commands?.wake) {
      await this.controlChar.writeAsync(this.activeProfile.commands.wake, false)
    }
    if (this.moveChar && this.activeProfile.cmToRaw) {
      await this.moveChar.writeAsync(this.activeProfile.cmToRaw(targetCm), false)
    }
  }

  async stop(): Promise<void> {
    if (this._useMock) { this.mockMoving = null; this.mockTarget = null; return }
    if (this.controlChar && this.activeProfile?.commands?.stop) {
      await this.controlChar.writeAsync(this.activeProfile.commands.stop, false)
    }
  }

  moveUp(): void {
    if (this._useMock) { this.mockMoving = 'up'; return }
    if (this.controlChar && this.activeProfile?.commands?.up) {
      this.controlChar.writeAsync(this.activeProfile.commands.up, false)
    }
  }

  moveDown(): void {
    if (this._useMock) { this.mockMoving = 'down'; return }
    if (this.controlChar && this.activeProfile?.commands?.down) {
      this.controlChar.writeAsync(this.activeProfile.commands.down, false)
    }
  }

  mockStop(): void {
    this.mockMoving = null
    this.mockTarget = null
  }

  disconnect(): void {
    if (this.mockInterval) clearInterval(this.mockInterval)
    if (this.peripheral) this.peripheral.disconnect()
  }

  // ── Mock (dev / no-BLE fallback) ──────────────────────────────────────────────

  private _startMock(): void {
    this._useMock = true
    this.activeProfile = PROFILES.find(p => p.name === 'LINAK')!
    this._state = 'connected'
    this.emit('state', 'connected')
    this.emit('connected', 'Mock: Development Desk')
    this.emit('limits', { min: 62.0, max: 120.0, standThreshold: 95.0 })

    this.mockInterval = setInterval(() => {
      if (this.mockMoving === 'up') {
        this.mockHeight = Math.min(120, this.mockHeight + 0.4)
      } else if (this.mockMoving === 'down') {
        this.mockHeight = Math.max(62, this.mockHeight - 0.4)
      } else if (this.mockTarget !== null) {
        const diff = this.mockTarget - this.mockHeight
        if (Math.abs(diff) < 0.5) {
          this.mockHeight = this.mockTarget
          this.mockTarget = null
        } else {
          this.mockHeight += diff > 0 ? 0.4 : -0.4
        }
      }
      this._height = Math.round(this.mockHeight * 10) / 10
      this.emit('height', this._height)
    }, 50)
  }

  private _mockMoveTo(cm: number): void {
    this.mockMoving = null
    this.mockTarget = cm
  }
}

// Singleton — ipc.ts imports this
const bleManager: DeskDriver = new BleManager()
export default bleManager

export function getBleState(): string {
  return bleManager.state
}
