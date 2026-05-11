/**
 * voiceParser.ts — pure voice command parser, no DOM/React dependencies.
 *
 * Called with the portion of the transcript AFTER the wake word has been
 * stripped and trimmed.  Returns a typed action, or null if the command
 * isn't in the safe-word list.
 */

export type VoiceAction =
  | { type: 'moveTo';   height: number; label: string }
  | { type: 'moveUp' }
  | { type: 'moveDown' }
  | { type: 'stop' }

interface Preset {
  id: string
  type: string
  height: number
  label: string
}

export function parseVoiceCommand(
  cmd: string,       // already lowercased and trimmed, wake word removed
  presets: Preset[],
  standThreshold: number,
): VoiceAction | null {
  if (/\b(stand|standing|stand up|stand position)\b/.test(cmd)) {
    const p = presets.find(pr => pr.type === 'stand')
    return { type: 'moveTo', height: p ? p.height : standThreshold + 5, label: 'Stand' }
  }

  if (/\b(sit|sitting|sit down|sit position)\b/.test(cmd)) {
    const p = presets.find(pr => pr.type === 'sit')
    return { type: 'moveTo', height: p ? p.height : standThreshold - 20, label: 'Sit' }
  }

  if (/\b(stop|halt|cancel)\b/.test(cmd)) {
    return { type: 'stop' }
  }

  if (/\b(up|move up|go up|higher|raise)\b/.test(cmd)) {
    return { type: 'moveUp' }
  }

  if (/\b(down|move down|go down|lower)\b/.test(cmd)) {
    return { type: 'moveDown' }
  }

  // "position 2" / "preset 3"
  const numMatch = cmd.match(/\b(?:position|preset)\s+(\d+)/)
  if (numMatch) {
    const p = presets[parseInt(numMatch[1]) - 1]
    return p ? { type: 'moveTo', height: p.height, label: p.label } : null
  }

  // Preset by label name — lowest priority (word-boundary match to avoid false substring hits)
  const named = presets.find(pr => {
    const escaped = pr.label.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`\\b${escaped}\\b`).test(cmd)
  })
  if (named) return { type: 'moveTo', height: named.height, label: named.label }

  return null
}
