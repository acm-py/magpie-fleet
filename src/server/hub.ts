import type { GatewayKeyInfo, HubStatus } from '../shared/contracts.js'
import { getGateway, getGatewayUrl, getHub, getMagpieCmd, valid } from './config.js'
import { remote, remotePython, remoteWithOutput } from './ssh.js'

const hubStatusScript = `import json, os, pathlib, subprocess, re
data = json.load(open(0))
folder = pathlib.Path(os.getenv('XDG_CONFIG_HOME') or pathlib.Path.home() / '.config') / 'magpie'
gw_path = folder / 'gateway.json'
gw = json.loads(gw_path.read_text()) if gw_path.exists() else {}
active = subprocess.run(['systemctl', '--user', 'is-active', 'magpie'], capture_output=True, text=True).stdout.strip() == 'active'
agent_help = subprocess.run([data['magpie'], 'agent', 'config', '--help'], capture_output=True, text=True, timeout=6)
supports_agent = agent_help.returncode == 0 and 'codex' in (agent_help.stdout + agent_help.stderr)
latest = None
update_available = False
if data.get('checkUpdate'):
    env = dict(os.environ, MAGPIE_ADDR=data['gateway'])
    upd = subprocess.run([data['magpie'], 'update', 'check'], env=env, capture_output=True, text=True, timeout=12)
    text = upd.stdout + upd.stderr
    match = re.search(r'magpie\\s+(\\d+\\.\\d+\\.\\d+)\\s+is out', text)
    if match:
        latest = match.group(1)
        update_available = True
print(json.dumps({
    'version': gw.get('version') or 'unknown',
    'pid': gw.get('pid'),
    'started': gw.get('started'),
    'serves': gw.get('serves'),
    'active': active,
    'latestVersion': latest,
    'updateAvailable': update_available,
    'supportsAgentConfig': supports_agent
}))`

export async function getHubStatus(checkUpdate = false): Promise<HubStatus> {
  const hub = getHub()
  const raw = await remotePython<{
    version: string
    pid?: number
    started?: string
    serves?: string
    active: boolean
    latestVersion?: string | null
    updateAvailable: boolean
    supportsAgentConfig: boolean
  }>(hub, hubStatusScript, {
    stdinJson: { magpie: hub.magpie, gateway: getGateway(), checkUpdate },
    timeoutMs: checkUpdate ? 25000 : 15000
  })
  return {
    name: hub.name,
    address: hub.host.split('@').at(-1) ?? hub.host,
    gatewayUrl: getGatewayUrl(),
    version: raw.version,
    latestVersion: raw.latestVersion ?? undefined,
    updateAvailable: raw.updateAvailable,
    pid: raw.pid,
    started: raw.started,
    active: raw.active,
    serves: raw.serves,
    supportsAgentConfig: raw.supportsAgentConfig
  }
}

export async function upgradeHub(): Promise<{ output: string; status: HubStatus }> {
  const hub = getHub()
  const magpie = hub.magpie!
  const command = [
    'set -e',
    `cp -a "${magpie}" "${magpie}.fleet-bak" 2>/dev/null || true`,
    `MAGPIE_ADDR=${getGateway()} "${magpie}" update --force || true`,
    'systemctl --user restart magpie',
    'sleep 2',
    'systemctl --user is-active magpie'
  ].join('\n')
  const result = await remoteWithOutput(hub, command, { timeoutMs: 120000 })
  if (result.code !== 0) {
    throw new Error(result.stderr || result.stdout || 'Hub upgrade failed')
  }
  const status = await getHubStatus(false)
  return { output: [result.stdout, result.stderr].filter(Boolean).join('\n'), status }
}

export async function syncHubCatalog(): Promise<void> {
  await remote(getHub(), `${getMagpieCmd()} sync`, { timeoutMs: 45000 })
}

export async function listGatewayKeys(): Promise<GatewayKeyInfo[]> {
  const output = await remote(getHub(), `${getMagpieCmd()} gateway-key list`, { timeoutMs: 15000 })
  const lines = output.split(/\r?\n/).filter((line) => line.trim())
  if (lines.length <= 1) return []
  const keys: GatewayKeyInfo[] = []
  for (const line of lines.slice(1)) {
    const cols = line.trim().split(/\s{2,}/)
    if (cols.length < 4) continue
    keys.push({
      id: cols[0] ?? '',
      name: cols[1] ?? '',
      state: cols[2] ?? '',
      maskedKey: cols[3] ?? '',
      limit: cols[4] ?? '-',
      models: cols[5] ?? 'all',
      accounts: cols[6] ?? 'all',
      access: cols[7] ?? 'full'
    })
  }
  return keys
}

export async function createGatewayKey(name: string): Promise<{ id: string; name: string; secret: string }> {
  if (!valid(name, /^[\w.-]{1,48}$/)) throw new Error('Invalid gateway key name')
  const secret = (await remote(getHub(), `${getMagpieCmd()} gateway-key add ${name}`, { timeoutMs: 15000 })).trim()
  if (!secret || secret.includes('\n')) throw new Error('Unexpected gateway key output')
  const list = await listGatewayKeys()
  const created = list.findLast((item) => item.name === name)
  if (!created) throw new Error('Created gateway key not found')
  return { id: created.id, name: created.name, secret }
}

export async function revokeGatewayKey(keyId: string): Promise<void> {
  if (!valid(keyId, /^[a-zA-Z0-9_-]{4,64}$/)) throw new Error('Invalid gateway key ID')
  await remote(getHub(), `${getMagpieCmd()} gateway-key remove ${keyId}`, { timeoutMs: 15000 })
}

export async function updateGatewayKeyModels(keyId: string, models: string[]): Promise<GatewayKeyInfo[]> {
  if (!valid(keyId, /^[a-zA-Z0-9_-]{4,64}$/)) throw new Error('Invalid gateway key ID')
  const safeModels = models.length === 0 ? ['all'] : models
  for (const model of safeModels) {
    if (model !== 'all' && model !== 'none' && !/^[\w./:*+-]{1,128}$/.test(model)) {
      throw new Error(`Invalid model spec: ${model}`)
    }
  }
  await remote(getHub(), `${getMagpieCmd()} gateway-key models ${keyId} ${safeModels.join(' ')}`, {
    timeoutMs: 15000
  })
  return listGatewayKeys()
}

export async function updateGatewayKeyLimit(
  keyId: string,
  period: 'off' | 'day' | 'week' | 'month',
  tokens?: number,
  cost?: number
): Promise<GatewayKeyInfo[]> {
  if (!valid(keyId, /^[a-zA-Z0-9_-]{4,64}$/)) throw new Error('Invalid gateway key ID')
  if (period === 'off') {
    await remote(getHub(), `${getMagpieCmd()} gateway-key limit ${keyId} off`, { timeoutMs: 15000 })
    return listGatewayKeys()
  }
  const flags: string[] = []
  if (tokens !== undefined && Number.isFinite(tokens) && tokens > 0) {
    flags.push(`--tokens ${Math.round(tokens)}`)
  }
  if (cost !== undefined && Number.isFinite(cost) && cost > 0) {
    flags.push(`--cost ${Number(cost.toFixed(4))}`)
  }
  if (flags.length === 0) throw new Error('Specify tokens or cost limit')
  await remote(getHub(), `${getMagpieCmd()} gateway-key limit ${keyId} off`, { timeoutMs: 15000 })
  await remote(getHub(), `${getMagpieCmd()} gateway-key limit ${keyId} add ${period} ${flags.join(' ')}`, {
    timeoutMs: 15000
  })
  return listGatewayKeys()
}
