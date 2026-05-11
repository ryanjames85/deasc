import type { DeskAPI } from '../../preload/index'

declare global {
  interface Window {
    deskAPI: DeskAPI
  }
}
