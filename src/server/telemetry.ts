import type { NodeTelemetry, QuotaInfo, TelemetrySummary, UsageRecord } from '../shared/contracts.js'
import { getGateway, getHub, getNodes } from './config.js'
import { remotePython } from './ssh.js'

const telemetryScript = `import json, os, pathlib, subprocess
from datetime import datetime, timezone, timedelta

data = json.load(open(0))
hours = int(data.get('hours') or 24)
folder = pathlib.Path(os.getenv('XDG_CONFIG_HOME') or pathlib.Path.home() / '.config') / 'magpie'
usage_path = folder / 'usage.jsonl'

now = datetime.now(timezone.utc)
cutoff = now - timedelta(hours=hours)
records = []

if usage_path.exists():
    lines = usage_path.read_text(errors='ignore').splitlines()
    for line in lines[-6000:]:
        if not line.strip():
            continue
        try:
            item = json.loads(line)
            ts_raw = item.get('t')
            if not isinstance(ts_raw, str):
                continue
            ts = datetime.fromisoformat(ts_raw.replace('Z', '+00:00'))
            if ts.tzinfo is None:
                ts = ts.replace(tzinfo=timezone.utc)
            if ts < cutoff:
                continue
            records.append({
                't': ts.astimezone(timezone.utc).isoformat(),
                'agent': str(item.get('agent') or 'unknown'),
                'provider': str(item.get('provider') or ''),
                'model': str(item.get('model') or ''),
                'callerKeyName': str(item.get('callerKeyName') or 'local'),
                'status': int(item.get('status') or 0),
                'ms': int(item.get('ms') or 0),
                'ttftMs': int(item.get('ttft_ms') or 0),
                'inTokens': int(item.get('in') or 0),
                'outTokens': int(item.get('out') or 0),
                'cacheRead': int(item.get('cache_read') or 0),
                'cacheWrite': int(item.get('cache_write') or 0),
                'effort': str(item.get('effort') or '') or None,
                'stop': str(item.get('stop') or '') or None
            })
        except Exception:
            continue

quotas = []
try:
    env = dict(os.environ, MAGPIE_ADDR=data['gateway'])
    qout = subprocess.run([data['magpie'], 'quota', '--json'], env=env, capture_output=True, text=True, timeout=12)
    if qout.returncode == 0 and qout.stdout.strip():
        parsed = json.loads(qout.stdout)
        if isinstance(parsed, list):
            quotas = parsed
except Exception:
    quotas = []

print(json.dumps({'records': records, 'quotas': quotas}))`

function percentile(values: number[], pct: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1))
  return Math.round(sorted[index])
}

function computeCacheHit(inTokens: number, cacheRead: number): number {
  if (cacheRead <= 0) return 0
  const denom = cacheRead > inTokens ? inTokens + cacheRead : Math.max(inTokens, 1)
  return Math.min(100, Math.round((cacheRead / denom) * 1000) / 10)
}

export async function readTelemetry(windowHours = 24): Promise<TelemetrySummary> {
  const safeHours = [24, 72, 168].includes(windowHours) ? windowHours : 24
  const hub = getHub()
  const { records, quotas } = await remotePython<{ records: UsageRecord[]; quotas: QuotaInfo[] }>(
    hub,
    telemetryScript,
    {
      stdinJson: { hours: safeHours, magpie: hub.magpie, gateway: getGateway() },
      timeoutMs: 25000
    }
  )

  const nodes = getNodes()
  const keyToNodeName = new Map<string, string>()
  for (const node of nodes) {
    if (node.gatewayKeyName) keyToNodeName.set(node.gatewayKeyName, node.name)
  }

  function resolveNodeLabel(callerKeyName: string): string {
    if (keyToNodeName.has(callerKeyName)) return keyToNodeName.get(callerKeyName)!
    return callerKeyName
  }

  const totalRequests = records.length
  const errors = records.filter((r) => r.status >= 400 || r.status === 0)
  const errorCount = errors.length
  const successRate = totalRequests === 0 ? 100 : Math.round(((totalRequests - errorCount) / totalRequests) * 1000) / 10
  const totalInTokens = records.reduce((sum, r) => sum + r.inTokens, 0)
  const totalOutTokens = records.reduce((sum, r) => sum + r.outTokens, 0)
  const totalCacheRead = records.reduce((sum, r) => sum + r.cacheRead, 0)
  const ttftValues = records.filter((r) => r.status >= 200 && r.status < 300 && r.ttftMs > 0).map((r) => r.ttftMs)

  const bucketCount = safeHours === 24 ? 24 : 14
  const bucketSizeMs = (safeHours * 3600 * 1000) / bucketCount
  const nowMs = Date.now()
  const hourly = Array.from({ length: bucketCount }, (_, idx) => {
    const start = nowMs - (bucketCount - idx) * bucketSizeMs
    const labelDate = new Date(start)
    const hour =
      safeHours === 24
        ? `${String(labelDate.getHours()).padStart(2, '0')}:00`
        : `${labelDate.getMonth() + 1}/${labelDate.getDate()} ${String(labelDate.getHours()).padStart(2, '0')}h`
    return { hour, requests: 0, errors: 0, tokens: 0, start }
  })

  const nodeMap = new Map<
    string,
    { requests: number; errors: number; inTokens: number; outTokens: number; cacheRead: number; ttfts: number[] }
  >()
  const agentMap = new Map<string, { requests: number; tokens: number; errors: number }>()
  const modelMap = new Map<string, { requests: number; tokens: number; errors: number; ttfts: number[] }>()

  for (const record of records) {
    const ts = Date.parse(record.t)
    const bucketIndex = Math.min(
      bucketCount - 1,
      Math.max(0, Math.floor((ts - (nowMs - safeHours * 3600 * 1000)) / bucketSizeMs))
    )
    const bucket = hourly[bucketIndex]
    if (bucket) {
      bucket.requests += 1
      if (record.status >= 400 || record.status === 0) bucket.errors += 1
      bucket.tokens += record.inTokens + record.outTokens
    }

    const nodeName = resolveNodeLabel(record.callerKeyName)
    const nodeEntry = nodeMap.get(nodeName) ?? {
      requests: 0,
      errors: 0,
      inTokens: 0,
      outTokens: 0,
      cacheRead: 0,
      ttfts: []
    }
    nodeEntry.requests += 1
    if (record.status >= 400 || record.status === 0) nodeEntry.errors += 1
    nodeEntry.inTokens += record.inTokens
    nodeEntry.outTokens += record.outTokens
    nodeEntry.cacheRead += record.cacheRead
    if (record.status >= 200 && record.status < 300 && record.ttftMs > 0) nodeEntry.ttfts.push(record.ttftMs)
    nodeMap.set(nodeName, nodeEntry)

    const agentEntry = agentMap.get(record.agent) ?? { requests: 0, tokens: 0, errors: 0 }
    agentEntry.requests += 1
    agentEntry.tokens += record.inTokens + record.outTokens
    if (record.status >= 400 || record.status === 0) agentEntry.errors += 1
    agentMap.set(record.agent, agentEntry)

    const modelKey = record.provider ? `${record.provider}/${record.model}` : record.model
    const modelEntry = modelMap.get(modelKey) ?? { requests: 0, tokens: 0, errors: 0, ttfts: [] }
    modelEntry.requests += 1
    modelEntry.tokens += record.inTokens + record.outTokens
    if (record.status >= 400 || record.status === 0) modelEntry.errors += 1
    if (record.status >= 200 && record.status < 300 && record.ttftMs > 0) modelEntry.ttfts.push(record.ttftMs)
    modelMap.set(modelKey, modelEntry)
  }

  const byNode: NodeTelemetry[] = [...nodeMap.entries()]
    .map(([name, item]) => ({
      name,
      requests: item.requests,
      errors: item.errors,
      inTokens: item.inTokens,
      outTokens: item.outTokens,
      cacheRead: item.cacheRead,
      cacheHitRate: computeCacheHit(item.inTokens, item.cacheRead),
      ttftP50: percentile(item.ttfts, 50),
      ttftP95: percentile(item.ttfts, 95)
    }))
    .sort((a, b) => b.requests - a.requests)

  const byAgent = [...agentMap.entries()]
    .map(([agent, item]) => ({ agent, ...item }))
    .sort((a, b) => b.requests - a.requests)

  const byModel = [...modelMap.entries()]
    .map(([model, item]) => ({
      model,
      requests: item.requests,
      tokens: item.tokens,
      errors: item.errors,
      ttftP50: percentile(item.ttfts, 50)
    }))
    .sort((a, b) => b.requests - a.requests)

  return {
    windowHours: safeHours,
    totalRequests,
    successRate,
    errorCount,
    totalInTokens,
    totalOutTokens,
    totalCacheRead,
    cacheHitRate: computeCacheHit(totalInTokens, totalCacheRead),
    ttftP50: percentile(ttftValues, 50),
    ttftP95: percentile(ttftValues, 95),
    hourly: hourly.map(({ hour, requests, errors: errCount, tokens }) => ({
      hour,
      requests,
      errors: errCount,
      tokens
    })),
    byNode,
    byAgent,
    byModel,
    recentErrors: [...errors].reverse().slice(0, 30),
    recentLogs: [...records].reverse().slice(0, 80),
    quotas: quotas.map((q) => ({
      ...q,
      windows: Array.isArray(q.windows) ? q.windows : []
    }))
  }
}
