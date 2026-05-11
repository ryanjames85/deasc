/**
 * driver.ts — DeskDriver interface
 *
 * Any desk transport (BLE, ESP32 REST, serial, etc.) implements this contract.
 * The IPC layer talks to DeskDriver only, so swapping transports requires no
 * changes to ipc.ts or the renderer.
 */

import { EventEmitter } from 'events'
import type { CustomDeskProfile } from '../shared/deskTypes'

export interface DeskDriver extends EventEmitter {
  readonly state: string
  readonly height: number
  readonly minHeight: number
  readonly maxHeight: number
  readonly standThreshold: number
  readonly isMock: boolean

  /** Initialise the transport (load native module, open socket, etc.) */
  init(): Promise<void>
  /**
   * Scan / connect. Pass a CustomDeskProfile when the user has manually
   * configured their desk; omit to auto-detect known profiles.
   */
  scan(profile?: CustomDeskProfile): Promise<void>

  moveTo(cm: number): Promise<void>
  moveUp(): void
  moveDown(): void
  stop(): Promise<void>
  /** Stop mock movement — no-op on real hardware drivers. */
  mockStop(): void
  disconnect(): void
}
