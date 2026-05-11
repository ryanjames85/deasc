import { useState, useEffect, useRef, useCallback, createContext, useContext } from 'react'
import { useDeskStore, Preset, HistoryPoint, DEFAULT_CUSTOM_PROFILE } from './stores/deskStore'
import type { CustomDeskProfile, HeightEncoding, KeybindAction, KeybindMap } from './stores/deskStore'
import { parseVoiceCommand } from './voiceParser'
import './styles/app.css'

// ── Theme palettes ─────────────────────────────────────────────────────────────
const DARK = {
  bg: '#0f1117', surface: '#181c27', surfaceHigh: '#1f2435',
  border: '#2a3045', borderHigh: '#3a4460',
  accent: '#8b5cf6', accentDim: '#2d1b54',
  sit: '#ff9f0a', sitDim: '#4a3010',
  stand: '#00d2ff', standDim: '#0a3a4a',
  text: '#e8ecf4', textMid: '#8892aa', textDim: '#4a5268',
  chartLine: '#00d2ff', inputBg: '#1f2435',
}
const LIGHT = {
  bg: '#f0f2f7', surface: '#ffffff', surfaceHigh: '#e8ecf5',
  border: '#d0d6e8', borderHigh: '#b0badc',
  accent: '#6366f1', accentDim: '#e0e7ff',
  sit: '#f59e0b', sitDim: '#fef3c7',
  stand: '#0ea5e9', standDim: '#e0f2fe',
  text: '#111827', textMid: '#4a5470', textDim: '#9098b0',
  chartLine: '#0ea5e9', inputBg: '#f4f6fb',
}
const HIGH_CONTRAST = {
  bg: '#000000', surface: '#111111', surfaceHigh: '#222222',
  border: '#ffffff', borderHigh: '#ffffff',
  accent: '#ffff00', accentDim: '#333300',
  sit: '#ff8000', sitDim: '#331a00',
  stand: '#00ffff', standDim: '#003333',
  text: '#ffffff', textMid: '#dddddd', textDim: '#aaaaaa',
  chartLine: '#ffffff', inputBg: '#000000',
}

type Theme = typeof DARK

// Write all theme colours to CSS custom properties on :root
function applyThemeVars(C: Theme) {
  const s = document.documentElement.style
  s.setProperty('--c-bg',          C.bg)
  s.setProperty('--c-surface',     C.surface)
  s.setProperty('--c-surface-high',C.surfaceHigh)
  s.setProperty('--c-border',      C.border)
  s.setProperty('--c-border-high', C.borderHigh)
  s.setProperty('--c-accent',      C.accent)
  s.setProperty('--c-accent-dim',  C.accentDim)
  s.setProperty('--c-sit',         C.sit)
  s.setProperty('--c-sit-dim',     C.sitDim)
  s.setProperty('--c-stand',       C.stand)
  s.setProperty('--c-text',        C.text)
  s.setProperty('--c-text-mid',    C.textMid)
  s.setProperty('--c-text-dim',    C.textDim)
  s.setProperty('--c-chart-line',  C.chartLine)
  s.setProperty('--c-input-bg',    C.inputBg)
}

const ThemeCtx = createContext<{ C: Theme }>({ C: DARK })
const useTheme = () => useContext(ThemeCtx)

// ── Focus trap ─────────────────────────────────────────────────────────────────
// Keeps keyboard focus inside a container (modal/panel) while it is active.
function useFocusTrap(ref: React.RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    if (!active || !ref.current) return
    const el = ref.current
    const focusable = () => Array.from(
      el.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
      )
    )
    focusable()[0]?.focus()
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const nodes = focusable()
      const first = nodes[0], last = nodes[nodes.length - 1]
      if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last?.focus() } }
      else            { if (document.activeElement === last)  { e.preventDefault(); first?.focus() } }
    }
    document.addEventListener('keydown', trap)
    return () => document.removeEventListener('keydown', trap)
  }, [active])
}

// ── Helpers ────────────────────────────────────────────────────────────────────
const fmt     = (h: number) => h.toFixed(1)
const fmtTime = (ms: number) => { const m = Math.floor(ms / 60000); const h = Math.floor(m / 60); return h > 0 ? `${h}h ${m % 60}m` : `${m}m` }
const fmtClock= (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const pCol    = (p: Preset, C: Theme) => p.type === 'sit' ? C.sit : p.type === 'stand' ? C.stand : C.accent

const NAV = ['Control', 'Presets', 'Schedule', 'History', 'Tracking']

// ── Keybind utilities ──────────────────────────────────────────────────────────
function buildCombo(e: KeyboardEvent): string {
  const mods: string[] = []
  if (e.ctrlKey)  mods.push('ctrl')
  if (e.altKey)   mods.push('alt')
  if (e.metaKey)  mods.push('meta')
  if (e.shiftKey) mods.push('shift')
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  return [...mods, key].join('+')
}

function matchesCombo(e: KeyboardEvent, combo: string): boolean {
  if (!combo) return false
  const parts = combo.split('+')
  const key   = parts[parts.length - 1]
  const mods  = parts.slice(0, -1)
  const eKey  = e.key.length === 1 ? e.key.toLowerCase() : e.key
  return eKey === key
    && e.ctrlKey  === mods.includes('ctrl')
    && e.altKey   === mods.includes('alt')
    && e.metaKey  === mods.includes('meta')
    && e.shiftKey === mods.includes('shift')
}

function formatCombo(combo: string): string {
  if (!combo) return ''
  return combo.split('+').map(p => {
    if (p === 'ctrl')  return 'Ctrl'
    if (p === 'alt')   return 'Alt'
    if (p === 'meta')  return '⌘'
    if (p === 'shift') return 'Shift'
    return p.length === 1 ? p.toUpperCase() : p
  }).join('+')
}

const KEYBIND_ACTIONS: { action: KeybindAction; label: string; group: string }[] = [
  { action: 'moveSit',        label: 'Move to Sit',      group: 'Desk'    },
  { action: 'moveStand',      label: 'Move to Stand',    group: 'Desk'    },
  { action: 'moveUp',         label: 'Move Up',          group: 'Desk'    },
  { action: 'moveDown',       label: 'Move Down',        group: 'Desk'    },
  { action: 'stop',           label: 'Stop',             group: 'Desk'    },
  { action: 'preset1',        label: 'Preset 1',         group: 'Presets' },
  { action: 'preset2',        label: 'Preset 2',         group: 'Presets' },
  { action: 'preset3',        label: 'Preset 3',         group: 'Presets' },
  { action: 'preset4',        label: 'Preset 4',         group: 'Presets' },
  { action: 'preset5',        label: 'Preset 5',         group: 'Presets' },
  { action: 'toggleSettings', label: 'Toggle Settings',  group: 'App'     },
  { action: 'toggleCompact',  label: 'Compact Mode',     group: 'App'     },
]

// ── Voice Commands ─────────────────────────────────────────────────────────────
function VoiceCommands() {
  const { voice, presets, moveTo, moveUp, moveDown, stopMove, standThreshold } = useDeskStore()
  const recognitionRef = useRef<any>(null)
  const [status, setStatus] = useState<'idle' | 'listening' | 'heard'>('idle')
  const [lastCmd, setLastCmd] = useState('')
  const handleRef = useRef<(transcript: string) => void>(() => {})

  useEffect(() => {
    const nick = voice.nickname.trim().toLowerCase() || 'desk'
    handleRef.current = (raw: string) => {
      const t = raw.toLowerCase().trim()
      if (!t.includes(nick)) return
      const cmd = t.slice(t.indexOf(nick) + nick.length).trim()
      if (!cmd) return
      const action = parseVoiceCommand(cmd, presets, standThreshold)
      if (!action) return
      const feedback = (label: string) => { setLastCmd(label); setStatus('heard'); setTimeout(() => setStatus('listening'), 2000) }
      switch (action.type) {
        case 'moveTo':  moveTo(action.height); feedback(action.label); break
        case 'stop':    stopMove(); feedback('Stop'); break
        case 'moveUp':  moveUp();  setTimeout(() => stopMove(), 1500); feedback('Moving up');   break
        case 'moveDown':moveDown();setTimeout(() => stopMove(), 1500); feedback('Moving down'); break
      }
    }
  }, [voice.nickname, presets, moveTo, moveUp, moveDown, stopMove, standThreshold])

  useEffect(() => {
    if (!voice.enabled) { recognitionRef.current?.stop(); setStatus('idle'); return }
    const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition
    if (!SR) { console.warn('[Voice] Web Speech API not available'); return }
    const r = new SR()
    r.continuous = true; r.interimResults = false; r.lang = 'en-US'
    recognitionRef.current = r
    r.onstart  = () => setStatus('listening')
    r.onresult = (e: any) => { const res = e.results[e.results.length - 1]; if (res.isFinal) handleRef.current(res[0].transcript) }
    r.onerror  = (e: any) => { if (e.error !== 'no-speech') console.warn('[Voice]', e.error) }
    r.onend    = () => { if (voice.enabled) { try { r.start() } catch {} } }
    r.start()
    return () => { r.onend = null; r.stop(); setStatus('idle') }
  }, [voice.enabled])

  if (!voice.enabled || status === 'idle') return null

  const nick = voice.nickname.trim() || 'desk'
  return (
    <div className="voice-badge" data-status={status}>
      <svg width={13} height={13} viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round"
        stroke={status === 'heard' ? '#fff' : 'var(--c-accent)'}>
        <rect x="9" y="2" width="6" height="11" rx="3" fill={status === 'heard' ? '#fff' : 'var(--c-accent-dim)'} />
        <path d="M5 10a7 7 0 0 0 14 0" />
        <line x1="12" y1="17" x2="12" y2="21" />
        <line x1="9"  y1="21" x2="15" y2="21" />
      </svg>
      <span className="voice-badge__text">
        {status === 'heard' ? lastCmd.toUpperCase() : nick.toUpperCase()}
      </span>
    </div>
  )
}

// ── Reminder System ────────────────────────────────────────────────────────────
function ReminderSystem() {
  const { height, reminders, standThreshold } = useDeskStore()
  const lastState    = useRef<'sit' | 'stand' | null>(null)
  const lastChangeTs = useRef<number>(Date.now())
  const notifiedIds  = useRef<Set<number>>(new Set())

  useEffect(() => {
    const cur = height > standThreshold ? 'stand' : 'sit'
    if (cur !== lastState.current) { lastState.current = cur; lastChangeTs.current = Date.now(); notifiedIds.current.clear() }
  }, [height])

  useEffect(() => {
    const t = setInterval(() => {
      const elapsed = (Date.now() - lastChangeTs.current) / 60000
      reminders.forEach(r => {
        if (!r.enabled || notifiedIds.current.has(r.id)) return
        if (lastState.current === 'sit'   && r.type === 'stand' && elapsed >= r.intervalMins) {
          window.deskAPI.notify('Time to stand!', `You've been sitting for ${Math.round(elapsed)} minutes.`)
          notifiedIds.current.add(r.id)
        }
        if (lastState.current === 'stand' && r.type === 'sit'   && elapsed >= r.intervalMins) {
          window.deskAPI.notify('Time to sit!', `You've been standing for ${Math.round(elapsed)} minutes.`)
          notifiedIds.current.add(r.id)
        }
      })
    }, 15000)
    return () => clearInterval(t)
  }, [reminders])

  return null
}

// ── SparkLine ──────────────────────────────────────────────────────────────────
function SparkLine({ data, width = 80, height: h = 24 }: { data: HistoryPoint[]; width?: number; height?: number }) {
  const { C } = useTheme()
  if (!data || data.length < 2) return null
  const min = Math.min(...data.map(d => d.h)), max = Math.max(...data.map(d => d.h)), range = max - min || 1
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * width},${h - ((d.h - min) / range) * h}`)
  return (
    <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} style={{ overflow: 'visible' }}>
      <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={C.chartLine} stopOpacity="0.3" />
        <stop offset="100%" stopColor={C.chartLine} stopOpacity="0" />
      </linearGradient></defs>
      <polygon points={`${pts[0]} ${pts.join(' ')} ${width},${h} 0,${h}`} fill="url(#sg)" />
      <polyline points={pts.join(' ')} fill="none" stroke={C.chartLine} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

// ── Height Gauge ───────────────────────────────────────────────────────────────
function HeightGauge({ height, moving, minH, maxH, standThreshold }: { height: number; moving: string | null; minH: number; maxH: number; standThreshold: number }) {
  const { C } = useTheme()
  const pct = ((height - minH) / (maxH - minH)) * 100
  const up  = height > standThreshold
  const sitPct   = ((Math.min(minH + (maxH - minH) * 0.17, maxH) - minH) / (maxH - minH)) * 100
  const standPct = ((Math.min(minH + (maxH - minH) * 0.83, maxH) - minH) / (maxH - minH)) * 100
  const fillColor = `linear-gradient(to top,${up ? C.accent : C.sit},${up ? '#7bbfff' : '#ffc96a'})`

  return (
    <div className="gauge-wrap">
      <div className="gauge-track">
        <div className="gauge-fill" style={{ height: `${pct}%`, background: fillColor }} />
        <div className="gauge-marker" style={{ bottom: `${sitPct}%`,   background: C.sit   }} />
        <div className="gauge-marker" style={{ bottom: `${standPct}%`, background: C.accent }} />
      </div>
      <div>
        <div className={`gauge-value${moving ? ' gauge-value--moving' : ''}`}>{fmt(height)}</div>
        <div className="gauge-unit" style={{ color: moving ? (up ? C.accent : C.sit) : undefined }}>
          CM {moving === 'up' ? '▲ RISING' : moving === 'down' ? '▼ LOWERING' : moving === 'auto' ? '→ MOVING' : up ? '● STANDING' : '● SITTING'}
        </div>
        <div className="gauge-range">{fmt(minH)} – {fmt(maxH)} cm</div>
      </div>
    </div>
  )
}

// ── BLE Status Card ────────────────────────────────────────────────────────────
function BleBadge({ status, deviceName, isMock, onScan }: { status: string; deviceName: string; isMock: boolean; onScan: () => void }) {
  const { C } = useTheme()
  const isConnected = status === 'connected'
  const isScanning  = status === 'scanning' || status === 'connecting'
  const stateColor  = isConnected ? C.accent : isScanning ? C.sit : C.textDim
  const stateLabel  = isConnected ? (isMock ? 'MOCK MODE' : 'CONNECTED')
    : status === 'scanning' ? 'SCANNING...' : status === 'connecting' ? 'CONNECTING...' : 'NO DEVICE'
  const deviceLabel = isConnected && deviceName ? deviceName : isScanning ? 'Looking for desk...' : 'No desk connected'

  return (
    <div className="ble-card" data-connected={isConnected}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <div className="ble-icon-wrap" data-connected={isConnected}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={stateColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5" />
            </svg>
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
              <div className="ble-state-dot" data-scanning={isScanning} style={{ background: stateColor }} />
              <span className="ble-label" style={{ color: stateColor }}>{stateLabel}</span>
            </div>
            <div className="ble-device-name" data-connected={isConnected}>{deviceLabel}</div>
          </div>
        </div>
        {isConnected ? (
          <div className="mono-sm">BLE</div>
        ) : (
          <button className="btn-scan" onClick={onScan} disabled={isScanning} title="Scan for Bluetooth desk">
            {isScanning ? '...' : 'SCAN'}
          </button>
        )}
      </div>
    </div>
  )
}

// ── Control Page ───────────────────────────────────────────────────────────────
function ControlPage() {
  const { C } = useTheme()
  const { height, moving, presets, bleStatus, deviceName, isMock, moveUp, moveDown, stopMove, moveTo, scan, customDeskProfile, minHeight, maxHeight, standThreshold } = useDeskStore()

  return (
    <div className="page" style={{ gap: 32 }}>
      <div className="card card--lg" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <HeightGauge height={height} moving={moving} minH={minHeight} maxH={maxHeight} standThreshold={standThreshold} />
        <div className="control-buttons">
          {([['up', '▲', C.accent, 'Move desk up'], ['stop', '■', null, 'Stop movement'], ['down', '▼', C.sit, 'Move desk down']] as const).map(([dir, icon, col, tip]) => (
            <button key={dir}
              title={tip}
              className={`btn-control${dir === 'stop' ? ' btn-control--stop' : ''}`}
              data-active={moving === dir}
              style={moving === dir ? { background: col!, borderColor: col!, boxShadow: `0 0 20px ${col}44` } : undefined}
              onMouseDown={e => {
                if (dir === 'up') moveUp(); else if (dir === 'down') moveDown()
                ;(e.currentTarget as HTMLButtonElement).style.animation = 'navPop 0.2s cubic-bezier(0.4,0,0.2,1)'
              }}
              onMouseUp={dir !== 'stop' ? stopMove : undefined}
              onClick={dir === 'stop' ? stopMove : undefined}
              onAnimationEnd={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'none' }}
              onMouseLeave={() => { if (dir !== 'stop') stopMove() }}
            >{icon}</button>
          ))}
        </div>
      </div>

      <div>
        <div className="section-label" style={{ marginBottom: 12 }}>QUICK PRESETS</div>
        <div className="presets-grid">
          {presets.map(p => {
            const col = pCol(p, C)
            return (
              <button key={p.id}
                className="btn-preset"
                style={{ '--preset-col': col } as React.CSSProperties}
                onClick={() => moveTo(p.height)}
                title={`Move to ${p.label} (${p.height} cm)`}
                onMouseDown={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'navPop 0.2s cubic-bezier(0.4,0,0.2,1)' }}
                onAnimationEnd={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'none' }}
              >
                <div className="preset-dot" style={{ background: col }} />
                <div>
                  <div className="preset-name">{p.label}</div>
                  <div className="preset-height">{fmt(p.height)} cm</div>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <BleBadge status={bleStatus} deviceName={deviceName} isMock={isMock} onScan={() => scan(customDeskProfile)} />
    </div>
  )
}

// ── Presets Page ───────────────────────────────────────────────────────────────
function PresetsPage() {
  const { C } = useTheme()
  const { presets, height: currentHeight, moveTo, savePreset, minHeight, maxHeight } = useDeskStore()
  const [editing, setEditing] = useState<string | null>(null)
  const [editVal, setEditVal] = useState<{ label: string; height: number | string }>({ label: '', height: 0 })
  const startEdit = (p: Preset) => { setEditing(p.id); setEditVal({ label: p.label, height: p.height }) }
  const save = async (p: Preset) => { await savePreset({ ...p, label: editVal.label, height: parseFloat(String(editVal.height)) || p.height }); setEditing(null) }

  return (
    <div className="presets-page">
      <div className="section-label" style={{ marginBottom: 12 }}>PRESET MANAGER</div>
      {presets.map(p => {
        const col = pCol(p, C)
        return (
          <div key={p.id} className="preset-card" data-editing={editing === p.id}
            style={editing === p.id ? { '--preset-col': col } as React.CSSProperties : undefined}>
            {editing === p.id ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <input className="field-input" value={editVal.label}
                  onChange={e => setEditVal(v => ({ ...v, label: e.target.value }))} />
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input className="field-input field-input--mono field-input--num" type="number"
                    value={editVal.height} step="0.5" min={minHeight} max={maxHeight}
                    onChange={e => setEditVal(v => ({ ...v, height: e.target.value }))} />
                  <span style={{ color: 'var(--c-text-mid)', fontSize: 13 }}>cm</span>
                  <button className="btn-use-height"
                    onClick={() => setEditVal(v => ({ ...v, height: Math.round(currentHeight * 10) / 10 }))}>
                    USE {fmt(currentHeight)}
                  </button>
                </div>
                <div className="btn-row">
                  <button className="btn-primary" style={{ background: col }} onClick={() => save(p)}>Save</button>
                  <button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div className="preset-dot preset-dot--lg" style={{ background: col }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 500, fontSize: 14, color: 'var(--c-text)' }}>{p.label}</div>
                  <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 12, color: 'var(--c-text-mid)', marginTop: 2 }}>{fmt(p.height)} cm</div>
                </div>
                <button className="btn-go" onClick={() => moveTo(p.height)}>GO</button>
                <button className="btn-edit-icon" onClick={() => startEdit(p)}>✎</button>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Schedule Page ──────────────────────────────────────────────────────────────
function SchedulePage() {
  const { C } = useTheme()
  const { reminders, setReminders } = useDeskStore()
  const [adding, setAdding] = useState(false)
  const [newR, setNewR] = useState<{ label: string; intervalMins: number; type: 'sit' | 'stand' }>({ label: '', intervalMins: 60, type: 'stand' })
  const toggle = (id: number) => setReminders(reminders.map(r => r.id === id ? { ...r, enabled: !r.enabled } : r))
  const remove = (id: number) => setReminders(reminders.filter(r => r.id !== id))
  const add = () => { setReminders([...reminders, { ...newR, id: Date.now(), enabled: true }]); setAdding(false); setNewR({ label: '', intervalMins: 60, type: 'stand' }) }

  return (
    <div className="page" style={{ gap: 14 }}>
      <div className="section-label" style={{ marginBottom: 4 }}>SIT/STAND REMINDERS</div>
      {reminders.map(r => (
        <div key={r.id} className="reminder-card" data-enabled={r.enabled}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="preset-dot" style={{ background: r.type === 'stand' ? C.accent : C.sit }} />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--c-text)' }}>{r.label}</div>
              <div style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: 'var(--c-text-mid)', marginTop: 3 }}>Every {r.intervalMins}min</div>
            </div>
            <button className="btn-toggle-pill" data-on={r.enabled} onClick={() => toggle(r.id)}>
              {r.enabled ? 'ON' : 'OFF'}
            </button>
            <button className="btn-remove" onClick={() => remove(r.id)} title="Remove reminder">×</button>
          </div>
        </div>
      ))}
      {adding ? (
        <div className="card card--body card--md" style={{ border: '1px solid var(--c-accent)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input className="field-input" placeholder="Reminder label" value={newR.label}
            onChange={e => setNewR(v => ({ ...v, label: e.target.value }))} />
          <div style={{ display: 'flex', gap: 8 }}>
            <select className="field-input" style={{ flex: 1 }} value={newR.type}
              onChange={e => setNewR(v => ({ ...v, type: e.target.value as 'sit' | 'stand' }))}>
              <option value="stand">Stand reminder</option>
              <option value="sit">Sit reminder</option>
            </select>
            <input className="field-input field-input--mono field-input--num" type="number"
              value={newR.intervalMins} min="5" max="240"
              onChange={e => setNewR(v => ({ ...v, intervalMins: parseInt(e.target.value) || 60 }))} />
            <span style={{ alignSelf: 'center', color: 'var(--c-text-mid)', fontSize: 12 }}>min</span>
          </div>
          <div className="btn-row">
            <button className="btn-primary" style={{ background: 'var(--c-accent)' }} onClick={add}>Add</button>
            <button className="btn-secondary" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn-add" onClick={() => setAdding(true)}>+ Add reminder</button>
      )}
    </div>
  )
}

// ── History Page ───────────────────────────────────────────────────────────────
function HistoryPage() {
  const { C } = useTheme()
  const { history, minHeight, maxHeight } = useDeskStore()
  const canvasRef  = useRef<HTMLCanvasElement>(null)
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || history.length < 2) return
    const ctx = canvas.getContext('2d')!
    const W = canvas.width, H = canvas.height
    const pad = { t: 20, r: 16, b: 32, l: 48 }, w = W - pad.l - pad.r, h = H - pad.t - pad.b
    ctx.clearRect(0, 0, W, H)
    const minH = Math.floor(minHeight) - 2, maxH = Math.ceil(maxHeight) + 2
    const xS = (i: number) => pad.l + (i / (history.length - 1)) * w
    const yS = (v: number) => pad.t + h - ((v - minH) / (maxH - minH)) * h
    const gridStep = Math.round((maxHeight - minHeight) / 5 / 5) * 5 || 10
    const gridLines: number[] = []
    for (let v = Math.ceil(minHeight / gridStep) * gridStep; v <= maxHeight; v += gridStep) gridLines.push(v)
    gridLines.forEach(v => {
      ctx.beginPath(); ctx.strokeStyle = C.border; ctx.lineWidth = 1; ctx.setLineDash([3, 6])
      ctx.moveTo(pad.l, yS(v)); ctx.lineTo(pad.l + w, yS(v)); ctx.stroke(); ctx.setLineDash([])
      ctx.fillStyle = C.textDim; ctx.font = "10px 'DM Mono',monospace"; ctx.fillText(`${v}`, 4, yS(v) + 4)
    })
    ctx.beginPath(); ctx.moveTo(xS(0), yS(history[0].h))
    history.forEach((d, i) => ctx.lineTo(xS(i), yS(d.h)))
    ctx.lineTo(xS(history.length - 1), pad.t + h); ctx.lineTo(pad.l, pad.t + h); ctx.closePath()
    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + h)
    grad.addColorStop(0, C.chartLine + '44'); grad.addColorStop(1, C.chartLine + '00')
    ctx.fillStyle = grad; ctx.fill()
    ctx.beginPath(); ctx.strokeStyle = C.chartLine; ctx.lineWidth = 2; ctx.lineJoin = 'round'
    history.forEach((d, i) => i === 0 ? ctx.moveTo(xS(i), yS(d.h)) : ctx.lineTo(xS(i), yS(d.h))); ctx.stroke()
    if (hoveredIdx !== null && history[hoveredIdx]) {
      const d = history[hoveredIdx]
      ctx.beginPath(); ctx.arc(xS(hoveredIdx), yS(d.h), 5, 0, Math.PI * 2)
      ctx.fillStyle = C.accent; ctx.fill(); ctx.strokeStyle = C.bg; ctx.lineWidth = 2; ctx.stroke()
    }
    const step = Math.max(1, Math.floor(history.length / 5))
    history.forEach((d, i) => {
      if (i % step === 0 || i === history.length - 1) {
        ctx.fillStyle = C.textDim; ctx.font = "9px 'DM Mono',monospace"; ctx.fillText(fmtClock(d.ts), xS(i) - 16, H - 6)
      }
    })
  }, [history, hoveredIdx, C])

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect()
    const x = e.clientX - rect.left, w = canvasRef.current!.width - 64
    setHoveredIdx(Math.max(0, Math.min(history.length - 1, Math.round(((x - 48) / w) * (history.length - 1)))))
  }, [history.length])

  const hovered = hoveredIdx !== null ? history[hoveredIdx] : null
  return (
    <div className="page" style={{ gap: 16 }}>
      <div className="section-label">HEIGHT HISTORY</div>
      <div className="card card--md" style={{ padding: '16px 12px' }}>
        {history.length < 2 ? (
          <div className="history-empty">Move the desk to start recording history</div>
        ) : (
          <>
            {hovered && <div className="history-tooltip">{fmtClock(hovered.ts)} → {fmt(hovered.h)} cm</div>}
            <canvas ref={canvasRef} width={340} height={180} style={{ width: '100%', height: 'auto', cursor: 'crosshair' }}
              onMouseMove={handleMouseMove} onMouseLeave={() => setHoveredIdx(null)} />
          </>
        )}
      </div>
      <div className="stat-grid-3">
        {[
          { label: 'Min',    value: history.length ? `${fmt(Math.min(...history.map(d => d.h)))} cm` : '—' },
          { label: 'Max',    value: history.length ? `${fmt(Math.max(...history.map(d => d.h)))} cm` : '—' },
          { label: 'Points', value: history.length },
        ].map(s => (
          <div key={s.label} className="stat-card">
            <div className="stat-label">{s.label}</div>
            <div className="stat-value">{s.value}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Tracking Page ──────────────────────────────────────────────────────────────
function TrackingPage() {
  const { C } = useTheme()
  const { tracking, refreshTracking } = useDeskStore()
  useEffect(() => { refreshTracking() }, [])
  const { standMins, sitMins, goal } = tracking
  const total    = standMins + sitMins
  const standPct = total > 0 ? (standMins / total) * 100 : 0
  const goalPct  = Math.min(100, (standMins / goal) * 100)
  const r        = 40, circ = 2 * Math.PI * r

  return (
    <div className="page" style={{ gap: 16 }}>
      <div className="section-label">TODAY'S TRACKING</div>
      <div className="card card--md" style={{ padding: 24, display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
        <div style={{ flexShrink: 0, margin: '0 auto' }}>
          <svg width={100} height={100} viewBox="0 0 100 100">
            <circle cx="50" cy="50" r={r} fill="none" stroke={C.border} strokeWidth="8" />
            <circle cx="50" cy="50" r={r} fill="none" stroke={C.accent} strokeWidth="8"
              strokeDasharray={circ} strokeDashoffset={circ * (1 - goalPct / 100)}
              strokeLinecap="round" transform="rotate(-90 50 50)" style={{ transition: 'stroke-dashoffset 0.5s ease' }} />
            <text x="50" y="46" textAnchor="middle" fill={C.text} fontSize="18" fontFamily="'Syne',sans-serif" fontWeight="800">{Math.round(goalPct)}%</text>
            <text x="50" y="62" textAnchor="middle" fill={C.textMid} fontSize="9" fontFamily="'DM Mono',monospace">of goal</text>
          </svg>
        </div>
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ fontFamily: "'Syne',sans-serif", fontSize: 22, fontWeight: 800, color: 'var(--c-text)' }}>{fmtTime(standMins * 60000)}</div>
          <div className="mono-sm" style={{ marginTop: 2, letterSpacing: '0.08em' }}>STANDING TODAY</div>
          <div className="mono-sm" style={{ marginTop: 8 }}>Goal: {fmtTime(goal * 60000)}</div>
        </div>
      </div>

      <div className="card card--md" style={{ padding: '18px 20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
          <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: C.sit }}>SIT {fmtTime(sitMins * 60000)}</span>
          <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: C.accent }}>STAND {fmtTime(standMins * 60000)}</span>
        </div>
        <div className="tracking-bar-bg">
          <div className="tracking-bar-fill" style={{ width: `${standPct}%` }} />
        </div>
      </div>

      <div className="stat-grid-2">
        {[
          { label: 'Active time',    value: fmtTime(total * 60000),                     color: 'var(--c-text)'   },
          { label: 'Sessions',       value: String(Math.max(1, Math.round(total / 30))), color: 'var(--c-text)'   },
          { label: 'Longest stand',  value: '—',                                         color: 'var(--c-accent)' },
          { label: 'Longest sit',    value: '—',                                         color: 'var(--c-sit)'    },
        ].map(s => (
          <div key={s.label} className="stat-card">
            <div className="stat-label">{s.label.toUpperCase()}</div>
            <div className="stat-value" style={{ color: s.color }}>{s.value}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Icons ──────────────────────────────────────────────────────────────────────
function CogIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      style={{ transition: 'transform 0.3s cubic-bezier(0.4,0,0.2,1), color 0.3s' }}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

function TrayIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="3" y1="9" x2="21" y2="9" />
      <line x1="9" y1="9" x2="9" y2="21" />
    </svg>
  )
}

// ── Window chrome buttons (frameless) ──────────────────────────────────────────
function WindowChrome() {
  if (!window.deskAPI) return null
  return (
    <div className="window-chrome">
      {[
        { label: '−', cls: 'btn-chrome btn-chrome--min', action: () => window.deskAPI.minimise(),    title: 'Minimise' },
        { label: '×', cls: 'btn-chrome btn-chrome--close', action: () => window.deskAPI.closeToTray(), title: 'Close to tray' },
      ].map(b => (
        <button key={b.label} className={b.cls} onClick={b.action} title={b.title}
          onMouseDown={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'navPop 0.2s cubic-bezier(0.4,0,0.2,1)' }}
          onAnimationEnd={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'none' }}>
          {b.label}
        </button>
      ))}
    </div>
  )
}

// ── Voice Settings Section ─────────────────────────────────────────────────────
const VOICE_COMMANDS = [
  { cmd: 'stand / sit',   desc: 'Move to stand or sit preset' },
  { cmd: 'position 1–5', desc: 'Move to preset by number'    },
  { cmd: 'up / down',    desc: 'Nudge for 1.5 seconds'       },
  { cmd: 'stop',         desc: 'Stop movement immediately'   },
]

function VoiceSettingsSection() {
  const { voice, setVoice } = useDeskStore()
  const nick = voice.nickname.trim() || 'desk'
  const on   = voice.enabled

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="settings-section-label" style={{ marginBottom: 0 }}>VOICE COMMANDS</div>

      <button className="btn-toggle-card" data-on={on} onClick={() => setVoice({ ...voice, enabled: !on })}>
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round"
          stroke={on ? 'var(--c-accent)' : 'var(--c-text-dim)'}>
          <rect x="9" y="2" width="6" height="11" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0" />
          <line x1="12" y1="17" x2="12" y2="21" />
          <line x1="9"  y1="21" x2="15" y2="21" />
        </svg>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: on ? 'var(--c-accent)' : 'var(--c-text)' }}>Voice Control</div>
          <div className="mono-sm" style={{ marginTop: 2 }}>
            {on ? `Listening for "${nick}"` : 'Off by default — uses device microphone'}
          </div>
        </div>
        <div className="toggle-track" data-on={on}><div className="toggle-thumb" data-on={on} /></div>
      </button>

      <div>
        <div className="field-label" style={{ marginBottom: 4 }}>WAKE WORD / NICKNAME</div>
        <input className="field-input" style={{ width: '100%' }}
          value={voice.nickname} onChange={e => setVoice({ ...voice, nickname: e.target.value })} placeholder="desk" />
        <div className="mono-sm" style={{ marginTop: 4 }}>
          Say this word before every command, e.g.{' '}
          <span style={{ color: 'var(--c-accent)' }}>"{nick} stand"</span>
        </div>
      </div>

      <div className="voice-cmd-table">
        <div className="voice-cmd-table__header">COMMANDS</div>
        {VOICE_COMMANDS.map(({ cmd, desc }) => (
          <div key={cmd} className="voice-cmd-row">
            <span className="voice-cmd-row__cmd">{nick} {cmd}</span>
            <span className="voice-cmd-row__desc">{desc}</span>
          </div>
        ))}
        <div className="voice-cmd-footer">Requires microphone permission. Speech processed by browser engine.</div>
      </div>
    </div>
  )
}

// ── Custom Desk Profile Form ───────────────────────────────────────────────────
const ENCODING_OPTIONS: { value: HeightEncoding; label: string; hint: string }[] = [
  { value: 'linak',   label: 'LINAK / IKEA Idasen', hint: 'uint16LE ÷ 100 + 62 cm'       },
  { value: 'jiecang', label: 'Jiecang / Uplift',    hint: 'byte[3] raw cm'               },
  { value: 'linear',  label: 'Linear (custom)',      hint: 'uint16LE × scale + offset cm' },
]

function CustomDeskProfileForm({ profile, onChange }: { profile: CustomDeskProfile; onChange: (p: CustomDeskProfile) => Promise<void> }) {
  const set = (patch: Partial<CustomDeskProfile>) => onChange({ ...profile, ...patch })
  const on = profile.enabled

  return (
    <div>
      <button className="btn-toggle-card" data-on={on} style={{ marginBottom: 12 }}
        onClick={() => set({ enabled: !on })}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: on ? 'var(--c-accent)' : 'var(--c-text)' }}>Custom Desk Profile</div>
          <div className="mono-sm" style={{ marginTop: 2 }}>
            {on ? 'Active — used when SCAN is pressed' : 'Enable to configure an unrecognised desk'}
          </div>
        </div>
        <div className="toggle-track" data-on={on}><div className="toggle-thumb" data-on={on} /></div>
      </button>

      {on && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="sub-section-label">IDENTITY</div>
          <div className="profile-grid-2">
            <div>
              <div className="field-label">DEVICE NAME CONTAINS</div>
              <input className="field-input field-input--sm" style={{ width: '100%' }}
                value={profile.name} onChange={e => set({ name: e.target.value })} placeholder="e.g. Idasen" />
            </div>
            <div>
              <div className="field-label">SERVICE UUID</div>
              <input className="field-input field-input--sm" style={{ width: '100%' }}
                value={profile.serviceUuid} onChange={e => set({ serviceUuid: e.target.value })} placeholder="e.g. ffe0" />
            </div>
          </div>

          <div className="sub-section-label">CHARACTERISTICS</div>
          {([
            ['HEIGHT NOTIFY', 'charHeight',  'e.g. 99fa0021-...'],
            ['MOVE-TO WRITE', 'charMove',    'e.g. 99fa0031-...'],
            ['CONTROL WRITE', 'charControl', 'e.g. 99fa0002-...'],
          ] as [string, keyof CustomDeskProfile, string][]).map(([lbl, key, ph]) => (
            <div key={key}>
              <div className="field-label">{lbl}</div>
              <input className="field-input field-input--sm field-input--mono" style={{ width: '100%' }}
                value={profile[key] as string} onChange={e => set({ [key]: e.target.value })} placeholder={ph} />
            </div>
          ))}

          <div className="sub-section-label">HEIGHT RANGE (CM)</div>
          <div className="profile-grid-3">
            {([['MIN', 'minHeight'], ['MAX', 'maxHeight'], ['THRESHOLD', 'standThreshold']] as [string, keyof CustomDeskProfile][]).map(([lbl, key]) => (
              <div key={key}>
                <div className="field-label">{lbl}</div>
                <input className="field-input field-input--sm field-input--num" style={{ width: '100%' }}
                  type="number" value={profile[key] as number} step="0.5"
                  onChange={e => set({ [key]: parseFloat(e.target.value) || 0 })} />
              </div>
            ))}
          </div>

          <div className="sub-section-label">HEIGHT ENCODING</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {ENCODING_OPTIONS.map(opt => {
              const sel = profile.heightEncoding === opt.value
              return (
                <button key={opt.value} className="btn-option" data-selected={sel}
                  onClick={() => set({ heightEncoding: opt.value })}>
                  <span style={{ fontSize: 12, fontWeight: 500, color: sel ? 'var(--c-accent)' : 'var(--c-text)' }}>{opt.label}</span>
                  <span className="mono-sm">{opt.hint}</span>
                </button>
              )
            })}
          </div>

          {profile.heightEncoding === 'linear' && (
            <div className="profile-grid-2" style={{ marginTop: 2 }}>
              <div>
                <div className="field-label">SCALE (raw → cm)</div>
                <input className="field-input field-input--sm field-input--num" style={{ width: '100%' }}
                  type="number" value={profile.heightScale} step="0.001"
                  onChange={e => set({ heightScale: parseFloat(e.target.value) || 0 })} />
              </div>
              <div>
                <div className="field-label">OFFSET (cm)</div>
                <input className="field-input field-input--sm field-input--num" style={{ width: '100%' }}
                  type="number" value={profile.heightOffset} step="0.5"
                  onChange={e => set({ heightOffset: parseFloat(e.target.value) || 0 })} />
              </div>
            </div>
          )}

          <div className="label-sm">After saving, press SCAN on the Control page to connect.</div>

          <button className="btn-reset" onClick={() => onChange(DEFAULT_CUSTOM_PROFILE)}>
            RESET TO DEFAULTS
          </button>
        </div>
      )}
    </div>
  )
}

// ── Keybinds Settings Section ─────────────────────────────────────────────────
function KeybindsSection() {
  const { keybinds, setKeybinds } = useDeskStore()
  const [recording, setRecording] = useState<KeybindAction | null>(null)

  const setCombo = (action: KeybindAction, combo: string) => {
    setKeybinds({ ...keybinds, [action]: combo })
  }

  const clearCombo = (action: KeybindAction) => {
    const { [action]: _, ...rest } = keybinds
    setKeybinds(rest as KeybindMap)
  }

  // Capture key combo while recording
  useEffect(() => {
    if (!recording) return
    const handle = (e: KeyboardEvent) => {
      if (['Control', 'Alt', 'Meta', 'Shift'].includes(e.key)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      setCombo(recording, buildCombo(e))
      setRecording(null)
    }
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setRecording(null) }
    }
    document.addEventListener('keydown', handle, { capture: true })
    document.addEventListener('keydown', cancel, { capture: true })
    return () => {
      document.removeEventListener('keydown', handle, { capture: true })
      document.removeEventListener('keydown', cancel, { capture: true })
    }
  }, [recording, keybinds])

  const groups = ['Desk', 'Presets', 'App']

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="settings-section-label">KEYBOARD SHORTCUTS</div>
      {groups.map(group => (
        <div key={group}>
          <div className="sub-section-label" style={{ marginBottom: 6 }}>{group.toUpperCase()}</div>
          <div className="keybind-list">
            {KEYBIND_ACTIONS.filter(a => a.group === group).map(({ action, label }) => {
              const combo       = keybinds[action] ?? ''
              const isRecording = recording === action
              const conflict    = combo
                ? KEYBIND_ACTIONS.find(a => a.action !== action && keybinds[a.action] === combo)
                : undefined
              return (
                <div key={action} className="keybind-row">
                  <span className="keybind-row__label">{label}</span>
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    <button
                      className={`keybind-btn${isRecording ? ' keybind-btn--recording' : ''}${conflict ? ' keybind-btn--conflict' : ''}`}
                      onClick={() => isRecording ? setRecording(null) : setRecording(action)}
                      title={conflict ? `Conflicts with "${conflict.label}"` : isRecording ? 'Press a key combo (Esc to cancel)' : 'Click to record shortcut'}
                    >
                      {isRecording
                        ? 'Press keys…'
                        : combo
                          ? <kbd>{formatCombo(combo)}</kbd>
                          : <span className="keybind-btn__empty">—</span>
                      }
                    </button>
                    {combo && !isRecording && (
                      <button className="keybind-clear" onClick={() => clearCombo(action)} title="Clear shortcut">×</button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <div className="label-sm">Click a cell to record. Esc cancels. Conflicts shown in orange.</div>
    </div>
  )
}

// ── Settings Panel ─────────────────────────────────────────────────────────────
const THEME_OPTIONS = [
  { id: 'dark',   label: 'Dark',   icon: '🌙', desc: 'Dark background, easy on the eyes' },
  { id: 'light',  label: 'Light',  icon: '☀️', desc: 'Bright theme for well-lit rooms'   },
  { id: 'system', label: 'System', icon: '💻', desc: 'Follows your OS preference'         },
] as const

function SettingsPanel({ onClose, triggerRef }: { onClose: () => void; triggerRef: React.RefObject<HTMLButtonElement | null> }) {
  const { C } = useTheme()
  const {
    themePref, setThemePref, height, moving, accessibility, setAccessibility,
    customDeskProfile, setCustomDeskProfile, deviceName, bleStatus, isMock,
    minHeight, maxHeight, standThreshold,
  } = useDeskStore()
  const minH = minHeight, maxH = maxHeight
  const pct      = ((height - minH) / (maxH - minH)) * 100
  const barColor = height > standThreshold ? C.accent : C.sit
  const toggleAcc = (key: keyof typeof accessibility) => setAccessibility({ [key]: !accessibility[key] })

  const panelRef = useRef<HTMLDivElement>(null)
  useFocusTrap(panelRef, true)

  useEffect(() => {
    const handle = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handle)
    return () => {
      document.removeEventListener('keydown', handle)
      triggerRef.current?.focus()  // return focus to the button that opened the panel
    }
  }, [onClose])

  return (
    <>
      <div className="settings-overlay" onClick={onClose} />
      <div className="settings-panel" ref={panelRef} role="dialog" aria-modal="true" aria-label="Settings">
        <div className="settings-header">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <div>
              <div style={{ fontFamily: "'Syne',sans-serif", fontSize: 16, fontWeight: 700, color: 'var(--c-text)' }}>Settings</div>
              <div className="mono-sm" style={{ letterSpacing: '0.1em', marginTop: 2 }}>DEASC</div>
            </div>
            <button className="btn-settings-close" onClick={onClose} title="Close settings">×</button>
          </div>
          <div className="settings-live-strip">
            <div style={{ position: 'relative', width: 4, height: 36, background: 'var(--c-border)', borderRadius: 2, flexShrink: 0 }}>
              <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: `${pct}%`, background: barColor, borderRadius: 2, transition: 'height 0.08s linear' }} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                <span style={{ fontFamily: "'Syne',sans-serif", fontSize: 26, fontWeight: 800, color: 'var(--c-text)', letterSpacing: '-1px', lineHeight: 1 }}>{fmt(height)}</span>
                <span style={{ fontFamily: "'DM Mono',monospace", fontSize: 11, color: 'var(--c-text-mid)' }}>cm</span>
              </div>
              <div className="mono-sm" style={{ color: moving ? barColor : undefined, marginTop: 3, letterSpacing: '0.08em' }}>
                {moving === 'up' ? '▲ RISING' : moving === 'down' ? '▼ LOWERING' : moving === 'auto' ? '→ MOVING' : height > standThreshold ? '● STANDING' : '● SITTING'}
              </div>
            </div>
            <div style={{ width: 48, height: 4, background: 'var(--c-border)', borderRadius: 2, overflow: 'hidden', flexShrink: 0 }}>
              <div style={{ height: '100%', width: `${pct}%`, background: barColor, borderRadius: 2, transition: 'width 0.08s linear' }} />
            </div>
          </div>
        </div>

        <div className="settings-body">
          {/* Accessibility */}
          <div>
            <div className="settings-section-label">ACCESSIBILITY</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[
                { id: 'reducedMotion', label: 'Reduced Motion', desc: 'Disables UI animations',      val: accessibility.reducedMotion },
                { id: 'highContrast',  label: 'High Contrast',  desc: 'Sharp black & white theme',   val: accessibility.highContrast  },
              ].map(opt => (
                <button key={opt.id} className="btn-toggle-card" data-on={opt.val}
                  onClick={() => toggleAcc(opt.id as any)}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: opt.val ? 'var(--c-accent)' : 'var(--c-text)' }}>{opt.label}</div>
                    <div className="mono-sm" style={{ marginTop: 2 }}>{opt.desc}</div>
                  </div>
                  <div className="toggle-track" data-on={opt.val}><div className="toggle-thumb" data-on={opt.val} /></div>
                </button>
              ))}
              <div className="btn-toggle-card" style={{ cursor: 'default' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-text)' }}>Text Scaling</div>
                  <div className="mono-sm" style={{ marginTop: 2 }}>Enlarge UI elements ({Math.round(accessibility.textScaling * 100)}%)</div>
                </div>
                <input type="range" min="1" max="1.5" step="0.1" value={accessibility.textScaling}
                  onChange={e => setAccessibility({ textScaling: parseFloat(e.target.value) })}
                  style={{ width: 80 }} />
              </div>
              <div className="btn-toggle-card" style={{ cursor: 'default' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-text)' }}>Color Blind Mode</div>
                  <div className="mono-sm" style={{ marginTop: 2 }}>Correction for specific types</div>
                </div>
                <select className="field-input field-input--sm field-input--mono"
                  value={accessibility.colorBlindMode}
                  onChange={e => setAccessibility({ colorBlindMode: e.target.value as any })}>
                  <option value="none">None</option>
                  <option value="protanopia">Protanopia</option>
                  <option value="deuteranopia">Deuteranopia</option>
                  <option value="tritanopia">Tritanopia</option>
                </select>
              </div>
            </div>
          </div>

          <div className="settings-divider" />

          <VoiceSettingsSection />

          <div className="settings-divider" />

          <KeybindsSection />

          <div className="settings-divider" />

          <CustomDeskProfileForm profile={customDeskProfile} onChange={setCustomDeskProfile} />

          {/* Appearance */}
          <div>
            <div className="settings-section-label">APPEARANCE</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {THEME_OPTIONS.map(opt => {
                const sel = themePref === opt.id
                return (
                  <button key={opt.id} className="btn-option btn-option--theme" data-selected={sel}
                    onClick={() => setThemePref(opt.id)}>
                    <span style={{ fontSize: 18, lineHeight: 1, flexShrink: 0 }}>{opt.icon}</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, color: sel ? 'var(--c-accent)' : 'var(--c-text)' }}>{opt.label}</div>
                      <div className="mono-sm" style={{ marginTop: 2 }}>{opt.desc}</div>
                    </div>
                    <div className="option-radio" data-selected={sel} />
                  </button>
                )
              })}
            </div>
          </div>

          <div className="settings-divider" />

          {/* Device */}
          <div>
            <div className="settings-section-label">DEVICE</div>
            <div className="device-info-card">
              {(() => {
                const parts  = deviceName ? deviceName.split(':') : []
                const brand  = parts.length > 1 ? parts[0].trim() : (bleStatus === 'connected' ? 'Unknown' : '—')
                const model  = parts.length > 1 ? parts[1].trim() : (deviceName || '—')
                const rows   = [
                  ['STATUS',   bleStatus === 'connected' ? (isMock ? 'MOCK / DEV' : 'CONNECTED') : bleStatus.toUpperCase()],
                  ['BRAND',    brand.toUpperCase()],
                  ['DEVICE',   model || '—'],
                  ['PLATFORM', window.deskAPI?.platform?.toUpperCase() ?? 'WEB'],
                  ['RANGE',    `${fmt(minHeight)} – ${fmt(maxHeight)} cm`],
                ]
                return rows.map(([k, v]) => (
                  <div key={k} className="device-info-row">
                    <span className="device-info-key">{k}</span>
                    <span className="device-info-val"
                      style={k === 'STATUS' ? { color: bleStatus === 'connected' ? C.accent : C.textDim } : undefined}>{v}</span>
                  </div>
                ))
              })()}
            </div>
          </div>

          <div className="settings-divider" />

          {/* About */}
          <div>
            <div className="settings-section-label">ABOUT</div>
            <div className="device-info-card">
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--c-text)', fontFamily: "'Syne',sans-serif" }}>Deasc</div>
              <div className="mono-sm">v0.1.0</div>
              <div className="mono-sm">BLE sit-stand controller · Electron + React</div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

// ── Tray Bar (compact mode) ────────────────────────────────────────────────────
function TrayBar({ onExpand }: { onExpand: () => void }) {
  const { C } = useTheme()
  const { height, moving, presets, moveUp, moveDown, stopMove, moveTo, minHeight, maxHeight, standThreshold } = useDeskStore()
  const pct        = ((height - minHeight) / (maxHeight - minHeight)) * 100
  const isStanding = height > standThreshold
  const barColor   = isStanding ? C.accent : C.sit
  const [presetsOpen, setPresetsOpen] = useState(false)
  const presetsBtnRef  = useRef<HTMLButtonElement>(null)
  const dropdownRef    = useRef<HTMLDivElement>(null)
  const statusText     = moving === 'up' ? '▲ RISING' : moving === 'down' ? '▼ LOWERING' : moving === 'auto' ? '→ TO TARGET' : isStanding ? '● STANDING' : '● SITTING'

  // Escape closes dropdown and returns focus; arrow keys navigate items
  useEffect(() => {
    if (!presetsOpen) return
    const first = dropdownRef.current?.querySelector<HTMLButtonElement>('button')
    first?.focus()
    const handle = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setPresetsOpen(false); presetsBtnRef.current?.focus(); return }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const items = Array.from(dropdownRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
        const idx   = items.indexOf(document.activeElement as HTMLButtonElement)
        const next  = e.key === 'ArrowDown' ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length
        items[next]?.focus()
      }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [presetsOpen])

  return (
    <div className="tray-bar">
      <div className="tray-bar__track">
        <div className="tray-bar__fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="tray-bar__body">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
            <span className="tray-height">{fmt(height)}</span>
            <span className="tray-unit">cm</span>
          </div>
          <div className="tray-status" style={{ color: moving ? barColor : undefined }}>
            {statusText}
          </div>
        </div>

        <div className="tray-bar__divider" />

        <div style={{ position: 'relative' }}>
          <button ref={presetsBtnRef} className="btn-tray-presets" data-open={presetsOpen}
            aria-haspopup="listbox" aria-expanded={presetsOpen}
            onClick={() => setPresetsOpen(o => !o)}>
            PRESETS ▾
          </button>
          {presetsOpen && (
            <div ref={dropdownRef} className="tray-dropdown" role="listbox" aria-label="Presets">
              {presets.map(p => (
                <button key={p.id} className="btn-tray-preset" onClick={() => { moveTo(p.height); setPresetsOpen(false) }}>
                  <div className="preset-dot" style={{ background: pCol(p, C) }} />
                  <span style={{ fontSize: 12, color: 'var(--c-text)', flex: 1 }}>{p.label}</span>
                  <span className="mono-sm">{fmt(p.height)}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="tray-bar__divider" />

        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          {([['up', '▲', C.accent], ['down', '▼', C.sit]] as const).map(([dir, icon, col]) => (
            <button key={dir} className="btn-tray"
              data-active={moving === dir}
              style={moving === dir ? { '--btn-active-bg': col } as React.CSSProperties : undefined}
              onMouseDown={dir === 'up' ? moveUp : moveDown}
              onMouseUp={stopMove}
              onMouseLeave={stopMove}
            >{icon}</button>
          ))}
        </div>

        <div className="tray-bar__divider" />

        <button className="btn-exp" onClick={onExpand} title="Expand to full view">EXP</button>
      </div>
    </div>
  )
}

// ── App ────────────────────────────────────────────────────────────────────────
const PAGES: Record<string, React.FC> = {
  Control: ControlPage, Presets: PresetsPage, Schedule: SchedulePage,
  History: HistoryPage, Tracking: TrackingPage,
}

export default function App() {
  const { init, themePref, accessibility, refreshTracking, bleStatus, deviceName } = useDeskStore()
  const [activeNav,    setActiveNav]    = useState('Control')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [trayMode,     setTrayMode]     = useState(false)

  const settingsBtnRef = useRef<HTMLButtonElement>(null)

  const enterCompact = () => { setTrayMode(true);  window.deskAPI?.compact?.() }
  const exitCompact  = () => { setTrayMode(false); window.deskAPI?.expand?.()  }

  // Arrow key navigation between nav tabs
  const handleNavKey = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown'
      ? (idx + 1) % NAV.length
      : (idx - 1 + NAV.length) % NAV.length
    setActiveNav(NAV[next])
    // Focus follows selection after React re-render
    setTimeout(() => {
      document.querySelectorAll<HTMLButtonElement>('.btn-nav')[next]?.focus()
    }, 0)
  }

  useEffect(() => { init() }, [])
  useEffect(() => {
    const t = setInterval(() => refreshTracking(), 30000)
    return () => clearInterval(t)
  }, [refreshTracking])

  // Global keybind dispatcher
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const { keybinds: kb, presets, moveTo, moveUp, moveDown, stopMove } = useDeskStore.getState()
      for (const { action } of KEYBIND_ACTIONS) {
        const combo = kb[action]
        if (!combo || !matchesCombo(e, combo)) continue
        e.preventDefault()
        switch (action) {
          case 'moveSit':   { const p = presets.find(p => p.type === 'sit');   if (p) moveTo(p.height); break }
          case 'moveStand': { const p = presets.find(p => p.type === 'stand'); if (p) moveTo(p.height); break }
          case 'moveUp':    moveUp();   setTimeout(() => stopMove(), 1500); break
          case 'moveDown':  moveDown(); setTimeout(() => stopMove(), 1500); break
          case 'stop':      stopMove(); break
          case 'preset1': case 'preset2': case 'preset3': case 'preset4': case 'preset5': {
            const idx = parseInt(action.slice(-1)) - 1
            if (presets[idx]) moveTo(presets[idx].height)
            break
          }
          case 'toggleSettings': setSettingsOpen(o => !o); break
          case 'toggleCompact':  trayMode ? exitCompact() : enterCompact(); break
        }
        break
      }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [trayMode])

  // Resolve theme
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
  const resolved    = themePref === 'system' ? (prefersDark ? 'dark' : 'light') : themePref
  const C = accessibility.highContrast ? HIGH_CONTRAST : (resolved === 'light' ? LIGHT : DARK)

  useEffect(() => {
    applyThemeVars(C)
    document.body.style.background = C.bg

    // Text scaling on html element
    document.documentElement.style.fontSize = `${16 * accessibility.textScaling}px`
  }, [C, accessibility.textScaling])

  const cbFilter = accessibility.colorBlindMode !== 'none' ? `url(#cb-${accessibility.colorBlindMode})` : undefined

  const Page = PAGES[activeNav]

  return (
    <ThemeCtx.Provider value={{ C }}>
      <div
        className={[
          'app-root',
          trayMode ? 'app-root--compact' : '',
          accessibility.reducedMotion ? 'reduced-motion' : '',
        ].filter(Boolean).join(' ')}
        style={cbFilter ? { filter: cbFilter } : undefined}
      >
        {/* SVG colour-blindness filters */}
        <svg style={{ position: 'absolute', width: 0, height: 0 }} aria-hidden="true">
          <defs>
            <filter id="cb-protanopia">
              <feColorMatrix type="matrix" values="0.567,0.433,0,0,0,0.558,0.442,0,0,0,0,0.242,0.758,0,0,0,0,0,1,0" />
            </filter>
            <filter id="cb-deuteranopia">
              <feColorMatrix type="matrix" values="0.625,0.375,0,0,0,0.7,0.3,0,0,0,0,0.3,0.7,0,0,0,0,0,1,0" />
            </filter>
            <filter id="cb-tritanopia">
              <feColorMatrix type="matrix" values="0.95,0.05,0,0,0,0,0.433,0.567,0,0,0,0.475,0.525,0,0,0,0,0,1,0" />
            </filter>
          </defs>
        </svg>

        <div className={`app-inner${trayMode ? ' app-inner--compact' : ''}`}>
          <ReminderSystem />
          <VoiceCommands />

          {!trayMode && (
            <>
              {/* Header */}
              <div className="app-header">
                <div>
                  <div className="app-logo">Deas<span>c</span></div>
                  <div className={`app-ble-status${bleStatus !== 'connected' ? ' app-ble-status--off' : ''}`}>
                    {bleStatus === 'connected' && deviceName
                      ? deviceName.toUpperCase()
                      : bleStatus === 'scanning'   ? 'SCANNING...'
                      : bleStatus === 'connecting' ? 'CONNECTING...'
                      : 'DISCONNECTED'}
                  </div>
                </div>
                <div className="header-actions">
                  {accessibility.textScaling < 1.2 && (
                    <div title="Live height history">
                      <SparkLine data={useDeskStore.getState().history.slice(-15)} />
                    </div>
                  )}
                  <div className="header-height" title="Current desk height">
                    {fmt(useDeskStore.getState().height)}<small> cm</small>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    <button ref={settingsBtnRef}
                      className={`btn-icon${settingsOpen ? ' btn-icon--settings-open' : ''}`}
                      data-active={settingsOpen}
                      title="Open application settings"
                      aria-label="Settings"
                      aria-expanded={settingsOpen}
                      onClick={() => setSettingsOpen(o => !o)}
                      onMouseDown={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'navPop 0.2s cubic-bezier(0.4,0,0.2,1)' }}
                      onAnimationEnd={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'none' }}>
                      <CogIcon size={16} />
                    </button>
                    <button className="btn-icon" data-active={trayMode}
                      title="Compact mode"
                      onClick={() => trayMode ? exitCompact() : enterCompact()}
                      onMouseDown={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'navPop 0.2s cubic-bezier(0.4,0,0.2,1)' }}
                      onAnimationEnd={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'none' }}>
                      <TrayIcon size={15} />
                    </button>
                    <WindowChrome />
                  </div>
                </div>
              </div>

              {/* Nav */}
              <nav className="app-nav" aria-label="Main navigation" role="tablist">
                {NAV.map((n, idx) => {
                  const sel = activeNav === n
                  return (
                    <button key={n} className="btn-nav" data-active={sel}
                      role="tab"
                      aria-selected={sel}
                      aria-controls="app-tabpanel"
                      tabIndex={sel ? 0 : -1}
                      onClick={() => setActiveNav(n)}
                      onKeyDown={e => handleNavKey(e, idx)}
                      onMouseDown={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'navPop 0.2s cubic-bezier(0.4,0,0.2,1)' }}
                      onAnimationEnd={e => { (e.currentTarget as HTMLButtonElement).style.animation = 'none' }}>
                      {n}
                      {sel && <div className="nav-pill" />}
                    </button>
                  )
                })}
              </nav>

              <div className="app-divider" />

              <main id="app-tabpanel" role="tabpanel" aria-label={activeNav} className="app-content">
                <Page />
              </main>
            </>
          )}

          {trayMode && <TrayBar onExpand={exitCompact} />}
        </div>

        {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} triggerRef={settingsBtnRef} />}
      </div>
    </ThemeCtx.Provider>
  )
}
