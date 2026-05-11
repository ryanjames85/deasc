import { describe, it, expect } from 'vitest'
import { parseVoiceCommand } from '../voiceParser'

// ── Fixtures ──────────────────────────────────────────────────────────────────

const PRESETS = [
  { id: 'sit',   type: 'sit',    height: 72.0,  label: 'Sit'      },
  { id: 'stand', type: 'stand',  height: 110.0, label: 'Stand'    },
  { id: '1',     type: 'accent', height: 85.0,  label: 'Preset 1' },
  { id: '2',     type: 'accent', height: 95.0,  label: 'Preset 2' },
  { id: '3',     type: 'accent', height: 105.0, label: 'Preset 3' },
]

const THRESHOLD = 95.0

// ── Stand commands ────────────────────────────────────────────────────────────

describe('stand commands', () => {
  it.each(['stand', 'standing', 'stand up', 'stand position'])(
    '"%s" moves to the stand preset height',
    (cmd) => {
      const action = parseVoiceCommand(cmd, PRESETS, THRESHOLD)
      expect(action).toMatchObject({ type: 'moveTo', height: 110.0, label: 'Stand' })
    }
  )

  it('falls back to threshold + 5 when no stand preset exists', () => {
    const action = parseVoiceCommand('stand', [], THRESHOLD)
    expect(action).toMatchObject({ type: 'moveTo', height: THRESHOLD + 5 })
  })
})

// ── Sit commands ──────────────────────────────────────────────────────────────

describe('sit commands', () => {
  it.each(['sit', 'sitting', 'sit down', 'sit position'])(
    '"%s" moves to the sit preset height',
    (cmd) => {
      const action = parseVoiceCommand(cmd, PRESETS, THRESHOLD)
      expect(action).toMatchObject({ type: 'moveTo', height: 72.0, label: 'Sit' })
    }
  )

  it('falls back to threshold - 20 when no sit preset exists', () => {
    const action = parseVoiceCommand('sit', [], THRESHOLD)
    expect(action).toMatchObject({ type: 'moveTo', height: THRESHOLD - 20 })
  })
})

// ── Position by number ────────────────────────────────────────────────────────

describe('position / preset by number', () => {
  it('"position 1" moves to the first preset', () => {
    expect(parseVoiceCommand('position 1', PRESETS, THRESHOLD))
      .toMatchObject({ type: 'moveTo', height: 72.0, label: 'Sit' })
  })

  it('"preset 3" moves to the third preset', () => {
    expect(parseVoiceCommand('preset 3', PRESETS, THRESHOLD))
      .toMatchObject({ type: 'moveTo', height: 85.0, label: 'Preset 1' })
  })

  it('returns null for an out-of-range preset number', () => {
    expect(parseVoiceCommand('position 99', PRESETS, THRESHOLD)).toBeNull()
  })
})

// ── Preset by label name ──────────────────────────────────────────────────────

describe('preset by label name', () => {
  it('matches a preset whose label appears in the command', () => {
    const presets = [
      ...PRESETS,
      { id: 'coffee', type: 'accent', height: 88.0, label: 'Coffee Break' },
    ]
    const action = parseVoiceCommand('go to coffee break', presets, THRESHOLD)
    expect(action).toMatchObject({ type: 'moveTo', height: 88.0, label: 'Coffee Break' })
  })
})

// ── Movement commands ─────────────────────────────────────────────────────────

describe('up / down commands', () => {
  it.each(['up', 'move up', 'go up', 'higher', 'raise'])(
    '"%s" returns moveUp',
    (cmd) => {
      expect(parseVoiceCommand(cmd, PRESETS, THRESHOLD)).toEqual({ type: 'moveUp' })
    }
  )

  it.each(['down', 'move down', 'go down', 'lower'])(
    '"%s" returns moveDown',
    (cmd) => {
      expect(parseVoiceCommand(cmd, PRESETS, THRESHOLD)).toEqual({ type: 'moveDown' })
    }
  )
})

// ── Stop command ──────────────────────────────────────────────────────────────

describe('stop command', () => {
  it.each(['stop', 'halt', 'cancel'])('"%s" stops movement', (cmd) => {
    expect(parseVoiceCommand(cmd, PRESETS, THRESHOLD)).toEqual({ type: 'stop' })
  })
})

// ── Unknown / unrecognised commands ──────────────────────────────────────────

describe('unrecognised commands', () => {
  it('returns null for random words', () => {
    expect(parseVoiceCommand('banana', PRESETS, THRESHOLD)).toBeNull()
  })

  it('returns null for an empty string', () => {
    expect(parseVoiceCommand('', PRESETS, THRESHOLD)).toBeNull()
  })

  it('returns null for a partial word that is not a whole-word match', () => {
    // "upset" contains "up" but should not match the moveUp rule
    expect(parseVoiceCommand('upset', PRESETS, THRESHOLD)).toBeNull()
  })

  it('returns null for "standing" embedded in another word', () => {
    // "outstanding" contains "standing" — should not match
    // (regression check: our regex uses \b word boundaries)
    expect(parseVoiceCommand('outstanding work', PRESETS, THRESHOLD)).toBeNull()
  })
})
