import type {
  PresetVendor,
  ProviderTestResult,
  RoutingStrategy,
  UpstreamPreviewResult,
  Vendor,
  VendorProtocol
} from '../shared/contracts.js'
import { getGateway, getHub, getMagpieCmd, valid } from './config.js'
import { remote, remotePython, remoteWithOutput } from './ssh.js'

export const routes: RoutingStrategy[] = [
  'smart',
  'order',
  'rotate',
  'usage',
  'pace',
  'weight',
  'free',
  'fast',
  'drain'
]

const listProvidersScript = `import pathlib, json, urllib.parse, urllib.request, os, concurrent.futures

def mask_key(value):
    if not isinstance(value, str) or not value:
        return ''
    if len(value) <= 8:
        return '••••'
    return value[:4] + '…' + value[-4:]

def discover(item):
    key = item.get('key')
    if not isinstance(key, str) or not key:
        return None
    base = item.get('chat') or item.get('responses')
    proto = 'openai'
    if not base and isinstance(item.get('anthropic'), str) and item['anthropic']:
        base = item['anthropic'].rstrip('/') + '/v1'
        proto = 'anthropic'
    elif not base and isinstance(item.get('gemini'), str) and item['gemini']:
        base = item['gemini']
        proto = 'gemini'
    if not isinstance(base, str) or not base:
        return None
    try:
        target = urllib.parse.urlsplit(base)
        if target.scheme not in ('https', 'http') or target.query or target.fragment or target.username:
            return None
        url = base.rstrip('/') + '/models'
        request = urllib.request.Request(url)
        if proto == 'anthropic':
            request.add_unredirected_header('x-api-key', key)
            request.add_unredirected_header('anthropic-version', '2023-06-01')
        elif proto == 'gemini':
            request.add_unredirected_header('x-goog-api-key', key)
        else:
            request.add_unredirected_header('Authorization', 'Bearer ' + key)
        with urllib.request.urlopen(request, timeout=7) as response:
            payload = json.load(response)
        entries = payload.get('data') or payload.get('models') or []
        models = []
        for entry in entries:
            if isinstance(entry, dict):
                mid = entry.get('id') or entry.get('name')
                if isinstance(mid, str):
                    if mid.startswith('models/'):
                        mid = mid[7:]
                    models.append(mid)
        return sorted(set(models))
    except (OSError, ValueError, TypeError, KeyError):
        return None

folder = pathlib.Path(os.getenv('XDG_CONFIG_HOME') or pathlib.Path.home() / '.config')
path = folder / 'magpie' / 'providers.json'
providers = json.loads(path.read_text()).get('providers') if path.exists() else []
result = []
for item in providers or []:
    protocol = 'url'
    endpoint = ''
    for field, mapped in [('chat', 'url'), ('responses', 'responses'), ('anthropic', 'anthropic'), ('gemini', 'gemini')]:
        if isinstance(item.get(field), str) and item[field]:
            endpoint = item[field]
            protocol = mapped
            break
    models = [name for name in item.get('models') or [] if isinstance(name, str)]
    delisted = [name for name in item.get('delisted') or [] if isinstance(name, str)]
    extra_keys = item.get('keys') if isinstance(item.get('keys'), list) else []
    result.append(dict(
        id=item['id'],
        name=item.get('name') or item['id'],
        host=urllib.parse.urlsplit(endpoint).hostname or '',
        endpoint=endpoint,
        protocol=protocol,
        models=models,
        delisted=delisted,
        routing=item.get('routing') or 'smart',
        keyMask=mask_key(item.get('key')),
        extraKeysCount=len(extra_keys)
    ))
if os.environ.get('FLEET_DISCOVER') == '1':
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for vendor, upstream in zip(result, pool.map(discover, providers or [])):
            vendor['upstream'] = upstream
print(json.dumps(result))`

export async function listVendors(discover = false): Promise<Vendor[]> {
  return remotePython<Vendor[]>(getHub(), listProvidersScript, {
    env: { FLEET_DISCOVER: discover ? '1' : '0' },
    timeoutMs: discover ? 25000 : 12000
  })
}

export async function listPresets(): Promise<PresetVendor[]> {
  const output = await remote(getHub(), `${getMagpieCmd()} presets`, { timeoutMs: 12000 })
  const presets: PresetVendor[] = []
  let category: PresetVendor['category'] = 'vendor'
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    if (line.startsWith('partners')) {
      category = 'partner'
      continue
    }
    if (line === 'vendors') {
      category = 'vendor'
      continue
    }
    const match = line.match(/^(.+?)\s{2,}([a-z0-9-]+)\s{2,}magpie provider add\b/)
    if (match) {
      presets.push({ name: match[1].trim(), id: match[2].trim(), category })
    }
  }
  return presets
}

const previewUpstreamScript = `import json, time, urllib.parse, urllib.request, urllib.error
data = json.load(open(0))
protocol = data['protocol']
endpoint = data['endpoint'].rstrip('/')
secret = data['secret']
url = endpoint + ('/v1/models' if protocol == 'anthropic' and not endpoint.endswith('/v1') else '/models')
request = urllib.request.Request(url)
if protocol == 'anthropic':
    request.add_unredirected_header('x-api-key', secret)
    request.add_unredirected_header('anthropic-version', '2023-06-01')
elif protocol == 'gemini':
    request.add_unredirected_header('x-goog-api-key', secret)
else:
    request.add_unredirected_header('Authorization', 'Bearer ' + secret)
start = time.monotonic()
try:
    with urllib.request.urlopen(request, timeout=12) as response:
        payload = json.load(response)
    latency = round((time.monotonic() - start) * 1000)
    entries = payload.get('data') or payload.get('models') or []
    models = []
    for entry in entries:
        if isinstance(entry, dict):
            mid = entry.get('id') or entry.get('name')
            if isinstance(mid, str):
                if mid.startswith('models/'):
                    mid = mid[7:]
                models.append(mid)
    print(json.dumps({'ok': True, 'models': sorted(set(models)), 'latencyMs': latency}))
except urllib.error.HTTPError as err:
    latency = round((time.monotonic() - start) * 1000)
    print(json.dumps({'ok': False, 'models': [], 'latencyMs': latency, 'error': f'HTTP {err.code}: {err.reason}'}))
except Exception as err:
    latency = round((time.monotonic() - start) * 1000)
    print(json.dumps({'ok': False, 'models': [], 'latencyMs': latency, 'error': str(err)[:160]}))`

export async function previewUpstreamModels(payload: unknown): Promise<{
  status: number
  result?: UpstreamPreviewResult
}> {
  if (!payload || typeof payload !== 'object') return { status: 400 }
  const { protocol, endpoint, secret } = payload as Record<string, unknown>
  if (
    typeof protocol !== 'string' ||
    !['url', 'responses', 'anthropic', 'gemini'].includes(protocol) ||
    typeof endpoint !== 'string' ||
    !URL.canParse(endpoint) ||
    !valid(secret, /^[!-~]{1,4096}$/)
  ) {
    return { status: 400 }
  }
  const parsed = new URL(endpoint)
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) {
    return { status: 400 }
  }
  const result = await remotePython<UpstreamPreviewResult>(getHub(), previewUpstreamScript, {
    stdinJson: { protocol, endpoint, secret },
    timeoutMs: 20000
  })
  return { status: 200, result }
}

const addVendorSafeScript = `import json, os, subprocess, sys
data = json.load(sys.stdin)
env = dict(os.environ, MAGPIE_ADDR=data['gateway'])
magpie = data['magpie']
mode = data['mode']
if mode == 'preset':
    args = [magpie, 'provider', 'add', data['preset'], '-']
    if data.get('id'):
        args.append('id=' + data['id'])
    if data.get('name'):
        args.append('name=' + data['name'])
    res = subprocess.run(args, input=data['secret'] + '\\n', text=True, env=env, timeout=30, capture_output=True)
    if res.returncode != 0:
        sys.stderr.write(res.stderr or res.stdout)
        sys.exit(res.returncode)
    if data.get('models'):
        target_id = data.get('id') or data['preset']
        subprocess.run([magpie, 'provider', 'models', target_id, *data['models']], env=env, timeout=25, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
else:
    args = [magpie, 'provider', 'add', data['name'], 'id=' + data['id'], data['protocol'] + '=' + data['endpoint'], 'key=pending-stdin']
    if data.get('models'):
        args.append('models=' + ','.join(data['models']))
    res = subprocess.run(args, env=env, timeout=30, capture_output=True, text=True)
    if res.returncode != 0:
        sys.stderr.write(res.stderr or res.stdout)
        sys.exit(res.returncode)
    res2 = subprocess.run([magpie, 'provider', 'key', data['id'], '-'], input=data['secret'] + '\\n', text=True, env=env, timeout=20, capture_output=True)
    if res2.returncode != 0:
        subprocess.run([magpie, 'provider', 'rm', data['id']], env=env, timeout=15, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        sys.stderr.write(res2.stderr or res2.stdout)
        sys.exit(res2.returncode)
print(json.dumps({'ok': True}))`

export async function addVendor(payload: unknown): Promise<{ status: number; vendors?: Vendor[]; error?: string }> {
  if (!payload || typeof payload !== 'object') return { status: 400 }
  const raw = payload as Record<string, unknown>
  const mode = raw.mode === 'preset' ? 'preset' : 'custom'
  const secret = raw.secret
  if (!valid(secret, /^[!-~]{1,4096}$/)) return { status: 400, error: 'Invalid API key' }

  const modelList = Array.isArray(raw.models)
    ? raw.models.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
    : typeof raw.models === 'string'
      ? raw.models
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : []
  if (!modelList.every((model) => /^[\w][\w.:/@+-]*$/.test(model))) {
    return { status: 400, error: 'Invalid model IDs' }
  }

  const existing = await listVendors(false)
  const hub = getHub()

  if (mode === 'preset') {
    const preset = raw.preset
    if (!valid(preset, /^[a-z0-9][a-z0-9_-]{0,47}$/)) return { status: 400, error: 'Invalid preset ID' }
    const customId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : undefined
    if (customId && !valid(customId, /^[a-z0-9][a-z0-9_-]{0,47}$/)) return { status: 400, error: 'Invalid provider ID' }
    const customName = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : undefined
    if (customName && !valid(customName, /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u)) {
      return { status: 400, error: 'Invalid provider name' }
    }
    if (customId && existing.some((item) => item.id === customId)) return { status: 409, error: 'Provider ID exists' }
    await remotePython(hub, addVendorSafeScript, {
      stdinJson: {
        mode: 'preset',
        magpie: hub.magpie,
        gateway: getGateway(),
        preset,
        id: customId,
        name: customName,
        secret,
        models: modelList
      },
      timeoutMs: 40000
    })
    return { status: 201, vendors: await listVendors(true) }
  }

  const id = raw.id
  const name = raw.name
  const protocol = raw.protocol as VendorProtocol
  const endpoint = raw.endpoint
  if (
    !valid(id, /^[a-z0-9][a-z0-9_-]{0,47}$/) ||
    !valid(name, /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u) ||
    !['url', 'responses', 'anthropic', 'gemini'].includes(protocol) ||
    typeof endpoint !== 'string' ||
    !URL.canParse(endpoint) ||
    modelList.length === 0
  ) {
    return { status: 400, error: 'Invalid provider fields' }
  }
  const address = new URL(endpoint)
  if (
    (address.protocol !== 'https:' && address.protocol !== 'http:') ||
    address.username ||
    address.password ||
    address.search ||
    address.hash
  ) {
    return { status: 400, error: 'Invalid endpoint URL' }
  }
  if (existing.some((item) => item.id === id)) return { status: 409, error: 'Provider ID exists' }

  await remotePython(hub, addVendorSafeScript, {
    stdinJson: {
      mode: 'custom',
      magpie: hub.magpie,
      gateway: getGateway(),
      id,
      name,
      protocol,
      endpoint,
      secret,
      models: modelList
    },
    timeoutMs: 40000
  })
  const items = await listVendors(true)
  if (!items.some((item) => item.id === id)) return { status: 502, error: 'Provider not found after save' }
  return { status: 201, vendors: items }
}

export async function updateVendorModels(id: string, models: string[]): Promise<Vendor[]> {
  if (!valid(id, /^[a-zA-Z0-9][\w.-]{0,127}$/)) throw new Error('Invalid vendor ID')
  for (const model of models) {
    if (!/^[\w][\w.:/@+-]*$/.test(model)) throw new Error(`Invalid model: ${model}`)
  }
  const args = models.length === 0 ? 'none' : models.join(' ')
  await remote(getHub(), `${getMagpieCmd()} provider models ${id} ${args}`, { timeoutMs: 25000 })
  return listVendors(true)
}

export async function rotateVendorKey(id: string, secret: string): Promise<Vendor[]> {
  if (!valid(id, /^[a-zA-Z0-9][\w.-]{0,127}$/) || !valid(secret, /^[!-~]{1,4096}$/)) {
    throw new Error('Invalid key parameters')
  }
  const result = await remoteWithOutput(getHub(), `${getMagpieCmd()} provider key ${id} -`, {
    stdin: `${secret}\n`,
    timeoutMs: 20000
  })
  if (result.code !== 0) throw new Error(result.stderr || 'Failed to rotate provider key')
  return listVendors(true)
}

export async function setVendorRouting(
  id: string,
  routing: string,
  previous: string
): Promise<{ status: number; vendors?: Vendor[] }> {
  if (!valid(id, /^[a-zA-Z0-9][\w.-]{0,127}$/) || !routes.includes(routing as RoutingStrategy)) {
    return { status: 400 }
  }
  const current = (await listVendors(false)).find((item) => item.id === id)
  if (!current || current.routing !== previous) return { status: 409 }
  await remote(getHub(), `${getMagpieCmd()} provider set ${id} routing=${routing}`, { timeoutMs: 20000 })
  const items = await listVendors(true)
  if (items.find((item) => item.id === id)?.routing !== routing) return { status: 502 }
  return { status: 200, vendors: items }
}

export async function refreshVendor(id: string): Promise<Vendor[]> {
  if (!valid(id, /^[a-zA-Z0-9][\w.-]{0,127}$/)) throw new Error('Invalid vendor ID')
  await remote(getHub(), `${getMagpieCmd()} provider refresh ${id}`, { timeoutMs: 30000 })
  return listVendors(true)
}

export async function testVendor(id: string, model?: string): Promise<ProviderTestResult> {
  if (!valid(id, /^[a-zA-Z0-9][\w.-]{0,127}$/)) throw new Error('Invalid vendor ID')
  if (model && !/^[\w][\w.:/@+-]*$/.test(model)) throw new Error('Invalid model')
  const start = Date.now()
  const command = model ? `${getMagpieCmd()} provider test ${id} ${model}` : `${getMagpieCmd()} provider test ${id}`
  const result = await remoteWithOutput(getHub(), command, { timeoutMs: 45000 })
  const latencyMs = Date.now() - start
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
  return {
    ok: result.code === 0,
    model,
    latencyMs,
    output: output || (result.code === 0 ? 'OK' : 'Test failed')
  }
}

export async function deleteVendor(id: string): Promise<Vendor[]> {
  if (!valid(id, /^[a-zA-Z0-9][\w.-]{0,127}$/)) throw new Error('Invalid vendor ID')
  await remote(getHub(), `${getMagpieCmd()} provider rm ${id}`, { timeoutMs: 20000 })
  return listVendors(true)
}
