import type { SettingField } from '../shared/contracts.js'
import { getHub, getMagpieCmd } from './config.js'
import { remote } from './ssh.js'

type SettingSpec = {
  group: SettingField['group']
  type: SettingField['type']
  choices?: string[]
  min?: number
  max?: number
}

const settingSpecs: Record<string, SettingSpec> = {
  redact: { group: 'privacy', type: 'enum', choices: ['on', 'off'] },
  redactPersonal: { group: 'privacy', type: 'enum', choices: ['on', 'off'] },
  groupFirstToken: { group: 'routing', type: 'number', min: 0, max: 300 },
  groupPatience: { group: 'routing', type: 'number', min: 0, max: 300 },
  retryAfterCap: { group: 'routing', type: 'number', min: 0, max: 3600 },
  imageResolution: { group: 'media', type: 'enum', choices: ['1K', '2K', '4K'] },
  imageTimeout: { group: 'media', type: 'number', min: 0, max: 600 },
  searchFirst: { group: 'media', type: 'enum', choices: ['model', 'api'] },
  noStats: { group: 'telemetry', type: 'enum', choices: ['on', 'off'] },
  noUsageStats: { group: 'telemetry', type: 'enum', choices: ['on', 'off'] },
  dayStart: { group: 'telemetry', type: 'enum', choices: ['0', '1', '2', '3', '4', '5', '6'] },
  usageAlert: { group: 'telemetry', type: 'number', min: 0, max: 10000 }
}

function normalizeValue(type: SettingField['type'], raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  if (typeof raw === 'boolean') return raw ? 'on' : 'off'
  if (type === 'number') return String(raw)
  return String(raw)
}

export async function readSettings(): Promise<SettingField[]> {
  const keys = Object.keys(settingSpecs)
  const command = `${getMagpieCmd()} settings list --json | python3 -c 'import json,sys; keys=set(${JSON.stringify(
    keys
  )}); print(json.dumps([{"key":x["key"],"value":x.get("value"),"default":x.get("default")} for x in json.load(sys.stdin) if isinstance(x,dict) and x.get("key") in keys]))'`
  const items = JSON.parse(await remote(getHub(), command, { timeoutMs: 15000 })) as Array<{
    key: string
    value: unknown
    default: unknown
  }>
  const byKey = new Map(items.map((item) => [item.key, item]))
  const result: SettingField[] = []
  for (const key of keys) {
    const found = byKey.get(key)
    if (!found) continue
    const spec = settingSpecs[key]
    result.push({
      key,
      group: spec.group,
      type: spec.type,
      value: normalizeValue(spec.type, found.value),
      defaultValue: normalizeValue(spec.type, found.default),
      choices: spec.choices
    })
  }
  return result
}

export async function updateSetting(
  key: string,
  value: string | null,
  previous: string
): Promise<{ status: number; field?: SettingField }> {
  const spec = settingSpecs[key]
  if (!spec) return { status: 400 }
  const current = (await readSettings()).find((item) => item.key === key)
  if (!current) return { status: 400 }
  if (current.value !== previous) return { status: 409 }

  if (value !== null) {
    if (spec.type === 'enum' && (!spec.choices || !spec.choices.includes(value))) {
      return { status: 400 }
    }
    if (spec.type === 'number') {
      if (!/^\d+$/.test(value)) return { status: 400 }
      const numeric = Number(value)
      if ((spec.min !== undefined && numeric < spec.min) || (spec.max !== undefined && numeric > spec.max)) {
        return { status: 400 }
      }
    }
  }

  const action = value === null ? `reset ${key}` : `set ${key} ${value}`
  await remote(getHub(), `${getMagpieCmd()} settings ${action}`, { timeoutMs: 15000 })
  const saved = (await readSettings()).find((item) => item.key === key)
  if (!saved || (value !== null && saved.value !== value)) return { status: 502 }
  return { status: 200, field: saved }
}
