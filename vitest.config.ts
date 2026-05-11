import { defineConfig } from 'vitest/config'
import { resolve } from 'path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/main/**', 'src/renderer/src/voiceParser.ts'],
      exclude: ['src/main/index.ts', 'src/main/tray.ts'],
    },
  },
  resolve: {
    alias: { '@shared': resolve(__dirname, 'src/shared') },
  },
})
