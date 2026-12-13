import type { RoutingGroup, RoutingStrategy } from '../shared/contracts.js'
import { getGateway, getHub, getMagpieCmd, valid } from './config.js'
import { remote, remotePython } from './ssh.js'
import { routes } from './vendors.js'

const listGroupsScript = `import json, os, re, subprocess
data = json.load(open(0))
env = dict(os.environ, MAGPIE_ADDR=data['gateway'])
magpie = data['magpie']

out = subprocess.run([magpie, 'groups'], env=env, capture_output=True, text=True, timeout=15).stdout
groups = []
seen = set()
for raw in out.splitlines():
    line = raw.strip()
    if not line or line.startswith('no routing') or line.startswith('ID '):
        continue
    match = re.match(r'^([a-zA-Z0-9][a-zA-Z0-9._-]{0,63})\\s{2,}(.+)$', line)
    if not match:
        continue
    gid = match.group(1)
    if gid in seen or gid in ('yours', 'found', 'auto'):
        continue
    seen.add(gid)
    detail = subprocess.run([magpie, 'group', gid], env=env, capture_output=True, text=True, timeout=10).stdout
    name = gid
    routing = 'smart'
    note = ''
    models = []
    for dline in detail.splitlines():
        stripped = dline.strip()
        if stripped.startswith('name:'):
            name = stripped.split(':', 1)[1].strip()
        elif stripped.startswith('routing:'):
            routing = stripped.split(':', 1)[1].strip().split()[0]
        elif stripped.startswith('note:'):
            note = stripped.split(':', 1)[1].strip()
        elif '/' in stripped and not stripped.startswith('http') and not stripped.startswith('magpie'):
            token = stripped.split()[0].lstrip('-•*').strip()
            if '/' in token and re.match(r'^[\\w./:@+-]+$', token):
                models.append(token)
    groups.append({
        'id': gid,
        'name': name,
        'note': note or None,
        'routing': routing,
        'models': models,
        'source': 'found' if gid.startswith('auto-') else 'custom'
    })
print(json.dumps(groups))`

export async function listGroups(): Promise<RoutingGroup[]> {
  const hub = getHub()
  return remotePython<RoutingGroup[]>(hub, listGroupsScript, {
    stdinJson: { magpie: hub.magpie, gateway: getGateway() },
    timeoutMs: 20000
  })
}

const saveGroupScript = `import json, os, subprocess, sys
data = json.load(sys.stdin)
env = dict(os.environ, MAGPIE_ADDR=data['gateway'])
magpie = data['magpie']
args = [magpie, 'group', 'add', data['name'], 'models=' + ','.join(data['models']), 'routing=' + data['routing']]
res = subprocess.run(args, env=env, capture_output=True, text=True, timeout=20)
if res.returncode != 0:
    sys.stderr.write(res.stderr or res.stdout)
    sys.exit(res.returncode)
if data.get('note') is not None:
    gid = data['name'].lower().replace(' ', '-')
    subprocess.run([magpie, 'group', 'set', gid, 'note=' + data['note']], env=env, capture_output=True, text=True, timeout=15)
print(json.dumps({'ok': True}))`

export async function saveGroup(payload: unknown): Promise<{ status: number; groups?: RoutingGroup[] }> {
  if (!payload || typeof payload !== 'object') return { status: 400 }
  const { name, models, routing = 'smart', note } = payload as Record<string, unknown>
  if (
    !valid(name, /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,47}$/u) ||
    !Array.isArray(models) ||
    models.length === 0 ||
    !models.every((m) => typeof m === 'string' && /^[\w./:@*+-]{2,128}$/.test(m)) ||
    typeof routing !== 'string' ||
    !routes.includes(routing as RoutingStrategy)
  ) {
    return { status: 400 }
  }
  const hub = getHub()
  await remotePython(hub, saveGroupScript, {
    stdinJson: {
      magpie: hub.magpie,
      gateway: getGateway(),
      name: name.trim(),
      models,
      routing,
      note: typeof note === 'string' ? note.trim().slice(0, 120) : undefined
    },
    timeoutMs: 25000
  })
  return { status: 200, groups: await listGroups() }
}

export async function deleteGroup(id: string): Promise<RoutingGroup[]> {
  if (!valid(id, /^[a-zA-Z0-9][\w.-]{0,63}$/)) throw new Error('Invalid group ID')
  await remote(getHub(), `${getMagpieCmd()} group rm ${id}`, { timeoutMs: 15000 })
  return listGroups()
}
