// Shared types used by both the main process and the renderer.
// No Node or browser imports — pure TypeScript.

export type HeightEncoding =
  | 'linak'    // uint16LE / 100 + 62.0  (LINAK / IKEA Idasen)
  | 'jiecang'  // data[3] raw cm byte    (Jiecang / Uplift)
  | 'linear'   // uint16LE * scale + offset  (user-configured)

export interface CustomDeskProfile {
  enabled: boolean
  /** Substring of the BLE peripheral's advertised name, e.g. "Idasen" */
  name: string
  /** BLE service UUID, with or without dashes */
  serviceUuid: string
  /** Height notify characteristic UUID */
  charHeight: string
  /** Move-to write characteristic UUID */
  charMove: string
  /** Wake / stop control write characteristic UUID */
  charControl: string
  minHeight: number       // cm
  maxHeight: number       // cm
  standThreshold: number  // cm — above this = standing
  heightEncoding: HeightEncoding
  /** 'linear' only: cm = uint16LE * heightScale + heightOffset */
  heightScale: number
  heightOffset: number
}

export const DEFAULT_CUSTOM_PROFILE: CustomDeskProfile = {
  enabled: false,
  name: '',
  serviceUuid: '',
  charHeight: '',
  charMove: '',
  charControl: '',
  minHeight: 62.0,
  maxHeight: 120.0,
  standThreshold: 95.0,
  heightEncoding: 'linak',
  heightScale: 0.01,
  heightOffset: 62.0,
}
