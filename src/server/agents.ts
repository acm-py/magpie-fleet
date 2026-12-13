import type {
  AgentConfigDiff,
  AgentKind,
  AgentState,
  ConfigFileDiff,
  DetectedCli,
  NodeConfig,
  NodeInspection,
  OnboardPayload,
  SseEvent
} from '../shared/contracts.js'
import {
  appendOnboardedNode,
  attachNodeGatewayKey,
  getGateway,
  getGatewayUrl,
  getHub,
  getNodes,
  valid
} from './config.js'
import { createGatewayKey } from './hub.js'
import { remotePython, remoteWithOutput } from './ssh.js'
import { listVendors } from './vendors.js'

const inspectNodeScript = `import glob, json, os, pathlib, platform, re, shutil, subprocess, time, urllib.request

data = json.load(open(0))
gateway_url = data['gatewayUrl'].rstrip('/')
codex_cli = data.get('codexCli') or 'codex'
hub_models = set(data.get('hubModels') or [])
home = pathlib.Path.home()

search_dirs = [
    str(home / '.local' / 'bin'),
    '/home/linuxbrew/.linuxbrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    *glob.glob(str(home / '.local' / 'share' / 'mise' / 'installs' / 'node' / '*' / 'bin')),
    *glob.glob(str(home / '.nvm' / 'versions' / 'node' / '*' / 'bin')),
]
extra_path = ':'.join(d for d in search_dirs if os.path.isdir(d))
full_path = extra_path + ':' + os.environ.get('PATH', '')

def find_bin(name, preferred=None):
    if preferred and os.path.isabs(preferred) and os.access(preferred, os.X_OK):
        return preferred
    found = shutil.which(preferred or name, path=full_path)
    if found:
        return found
    return shutil.which(name, path=full_path)

def get_version(binary):
    if not binary:
        return None
    try:
        res = subprocess.run([binary, '--version'], capture_output=True, text=True, timeout=6, env=dict(os.environ, PATH=full_path))
        text = (res.stdout or res.stderr).strip().splitlines()
        if not text:
            return None
        line = text[0].strip()
        match = re.search(r'(\\d+\\.\\d+\\.\\d+(?:-[\\w.]+)?)', line)
        return match.group(1) if match else line[:40]
    except Exception:
        return None

def read_env_file():
    env_path = home / '.config' / 'magpie-fleet' / 'env'
    vals = {}
    if env_path.exists():
        for line in env_path.read_text(errors='ignore').splitlines():
            m = re.match(r'^(?:export\\s+)?([A-Z0-9_]+)=["\\']?([^"\\']*)["\\']?$', line.strip())
            if m:
                vals[m.group(1)] = m.group(2)
    return vals

def has_backups(target):
    parent = target.parent
    if not parent.exists():
        return False
    return any(parent.glob(target.name + '.fleet-bak*')) or (parent / (target.name + '.before-fleet')).exists()

def parse_semver(ver):
    if not ver:
        return None
    m = re.match(r'^(\\d+)\\.(\\d+)\\.(\\d+)', ver)
    return tuple(int(x) for x in m.groups()) if m else None

env_file = read_env_file()

# 1. Codex
codex_bin = find_bin('codex', codex_cli)
codex_ver = get_version(codex_bin)
codex_cfg_path = home / '.codex' / 'config.toml'
codex_state = {
    'agent': 'codex',
    'label': 'Codex CLI',
    'installed': bool(codex_bin),
    'path': codex_bin,
    'version': codex_ver,
    'configured': False,
    'gatewayMatch': False,
    'drift': False,
    'driftReasons': [],
    'model': None,
    'effort': None,
    'modelsCount': 0,
    'models': [],
    'catalogLatencyMs': None,
    'hasBackup': has_backups(codex_cfg_path),
    'configPath': '~/.codex/config.toml',
    'error': None
}
if codex_cfg_path.exists():
    text = codex_cfg_path.read_text(errors='ignore')
    top_match = re.split(r'^\\s*\\[', text, maxsplit=1, flags=re.M)
    top_text = top_match[0] if top_match else text
    sec_match = re.search(r'^\\s*\\[model_providers\\.magpie\\]\\s*$([\\s\\S]*?)(?=^\\s*\\[|\\Z)', text, re.M)
    magpie_text = sec_match.group(1) if sec_match else text
    def field(name, scope=text):
        m = re.search('^\\s*' + name + r'\\s*=\\s*"([^"]*)"', scope, re.M)
        return m.group(1) if m else ''
    provider = field('model_provider', top_text)
    model = field('model', top_text)
    effort = field('model_reasoning_effort', top_text)
    base_url = field('base_url', magpie_text)
    catalog_url = field('model_catalog_url', magpie_text)
    token = field('experimental_bearer_token', magpie_text)
    env_key = field('env_key', magpie_text)
    if not token and env_key:
        token = os.environ.get(env_key) or env_file.get(env_key) or ''
    codex_state['model'] = model or None
    codex_state['effort'] = effort or None
    codex_state['configured'] = provider == 'magpie'
    expected_base = gateway_url + '/v1'
    expected_catalog = gateway_url + '/v1/codex/models'
    codex_state['gatewayMatch'] = provider == 'magpie' and base_url == expected_base and catalog_url == expected_catalog
    if provider == 'magpie':
        if base_url != expected_base:
            codex_state['driftReasons'].append('base_url_mismatch')
        if catalog_url != expected_catalog:
            codex_state['driftReasons'].append('catalog_url_mismatch')
    sem = parse_semver(codex_ver)
    if sem and sem < (0, 166, 0):
        codex_state['driftReasons'].append('codex_below_0_166')
    if codex_state['gatewayMatch'] and token:
        try:
            req = urllib.request.Request(catalog_url)
            req.add_unredirected_header('Authorization', 'Bearer ' + token)
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPRedirectHandler())
            start = time.monotonic()
            with opener.open(req, timeout=10) as resp:
                latency = round((time.monotonic() - start) * 1000)
                payload = json.load(resp)
            models = [m['slug'] for m in payload.get('models', []) if isinstance(m, dict) and isinstance(m.get('slug'), str)]
            codex_state['models'] = models
            codex_state['modelsCount'] = len(models)
            codex_state['catalogLatencyMs'] = latency
            if model and models and model not in models:
                codex_state['driftReasons'].append('default_model_missing')
        except Exception as exc:
            codex_state['error'] = str(exc)[:140]
            codex_state['driftReasons'].append('catalog_unreachable')
    elif provider == 'magpie' and not token:
        codex_state['driftReasons'].append('missing_gateway_key')
    codex_state['drift'] = len(codex_state['driftReasons']) > 0

# 2. Claude Code
claude_bin = find_bin('claude')
claude_ver = get_version(claude_bin)
claude_cfg_path = home / '.claude' / 'settings.json'
claude_state = {
    'agent': 'claude',
    'label': 'Claude Code',
    'installed': bool(claude_bin),
    'path': claude_bin,
    'version': claude_ver,
    'configured': False,
    'gatewayMatch': False,
    'drift': False,
    'driftReasons': [],
    'model': None,
    'modelsCount': 0,
    'models': [],
    'hasBackup': has_backups(claude_cfg_path),
    'configPath': '~/.claude/settings.json',
    'error': None
}
if claude_cfg_path.exists():
    try:
        cfg = json.loads(claude_cfg_path.read_text(errors='ignore'))
        env_map = cfg.get('env') if isinstance(cfg.get('env'), dict) else {}
        base = str(env_map.get('ANTHROPIC_BASE_URL') or '').rstrip('/')
        picker = cfg.get('modelPicker', {}).get('options', []) if isinstance(cfg.get('modelPicker'), dict) else []
        models = [re.sub(r'\\[[^\\]]+\\]$', '', str(opt.get('model'))) for opt in picker if isinstance(opt, dict) and opt.get('model')]
        claude_state['model'] = cfg.get('model') if isinstance(cfg.get('model'), str) else None
        claude_state['models'] = models
        claude_state['modelsCount'] = len(models)
        claude_state['configured'] = bool(base)
        claude_state['gatewayMatch'] = base == gateway_url
        if claude_state['configured'] and not claude_state['gatewayMatch']:
            claude_state['driftReasons'].append('base_url_mismatch')
        if claude_state['gatewayMatch'] and hub_models:
            if not hub_models.issubset(set(models)):
                claude_state['driftReasons'].append('catalog_outdated')
        claude_state['drift'] = len(claude_state['driftReasons']) > 0
    except Exception as exc:
        claude_state['error'] = str(exc)[:120]

# 3. OpenCode
oc_bin = find_bin('opencode')
oc_ver = get_version(oc_bin)
oc_cfg_path = home / '.config' / 'opencode' / 'opencode.json'
oc_state = {
    'agent': 'opencode',
    'label': 'OpenCode',
    'installed': bool(oc_bin),
    'path': oc_bin,
    'version': oc_ver,
    'configured': False,
    'gatewayMatch': False,
    'drift': False,
    'driftReasons': [],
    'model': None,
    'modelsCount': 0,
    'models': [],
    'hasBackup': has_backups(oc_cfg_path),
    'configPath': '~/.config/opencode/opencode.json',
    'error': None
}
if oc_cfg_path.exists():
    try:
        cfg = json.loads(oc_cfg_path.read_text(errors='ignore'))
        prov = cfg.get('provider', {}).get('magpie', {}) if isinstance(cfg.get('provider'), dict) else {}
        opts = prov.get('options', {}) if isinstance(prov, dict) else {}
        base = str(opts.get('baseURL') or '').rstrip('/')
        models_dict = prov.get('models', {}) if isinstance(prov, dict) else {}
        models = sorted(models_dict.keys()) if isinstance(models_dict, dict) else []
        oc_state['model'] = cfg.get('model') if isinstance(cfg.get('model'), str) else None
        oc_state['models'] = models
        oc_state['modelsCount'] = len(models)
        oc_state['configured'] = bool(base)
        oc_state['gatewayMatch'] = base == gateway_url + '/v1'
        if oc_state['configured'] and not oc_state['gatewayMatch']:
            oc_state['driftReasons'].append('base_url_mismatch')
        if oc_state['gatewayMatch'] and hub_models:
            if not hub_models.issubset(set(models)):
                oc_state['driftReasons'].append('catalog_outdated')
        oc_state['drift'] = len(oc_state['driftReasons']) > 0
    except Exception as exc:
        oc_state['error'] = str(exc)[:120]

extra_clis = []
for cid, label in [('kimi', 'Kimi CLI'), ('pi', 'Pi Agent'), ('gemini', 'Gemini CLI'), ('dsh', 'dsh'), ('aider', 'Aider')]:
    found = find_bin(cid)
    if found:
        extra_clis.append({'id': cid, 'label': label, 'installed': True, 'path': found, 'version': get_version(found), 'managed': False})

print(json.dumps({
    'os': platform.system(),
    'arch': platform.machine(),
    'agents': [codex_state, claude_state, oc_state],
    'extraClis': extra_clis
}))`

export async function getHubEnabledModelSlugs(): Promise<string[]> {
  try {
    const vendors = await listVendors(false)
    const slugs: string[] = []
    for (const vendor of vendors) {
      for (const model of vendor.models) slugs.push(`${vendor.id}/${model}`)
    }
    return slugs
  } catch {
    return []
  }
}

export async function inspectNode(
  node: NodeConfig,
  index: number,
  hubModels?: string[]
): Promise<NodeInspection> {
  const checkedAt = new Date().toISOString()
  const baseInfo = {
    index,
    name: node.name,
    region: node.region,
    host: node.host,
    address: node.host.split('@').at(-1) ?? node.host,
    cli: node.cli,
    alias: node.alias,
    user: node.user,
    hub: Boolean(node.magpie),
    gatewayKeyId: node.gatewayKeyId,
    gatewayKeyName: node.gatewayKeyName,
    checkedAt
  }
  try {
    const raw = await remotePython<{
      os: string
      arch: string
      agents: AgentState[]
      extraClis: DetectedCli[]
    }>(node, inspectNodeScript, {
      user: node.user,
      stdinJson: {
        gatewayUrl: getGatewayUrl(),
        codexCli: node.cli,
        hubModels: hubModels ?? []
      },
      timeoutMs: 28000
    })
    const codex = raw.agents.find((a) => a.agent === 'codex')
    return {
      ...baseInfo,
      reachable: true,
      os: raw.os,
      arch: raw.arch,
      version: codex?.version,
      model: codex?.model,
      latency: codex?.catalogLatencyMs,
      models: codex?.models,
      agents: raw.agents,
      extraClis: raw.extraClis
    }
  } catch (error) {
    return {
      ...baseInfo,
      reachable: false,
      agents: [],
      extraClis: [],
      error: error instanceof Error ? error.message.slice(0, 180) : 'SSH unreachable'
    }
  }
}

const generateOfficialConfigScript = `import json, os, subprocess, sys
data = json.load(sys.stdin)
env = dict(os.environ, MAGPIE_ADDR=data['gateway'])
args = [data['magpie'], 'agent', 'config', data['agent'], '--gateway', data['gatewayUrl'], '--key-env', 'MAGPIE_API_KEY', '--json']
if data.get('model'):
    args.extend(['--model', data['model']])
res = subprocess.run(args, env=env, capture_output=True, text=True, timeout=20)
if res.returncode != 0:
    sys.stderr.write(res.stderr or res.stdout)
    sys.exit(res.returncode)
print(res.stdout)`

type OfficialConfigOutput = {
  agent: string
  model: string
  files: Array<{ path: string; content: string; mode?: string }>
  notes?: string[]
}

async function fetchOfficialAgentConfig(agent: AgentKind, model?: string): Promise<OfficialConfigOutput> {
  const hub = getHub()
  return remotePython<OfficialConfigOutput>(hub, generateOfficialConfigScript, {
    stdinJson: {
      magpie: hub.magpie,
      gateway: getGateway(),
      gatewayUrl: getGatewayUrl(),
      agent,
      model: model || undefined
    },
    timeoutMs: 25000
  })
}

const readNodeTokenAndFilesScript = `import json, os, pathlib, re
data = json.load(open(0))
home = pathlib.Path.home()
files = {}
for rel in data['paths']:
    p = home / rel
    files[rel] = {'exists': p.exists(), 'content': p.read_text(errors='ignore') if p.exists() else ''}

# Extract existing gateway token if present (never returned raw to browser, only used server-side)
token = ''
key_file = home / '.config' / 'magpie-fleet' / 'key'
if key_file.exists():
    token = key_file.read_text(errors='ignore').strip()
if not token:
    codex_cfg = home / '.codex' / 'config.toml'
    if codex_cfg.exists():
        m = re.search(r'^experimental_bearer_token\\s*=\\s*"([^"]+)"', codex_cfg.read_text(errors='ignore'), re.M)
        if m:
            token = m.group(1)
if not token:
    env_file = home / '.config' / 'magpie-fleet' / 'env'
    if env_file.exists():
        m = re.search(r'MAGPIE_API_KEY=["\\']?([^"\\'\\n]+)', env_file.read_text(errors='ignore'))
        if m:
            token = m.group(1)
print(json.dumps({'files': files, 'hasToken': bool(token), 'token': token if data.get('includeToken') else ''}))`

function maskSecrets(text: string): string {
  return text
    .replace(/(sk-magpie-key-[A-Za-z0-9_-]{4})[A-Za-z0-9_-]{8,}([A-Za-z0-9_-]{4})/g, '$1••••$2')
    .replace(/(experimental_bearer_token\s*=\s*")[^"]+(")/g, '$1sk-magpie-key-••••$2')
    .replace(/("apiKey"\s*:\s*")sk-[^"]+(")/g, '$1sk-magpie-key-••••$2')
}

function mergeCodexToml(
  existing: string,
  gatewayUrl: string,
  model: string,
  keyMode: 'env' | 'inline',
  token: string,
  effort?: string
): string {
  let text = existing.replace(/\r\n/g, '\n')
  text = text.replace(/^\[model_providers\.magpie\][\s\S]*?(?=^\[|\Z)/gm, '')
  text = text.replace(/^# magpie:.*\n/gm, '')
  text = text.replace(/^(model_provider|model_catalog_json|openai_base_url|model)\s*=.*\n?/gm, '')
  if (effort) {
    text = text.replace(/^model_reasoning_effort\s*=.*\n?/gm, '')
  }
  text = text.replace(/^\n+/, '')
  const headerLines = [`model_provider = "magpie"`, `model = "${model}"`]
  if (effort) headerLines.push(`model_reasoning_effort = "${effort}"`)
  const authLine =
    keyMode === 'inline'
      ? `experimental_bearer_token = "${token}"`
      : `env_key = "MAGPIE_API_KEY"`
  const block = [
    '',
    '[model_providers.magpie]',
    'name = "magpie"',
    `base_url = "${gatewayUrl}/v1"`,
    `model_catalog_url = "${gatewayUrl}/v1/codex/models"`,
    authLine,
    'wire_api = "responses"',
    'supports_websockets = false',
    ''
  ].join('\n')
  return `${headerLines.join('\n')}\n${text.trimEnd()}\n${block}`
}

function mergeClaudeSettings(
  existing: string,
  officialContent: string,
  keyMode: 'env' | 'inline'
): string {
  let current: Record<string, unknown> = {}
  try {
    if (existing.trim()) current = JSON.parse(existing) as Record<string, unknown>
  } catch {
    current = {}
  }
  const official = JSON.parse(officialContent) as Record<string, unknown>
  const currentEnv =
    current.env && typeof current.env === 'object' ? (current.env as Record<string, unknown>) : {}
  const officialEnv =
    official.env && typeof official.env === 'object' ? (official.env as Record<string, unknown>) : {}
  const merged: Record<string, unknown> = {
    ...current,
    model: official.model,
    apiKeyHelper:
      keyMode === 'inline'
        ? 'cat "$HOME/.config/magpie-fleet/key"'
        : official.apiKeyHelper ?? 'printf %s "$MAGPIE_API_KEY"',
    modelPicker: official.modelPicker,
    modelSettings: official.modelSettings,
    env: {
      ...currentEnv,
      ...officialEnv
    }
  }
  return JSON.stringify(merged, null, 2) + '\n'
}

function mergeClaudeJson(existing: string): string {
  let current: Record<string, unknown> = {}
  try {
    if (existing.trim()) current = JSON.parse(existing) as Record<string, unknown>
  } catch {
    current = {}
  }
  return JSON.stringify({ ...current, hasCompletedOnboarding: true }, null, 2) + '\n'
}

function mergeOpenCodeJson(
  existing: string,
  officialContent: string,
  keyMode: 'env' | 'inline',
  token: string
): string {
  let current: Record<string, unknown> = {}
  try {
    if (existing.trim()) current = JSON.parse(existing) as Record<string, unknown>
  } catch {
    current = {}
  }
  const official = JSON.parse(officialContent) as {
    model?: string
    provider?: { magpie?: { options?: Record<string, unknown> } & Record<string, unknown> }
  }
  const magpieProvider = structuredClone(official.provider?.magpie ?? {})
  if (magpieProvider.options && typeof magpieProvider.options === 'object') {
    magpieProvider.options.apiKey = keyMode === 'inline' ? token : '{env:MAGPIE_API_KEY}'
  }
  const existingProviders =
    current.provider && typeof current.provider === 'object'
      ? (current.provider as Record<string, unknown>)
      : {}
  const merged: Record<string, unknown> = {
    ...current,
    model: official.model,
    provider: {
      ...existingProviders,
      magpie: magpieProvider
    }
  }
  return JSON.stringify(merged, null, 2) + '\n'
}

async function computeAgentPlan(
  node: NodeConfig,
  agent: AgentKind,
  options: { model?: string; effort?: string; keyMode?: 'env' | 'inline'; token?: string; forApply?: boolean }
): Promise<{
  model: string
  notes: string[]
  hasToken: boolean
  existingToken: string
  writes: Array<{ path: string; exists: boolean; before: string; after: string; changed: boolean }>
}> {
  const keyMode = options.keyMode ?? 'inline'
  const gatewayUrl = getGatewayUrl()
  const official = await fetchOfficialAgentConfig(agent, options.model)
  const chosenModel = options.model || official.model

  const targetPaths =
    agent === 'codex'
      ? ['.codex/config.toml']
      : agent === 'claude'
        ? ['.claude/settings.json', '.claude.json']
        : ['.config/opencode/opencode.json']

  const remoteState = await remotePython<{
    files: Record<string, { exists: boolean; content: string }>
    hasToken: boolean
    token: string
  }>(node, readNodeTokenAndFilesScript, {
    user: node.user,
    stdinJson: { paths: targetPaths, includeToken: Boolean(options.forApply) },
    timeoutMs: 18000
  })

  const effectiveToken = options.token || remoteState.token || 'sk-magpie-key-••••'
  const writes: Array<{ path: string; exists: boolean; before: string; after: string; changed: boolean }> = []

  if (agent === 'codex') {
    const entry = remoteState.files['.codex/config.toml'] ?? { exists: false, content: '' }
    const after = mergeCodexToml(entry.content, gatewayUrl, chosenModel, keyMode, effectiveToken, options.effort)
    writes.push({
      path: '.codex/config.toml',
      exists: entry.exists,
      before: entry.content,
      after,
      changed: entry.content.trim() !== after.trim()
    })
  } else if (agent === 'claude') {
    const officialSettings = official.files.find((f) => f.path === '.claude/settings.json')?.content ?? '{}'
    const settingsEntry = remoteState.files['.claude/settings.json'] ?? { exists: false, content: '' }
    const settingsAfter = mergeClaudeSettings(settingsEntry.content, officialSettings, keyMode)
    writes.push({
      path: '.claude/settings.json',
      exists: settingsEntry.exists,
      before: settingsEntry.content,
      after: settingsAfter,
      changed: settingsEntry.content.trim() !== settingsAfter.trim()
    })
    const claudeJsonEntry = remoteState.files['.claude.json'] ?? { exists: false, content: '' }
    const claudeJsonAfter = mergeClaudeJson(claudeJsonEntry.content)
    writes.push({
      path: '.claude.json',
      exists: claudeJsonEntry.exists,
      before: claudeJsonEntry.content,
      after: claudeJsonAfter,
      changed: claudeJsonEntry.content.trim() !== claudeJsonAfter.trim()
    })
  } else {
    const officialOc = official.files.find((f) => f.path === '.config/opencode/opencode.json')?.content ?? '{}'
    const ocEntry = remoteState.files['.config/opencode/opencode.json'] ?? { exists: false, content: '' }
    const ocAfter = mergeOpenCodeJson(ocEntry.content, officialOc, keyMode, effectiveToken)
    writes.push({
      path: '.config/opencode/opencode.json',
      exists: ocEntry.exists,
      before: ocEntry.content,
      after: ocAfter,
      changed: ocEntry.content.trim() !== ocAfter.trim()
    })
  }

  return {
    model: chosenModel,
    notes: official.notes ?? [],
    hasToken: remoteState.hasToken,
    existingToken: remoteState.token,
    writes
  }
}

export async function previewAgentConfig(
  nodeIndex: number,
  agent: AgentKind,
  options?: { model?: string; effort?: string; keyMode?: 'env' | 'inline' }
): Promise<AgentConfigDiff> {
  const node = getNodes()[nodeIndex]
  if (!node) throw new Error('Node not found')
  const plan = await computeAgentPlan(node, agent, { ...options, forApply: false })
  const files: ConfigFileDiff[] = plan.writes.map((file) => ({
    path: '~/' + file.path,
    exists: file.exists,
    before: maskSecrets(file.before),
    after: maskSecrets(file.after),
    changed: file.changed
  }))
  return { agent, model: plan.model, files, notes: plan.notes }
}

const writeFilesScript = `import json, os, pathlib, time
os.umask(0o077)
data = json.load(open(0))
home = pathlib.Path.home()
stamp = time.strftime('%Y%m%d-%H%M%S')

token = data.get('token')
key_mode = data.get('keyMode') or 'inline'
if token:
    fleet_dir = home / '.config' / 'magpie-fleet'
    fleet_dir.mkdir(parents=True, exist_ok=True)
    key_file = fleet_dir / 'key'
    tmp = key_file.with_suffix('.tmp')
    tmp.write_text(token + '\\n')
    os.chmod(tmp, 0o600)
    tmp.replace(key_file)
    if key_mode == 'env':
        env_file = fleet_dir / 'env'
        etmp = env_file.with_suffix('.tmp')
        etmp.write_text(f'export MAGPIE_API_KEY="{token}"\\n')
        os.chmod(etmp, 0o600)
        etmp.replace(env_file)
        source_line = '[ -f "$HOME/.config/magpie-fleet/env" ] && . "$HOME/.config/magpie-fleet/env"'
        for rc_name in ('.profile', '.bashrc'):
            rc = home / rc_name
            content = rc.read_text(errors='ignore') if rc.exists() else ''
            if source_line not in content:
                rc.write_text(content.rstrip() + '\\n' + source_line + '\\n')

written = []
for item in data['files']:
    target = home / item['path']
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        bak = target.with_name(f'{target.name}.fleet-bak.{stamp}')
        bak.write_text(target.read_text(errors='ignore'))
        os.chmod(bak, 0o600)
    tmp = target.with_name(target.name + '.fleet-tmp')
    tmp.write_text(item['content'])
    os.chmod(tmp, 0o600)
    tmp.replace(target)
    written.append(item['path'])
print(json.dumps({'written': written}))`

function slugifyKeyName(name: string): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `fleet-${ascii || 'node-' + Date.now().toString(36).slice(-4)}`.slice(0, 42)
}

export async function applyAgentConfig(
  nodeIndex: number,
  agent: AgentKind,
  options?: { model?: string; effort?: string; keyMode?: 'env' | 'inline'; token?: string }
): Promise<NodeInspection> {
  const node = getNodes()[nodeIndex]
  if (!node) throw new Error('Node not found')
  const keyMode = options?.keyMode ?? 'inline'

  let token = options?.token
  let plan = await computeAgentPlan(node, agent, { ...options, keyMode, token, forApply: true })
  if (!token) {
    if (plan.existingToken) {
      token = plan.existingToken
    } else {
      const created = await createGatewayKey(slugifyKeyName(node.name))
      token = created.secret
      attachNodeGatewayKey(nodeIndex, created.id, created.name)
      plan = await computeAgentPlan(node, agent, { ...options, keyMode, token, forApply: true })
    }
  }

  await remotePython(node, writeFilesScript, {
    user: node.user,
    stdinJson: {
      token,
      keyMode,
      files: plan.writes.map((w) => ({ path: w.path, content: w.after }))
    },
    timeoutMs: 25000
  })
  const hubModels = await getHubEnabledModelSlugs()
  return inspectNode(getNodes()[nodeIndex], nodeIndex, hubModels)
}

const rollbackScript = `import json, os, pathlib
data = json.load(open(0))
home = pathlib.Path.home()
target = home / data['path']
backups = sorted(target.parent.glob(target.name + '.fleet-bak*'), key=lambda p: p.stat().st_mtime, reverse=True)
legacy = target.parent / (target.name + '.before-fleet')
if not backups and legacy.exists():
    backups = [legacy]
if not backups:
    raise RuntimeError('No backup found')
chosen = backups[0]
tmp = target.with_name(target.name + '.rollback-tmp')
tmp.write_text(chosen.read_text(errors='ignore'))
os.chmod(tmp, 0o600)
tmp.replace(target)
print(json.dumps({'restoredFrom': chosen.name}))`

export async function rollbackAgentConfig(nodeIndex: number, agent: AgentKind): Promise<NodeInspection> {
  const node = getNodes()[nodeIndex]
  if (!node) throw new Error('Node not found')
  const relPath =
    agent === 'codex'
      ? '.codex/config.toml'
      : agent === 'claude'
        ? '.claude/settings.json'
        : '.config/opencode/opencode.json'
  await remotePython(node, rollbackScript, {
    user: node.user,
    stdinJson: { path: relPath },
    timeoutMs: 18000
  })
  const hubModels = await getHubEnabledModelSlugs()
  return inspectNode(node, nodeIndex, hubModels)
}

const setModelScript = `import json, os, pathlib, re, time
os.umask(0o077)
data = json.load(open(0))
home = pathlib.Path.home()
agent = data['agent']
model = data['model']
effort = data.get('effort')
stamp = time.strftime('%Y%m%d-%H%M%S')

def backup_and_write(target, content):
    if target.exists():
        bak = target.with_name(f'{target.name}.fleet-bak.{stamp}')
        bak.write_text(target.read_text(errors='ignore'))
        os.chmod(bak, 0o600)
    tmp = target.with_name(target.name + '.fleet-tmp')
    tmp.write_text(content)
    os.chmod(tmp, 0o600)
    tmp.replace(target)

if agent == 'codex':
    target = home / '.codex' / 'config.toml'
    text = target.read_text(errors='ignore')
    if re.search(r'^model\\s*=', text, re.M):
        text = re.sub(r'^model\\s*=.*$', f'model = "{model}"', text, count=1, flags=re.M)
    else:
        text = f'model = "{model}"\\n' + text
    if effort:
        if re.search(r'^model_reasoning_effort\\s*=', text, re.M):
            text = re.sub(r'^model_reasoning_effort\\s*=.*$', f'model_reasoning_effort = "{effort}"', text, count=1, flags=re.M)
        else:
            text = f'model_reasoning_effort = "{effort}"\\n' + text
    backup_and_write(target, text)
elif agent == 'claude':
    target = home / '.claude' / 'settings.json'
    cfg = json.loads(target.read_text(errors='ignore'))
    cfg['model'] = model
    backup_and_write(target, json.dumps(cfg, indent=2) + '\\n')
elif agent == 'opencode':
    target = home / '.config' / 'opencode' / 'opencode.json'
    cfg = json.loads(target.read_text(errors='ignore'))
    cfg['model'] = model if model.startswith('magpie/') else 'magpie/' + model
    backup_and_write(target, json.dumps(cfg, indent=2) + '\\n')
print(json.dumps({'ok': True}))`

export async function setAgentModel(
  nodeIndex: number,
  agent: AgentKind,
  model: string,
  effort?: string
): Promise<NodeInspection> {
  const node = getNodes()[nodeIndex]
  if (!node) throw new Error('Node not found')
  if (!valid(model, /^[\w][\w./:@+\[\]-]{1,140}$/)) throw new Error('Invalid model ID')
  if (effort && !['none', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(effort)) {
    throw new Error('Invalid reasoning effort')
  }
  await remotePython(node, setModelScript, {
    user: node.user,
    stdinJson: { agent, model, effort },
    timeoutMs: 18000
  })
  const hubModels = await getHubEnabledModelSlugs()
  return inspectNode(node, nodeIndex, hubModels)
}

export async function installOrUpgradeCli(
  target: Pick<NodeConfig, 'host' | 'alias' | 'user'>,
  agent: AgentKind
): Promise<{ installedPath: string; version: string }> {
  const prefix = target.user ? `sudo -n -Hu ${target.user} ` : ''
  let script = ''
  if (agent === 'codex') {
    script = `set -e
export PATH="$HOME/.local/bin:/home/linuxbrew/.linuxbrew/bin:$HOME/.local/share/mise/installs/node/22/bin:/usr/local/bin:$PATH"
if command -v npm >/dev/null 2>&1; then
  npm install -g @openai/codex@latest --no-audit --no-fund >/dev/null 2>&1 || npm install -g @openai/codex@latest --registry=https://registry.npmmirror.com --no-audit --no-fund >/dev/null
  bin=$(command -v codex)
else
  arch=$(uname -m)
  pkg=$([ "$arch" = "aarch64" ] && echo "linux-arm64" || echo "linux-x64")
  ver=$(curl -fsSL https://registry.npmmirror.com/@openai/codex/latest | python3 -c "import sys,json;print(json.load(sys.stdin)['version'])")
  mkdir -p "$HOME/.local/bin" "$HOME/.local/share/codex-$ver"
  tmp=$(mktemp -d)
  curl -fsSL "https://registry.npmmirror.com/@openai/codex/-/codex-\${ver}-\${pkg}.tgz" -o "$tmp/cli.tgz"
  tar xzf "$tmp/cli.tgz" -C "$HOME/.local/share/codex-$ver" --strip-components=3
  ln -sf "../share/codex-$ver/bin/codex" "$HOME/.local/bin/codex"
  rm -rf "$tmp"
  bin="$HOME/.local/bin/codex"
fi
echo "$bin|$($bin --version 2>&1 | head -1)"`
  } else if (agent === 'claude') {
    script = `set -e
export PATH="$HOME/.local/bin:/home/linuxbrew/.linuxbrew/bin:$HOME/.local/share/mise/installs/node/22/bin:/usr/local/bin:$PATH"
npm install -g @anthropic-ai/claude-code@latest --no-audit --no-fund >/dev/null 2>&1 || npm install -g @anthropic-ai/claude-code@latest --registry=https://registry.npmmirror.com --no-audit --no-fund >/dev/null
bin=$(command -v claude)
echo "$bin|$($bin --version 2>&1 | head -1)"`
  } else {
    script = `set -e
export PATH="$HOME/.local/bin:/home/linuxbrew/.linuxbrew/bin:$HOME/.local/share/mise/installs/node/22/bin:/usr/local/bin:$PATH"
npm install -g opencode-ai@latest --no-audit --no-fund >/dev/null 2>&1 || npm install -g opencode-ai@latest --registry=https://registry.npmmirror.com --no-audit --no-fund >/dev/null
bin=$(command -v opencode)
echo "$bin|$($bin --version 2>&1 | head -1)"`
  }
  const encoded = Buffer.from(script, 'utf8').toString('base64')
  const res = await remoteWithOutput(target, `${prefix}bash -c "echo ${encoded} | base64 -d | bash"`, {
    timeoutMs: 180000
  })
  if (res.code !== 0) {
    throw new Error(res.stderr || res.stdout || `Failed to install ${agent}`)
  }
  const lastLine = res.stdout.split(/\r?\n/).filter(Boolean).at(-1) ?? ''
  const [installedPath, version] = lastLine.split('|')
  return { installedPath: installedPath?.trim() || agent, version: version?.trim() || '' }
}

export async function streamOnboardNode(
  payload: OnboardPayload,
  emit: (event: SseEvent) => void
): Promise<void> {
  const target: NodeConfig = {
    name: payload.name.trim(),
    region: payload.region.trim(),
    host: payload.host.trim(),
    cli: (payload.cli?.trim() || 'codex'),
    alias: payload.alias?.trim() || undefined,
    user: payload.user?.trim() || undefined
  }
  const selectedAgents: AgentKind[] = payload.agents?.length ? payload.agents : ['codex']

  // Step 1: SSH connectivity & Python check
  let t0 = Date.now()
  emit({ step: 'ssh', status: 'running', message: `Checking SSH connectivity to ${target.host}` })
  const sshCheck = await remoteWithOutput(
    target,
    `${target.user ? `sudo -n -Hu ${target.user} ` : ''}python3 -c "import platform; print(platform.system(), platform.machine())"`,
    { timeoutMs: 15000 }
  )
  if (sshCheck.code !== 0) {
    emit({
      step: 'ssh',
      status: 'error',
      message: 'SSH or Python 3 check failed',
      detail: sshCheck.stderr || sshCheck.stdout,
      durationMs: Date.now() - t0
    })
    return
  }
  emit({
    step: 'ssh',
    status: 'done',
    message: `SSH ready (${sshCheck.stdout})`,
    durationMs: Date.now() - t0
  })

  // Step 2: Detect installed CLIs
  t0 = Date.now()
  emit({ step: 'detect', status: 'running', message: 'Scanning installed CLI agents' })
  const hubModels = await getHubEnabledModelSlugs()
  const initialInspection = await inspectNode(target, -1, hubModels)
  if (!initialInspection.reachable) {
    emit({ step: 'detect', status: 'error', message: 'Failed to inspect target node', detail: initialInspection.error })
    return
  }
  const detectedSummary = initialInspection.agents
    .filter((a) => a.installed)
    .map((a) => `${a.agent}@${a.version ?? '?'}`)
    .join(', ')
  emit({
    step: 'detect',
    status: 'done',
    message: detectedSummary ? `Detected ${detectedSummary}` : 'No managed CLI installed yet',
    durationMs: Date.now() - t0
  })

  // Step 3: Optional install/upgrade missing or outdated CLIs
  if (payload.installMissing) {
    for (const agent of selectedAgents) {
      const found = initialInspection.agents.find((a) => a.agent === agent)
      const needsUpgrade =
        !found?.installed ||
        (agent === 'codex' && found.driftReasons.includes('codex_below_0_166'))
      if (needsUpgrade) {
        t0 = Date.now()
        emit({ step: `install-${agent}`, status: 'running', message: `Installing/upgrading ${agent} CLI` })
        try {
          const installed = await installOrUpgradeCli(target, agent)
          if (agent === 'codex' && installed.installedPath) target.cli = installed.installedPath
          emit({
            step: `install-${agent}`,
            status: 'done',
            message: `${agent} ready (${installed.version || installed.installedPath})`,
            durationMs: Date.now() - t0
          })
        } catch (error) {
          emit({
            step: `install-${agent}`,
            status: 'error',
            message: `Failed to install ${agent}`,
            detail: error instanceof Error ? error.message.slice(0, 180) : String(error),
            durationMs: Date.now() - t0
          })
          return
        }
      }
    }
  } else {
    const codexFound = initialInspection.agents.find((a) => a.agent === 'codex')
    if (codexFound?.path) target.cli = codexFound.path
  }

  // Step 4: Issue dedicated Gateway Key on Hub
  t0 = Date.now()
  emit({ step: 'key', status: 'running', message: 'Issuing dedicated Gateway Key on hub' })
  let issuedKey: { id: string; name: string; secret: string }
  try {
    issuedKey = await createGatewayKey(slugifyKeyName(target.name))
    target.gatewayKeyId = issuedKey.id
    target.gatewayKeyName = issuedKey.name
    emit({
      step: 'key',
      status: 'done',
      message: `Issued key ${issuedKey.name}`,
      durationMs: Date.now() - t0
    })
  } catch (error) {
    emit({
      step: 'key',
      status: 'error',
      message: 'Failed to issue Gateway Key',
      detail: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - t0
    })
    return
  }

  // Step 5: Save node to Fleet inventory
  t0 = Date.now()
  emit({ step: 'inventory', status: 'running', message: 'Saving node into local Fleet inventory' })
  const nodeIndex = appendOnboardedNode(target)
  emit({ step: 'inventory', status: 'done', message: `Node "${target.name}" saved`, durationMs: Date.now() - t0 })

  // Step 6: Backup & merge config for each selected CLI
  for (const agent of selectedAgents) {
    t0 = Date.now()
    emit({ step: `config-${agent}`, status: 'running', message: `Backing up and configuring ${agent}` })
    try {
      await applyAgentConfig(nodeIndex, agent, {
        model: payload.defaultModel || undefined,
        keyMode: payload.keyMode || 'inline',
        token: issuedKey.secret
      })
      emit({
        step: `config-${agent}`,
        status: 'done',
        message: `${agent} configured cleanly`,
        durationMs: Date.now() - t0
      })
    } catch (error) {
      emit({
        step: `config-${agent}`,
        status: 'error',
        message: `Failed to configure ${agent}`,
        detail: error instanceof Error ? error.message.slice(0, 180) : String(error),
        durationMs: Date.now() - t0
      })
      return
    }
  }

  // Step 7: Final verification
  t0 = Date.now()
  emit({ step: 'verify', status: 'running', message: 'Verifying remote catalog and node health' })
  const finalInspection = await inspectNode(getNodes()[nodeIndex], nodeIndex, hubModels)
  if (payload.verifyModelCall && selectedAgents.includes('codex') && finalInspection.agents[0]?.path) {
    const prefix = target.user ? `sudo -n -Hu ${target.user} ` : ''
    const checkRes = await remoteWithOutput(
      target,
      `timeout 45 ${prefix}${finalInspection.agents[0].path} exec --ephemeral --skip-git-repo-check -C /tmp -s read-only "Reply only FLEET_OK. No tools." </dev/null`,
      { timeoutMs: 55000 }
    )
    const replied = checkRes.stdout.includes('FLEET_OK')
    emit({
      step: 'verify',
      status: replied ? 'done' : 'info',
      message: replied ? 'Catalog & live Codex reply verified (FLEET_OK)' : 'Catalog verified; live reply check skipped or timed out',
      durationMs: Date.now() - t0,
      payload: finalInspection
    })
  } else {
    emit({
      step: 'verify',
      status: 'done',
      message: `Node ready (${finalInspection.models?.length ?? 0} models visible)`,
      durationMs: Date.now() - t0,
      payload: finalInspection
    })
  }
}
