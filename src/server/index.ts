import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AgentKind, FleetConfig, OnboardPayload, SseEvent } from '../shared/contracts.js'
import {
  changeNode,
  getHub,
  getInventory,
  getNodes,
  initializeFleetConfig,
  isConfigured
} from './config.js'
import {
  applyAgentConfig,
  getHubEnabledModelSlugs,
  inspectNode,
  installOrUpgradeCli,
  previewAgentConfig,
  rollbackAgentConfig,
  setAgentModel,
  streamOnboardNode
} from './agents.js'
import {
  createGatewayKey,
  getHubStatus,
  listGatewayKeys,
  revokeGatewayKey,
  syncHubCatalog,
  updateGatewayKeyLimit,
  updateGatewayKeyModels,
  upgradeHub
} from './hub.js'
import { deleteGroup, listGroups, saveGroup } from './groups.js'
import { readSettings, updateSetting } from './settings.js'
import { disconnectManagement, isManagementOpen, openManagement } from './ssh.js'
import { readTelemetry } from './telemetry.js'
import {
  addVendor,
  deleteVendor,
  listPresets,
  listVendors,
  previewUpstreamModels,
  refreshVendor,
  rotateVendorKey,
  routes,
  setVendorRouting,
  testVendor,
  updateVendorModels
} from './vendors.js'

const host = '127.0.0.1'
const port = Number(process.env.PORT || 3745)
const currentDir = resolve(fileURLToPath(new URL('.', import.meta.url)))
const webRoot = resolve(currentDir, '../web')

const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff'
}

const allowedAgents = new Set<AgentKind>(['codex', 'claude', 'opencode'])

function setSecurityHeaders(res: ServerResponse, isHtml = false) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  if (isHtml) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'"
    )
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  setSecurityHeaders(res)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  })
  res.end(JSON.stringify(body))
}

function sendError(res: ServerResponse, status: number, message: string) {
  sendJson(res, status, { error: message })
}

function allowedOrigins(req: IncomingMessage): Set<string> {
  const result = new Set<string>([
    `http://${host}:${port}`,
    `http://localhost:${port}`,
    'http://127.0.0.1:5173',
    'http://localhost:5173'
  ])
  if (req.headers.host) {
    result.add(`http://${req.headers.host}`)
  }
  return result
}

function isOriginAllowed(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  if (!origin) return true
  return allowedOrigins(req).has(origin)
}

async function readJsonBody(req: IncomingMessage, maxBytes = 1024 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > maxBytes) throw new Error('Request payload too large')
    chunks.push(buf)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  const parsed = JSON.parse(text) as unknown
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON body must be an object')
  }
  return parsed as Record<string, unknown>
}

function parseIndex(raw: string): number {
  if (!/^\d+$/.test(raw)) return -1
  return Number.parseInt(raw, 10)
}

function parseAgent(raw: string): AgentKind | null {
  return allowedAgents.has(raw as AgentKind) ? (raw as AgentKind) : null
}

function requireConfigured(res: ServerResponse): boolean {
  if (isConfigured()) return true
  sendError(res, 412, 'Fleet is not configured yet')
  return false
}

function serveStatic(res: ServerResponse, pathname: string) {
  if (!existsSync(webRoot)) {
    setSecurityHeaders(res, true)
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Frontend bundle not built. Run npm run build first.')
    return
  }

  let candidate = pathname === '/' ? '/index.html' : pathname
  try {
    candidate = decodeURIComponent(candidate)
  } catch {
    res.writeHead(400)
    res.end('Bad request')
    return
  }

  let filePath = resolve(webRoot, `.${candidate}`)
  if (!filePath.startsWith(webRoot)) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }

  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(webRoot, 'index.html')
  }

  const ext = extname(filePath).toLowerCase()
  const contentType = mimeTypes[ext] || 'application/octet-stream'
  const isHtml = ext === '.html'
  setSecurityHeaders(res, isHtml)
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isHtml
      ? 'no-store'
      : candidate.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache'
  })
  res.end(readFileSync(filePath))
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL) {
  const method = req.method || 'GET'
  const pathname = url.pathname

  if (method !== 'GET' && method !== 'HEAD' && !isOriginAllowed(req)) {
    sendError(res, 403, 'Origin not allowed')
    return
  }

  if (method === 'GET' && pathname === '/api/inventory') {
    sendJson(res, 200, getInventory())
    return
  }

  if (method === 'POST' && pathname === '/api/setup') {
    const body = await readJsonBody(req)
    const inventory = initializeFleetConfig(body as unknown as FleetConfig)
    disconnectManagement()
    sendJson(res, 200, { inventory })
    return
  }

  if (!requireConfigured(res)) return

  if (method === 'GET' && pathname === '/api/hub/status') {
    const checkUpdate = url.searchParams.get('checkUpdate') === '1'
    const status = await getHubStatus(checkUpdate)
    sendJson(res, 200, status)
    return
  }

  if (method === 'POST' && pathname === '/api/hub/upgrade') {
    const result = await upgradeHub()
    sendJson(res, 200, result)
    return
  }

  if (method === 'POST' && pathname === '/api/sync') {
    await syncHubCatalog()
    sendJson(res, 200, { ok: true })
    return
  }

  if (method === 'GET' && pathname === '/api/manage') {
    sendJson(res, 200, { open: isManagementOpen() })
    return
  }

  if (method === 'POST' && pathname === '/api/manage') {
    const targetUrl = await openManagement()
    sendJson(res, 200, { open: true, url: targetUrl })
    return
  }

  if (method === 'DELETE' && pathname === '/api/manage') {
    disconnectManagement()
    sendJson(res, 200, { open: false })
    return
  }

  if (method === 'GET' && pathname === '/api/nodes') {
    const nodes = getNodes()
    const hubModels = await getHubEnabledModelSlugs()
    const inspections = await Promise.all(
      nodes.map((node, index) => inspectNode(node, index, hubModels))
    )
    sendJson(res, 200, {
      revision: getInventory().revision,
      hubModels,
      nodes: inspections
    })
    return
  }

  if (method === 'POST' && pathname === '/api/nodes/onboard') {
    const body = await readJsonBody(req)
    setSecurityHeaders(res)
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    })
    const emit = (event: SseEvent) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(event)}\n\n`)
      }
    }
    try {
      await streamOnboardNode(body as unknown as OnboardPayload, emit)
    } catch (error) {
      emit({
        step: 'complete',
        status: 'error',
        message: error instanceof Error ? error.message : 'Onboarding failed'
      })
    } finally {
      if (!res.writableEnded) res.end()
    }
    return
  }

  if (method === 'POST' && pathname === '/api/nodes') {
    const body = await readJsonBody(req)
    const result = changeNode(
      {
        revision: String(body.revision ?? ''),
        index: getNodes().length,
        action: 'add',
        node: body.node as never
      },
      disconnectManagement
    )
    if (result.status !== 200) {
      sendError(
        res,
        result.status,
        result.status === 409 ? 'Inventory changed externally, refresh and retry' : 'Invalid node payload'
      )
      return
    }
    sendJson(res, 200, { inventory: getInventory() })
    return
  }

  const nodeSingleMatch = pathname.match(/^\/api\/nodes\/(\d+)$/)
  if (nodeSingleMatch) {
    const index = parseIndex(nodeSingleMatch[1])
    if (method === 'GET') {
      const node = getNodes()[index]
      if (!node) {
        sendError(res, 404, 'Node not found')
        return
      }
      const hubModels = await getHubEnabledModelSlugs()
      const inspection = await inspectNode(node, index, hubModels)
      sendJson(res, 200, inspection)
      return
    }
    if (method === 'PUT') {
      const body = await readJsonBody(req)
      const result = changeNode(
        {
          revision: String(body.revision ?? ''),
          index,
          action: 'edit',
          node: body.node as never
        },
        disconnectManagement
      )
      if (result.status !== 200) {
        sendError(
          res,
          result.status,
          result.status === 409 ? 'Inventory changed externally, refresh and retry' : 'Failed to update node'
        )
        return
      }
      sendJson(res, 200, { inventory: getInventory() })
      return
    }
    if (method === 'DELETE') {
      const body = await readJsonBody(req)
      const revokeKey = Boolean(body.revokeKey)
      const result = changeNode(
        {
          revision: String(body.revision ?? ''),
          index,
          action: 'delete'
        },
        disconnectManagement
      )
      if (result.status !== 200) {
        sendError(
          res,
          result.status,
          result.status === 409
            ? 'Inventory changed externally, refresh and retry'
            : 'Cannot delete this node (hub node cannot be removed)'
        )
        return
      }
      let keyRevoked = false
      if (revokeKey && result.removedNode?.gatewayKeyId) {
        try {
          await revokeGatewayKey(result.removedNode.gatewayKeyId)
          keyRevoked = true
        } catch {
          keyRevoked = false
        }
      }
      sendJson(res, 200, { inventory: getInventory(), keyRevoked })
      return
    }
  }

  const nodeAgentActionMatch = pathname.match(
    /^\/api\/nodes\/(\d+)\/agents\/([a-z]+)\/(preview|apply|rollback|model|install)$/
  )
  if (nodeAgentActionMatch && method === 'POST') {
    const index = parseIndex(nodeAgentActionMatch[1])
    const agent = parseAgent(nodeAgentActionMatch[2])
    const action = nodeAgentActionMatch[3]
    if (!agent) {
      sendError(res, 400, 'Unsupported agent type')
      return
    }
    const body = await readJsonBody(req)

    if (action === 'preview') {
      const diff = await previewAgentConfig(index, agent, {
        model: typeof body.model === 'string' ? body.model : undefined,
        effort: typeof body.effort === 'string' ? body.effort : undefined,
        keyMode: body.keyMode === 'env' ? 'env' : 'inline'
      })
      sendJson(res, 200, diff)
      return
    }
    if (action === 'apply') {
      const inspection = await applyAgentConfig(index, agent, {
        model: typeof body.model === 'string' ? body.model : undefined,
        effort: typeof body.effort === 'string' ? body.effort : undefined,
        keyMode: body.keyMode === 'env' ? 'env' : 'inline',
        token: typeof body.token === 'string' && body.token.trim() ? body.token.trim() : undefined
      })
      sendJson(res, 200, { node: inspection, inventory: getInventory() })
      return
    }
    if (action === 'rollback') {
      const inspection = await rollbackAgentConfig(index, agent)
      sendJson(res, 200, { node: inspection })
      return
    }
    if (action === 'model') {
      const model = typeof body.model === 'string' ? body.model.trim() : ''
      const effort = typeof body.effort === 'string' && body.effort.trim() ? body.effort.trim() : undefined
      if (!model) {
        sendError(res, 400, 'Model is required')
        return
      }
      const inspection = await setAgentModel(index, agent, model, effort)
      sendJson(res, 200, { node: inspection })
      return
    }
    if (action === 'install') {
      const node = getNodes()[index]
      if (!node) {
        sendError(res, 404, 'Node not found')
        return
      }
      const installed = await installOrUpgradeCli(node, agent)
      const hubModels = await getHubEnabledModelSlugs()
      const inspection = await inspectNode(node, index, hubModels)
      sendJson(res, 200, { installed, node: inspection })
      return
    }
  }

  if (method === 'GET' && pathname === '/api/gateway-keys') {
    const keys = await listGatewayKeys()
    sendJson(res, 200, { keys })
    return
  }

  if (method === 'POST' && pathname === '/api/gateway-keys') {
    const body = await readJsonBody(req)
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const created = await createGatewayKey(name)
    const keys = await listGatewayKeys()
    sendJson(res, 201, { created, keys })
    return
  }

  const keyModelsMatch = pathname.match(/^\/api\/gateway-keys\/([^/]+)\/models$/)
  if (keyModelsMatch && method === 'PUT') {
    const keyId = decodeURIComponent(keyModelsMatch[1])
    const body = await readJsonBody(req)
    const models = Array.isArray(body.models) ? body.models.map(String) : []
    const keys = await updateGatewayKeyModels(keyId, models)
    sendJson(res, 200, { keys })
    return
  }

  const keyLimitMatch = pathname.match(/^\/api\/gateway-keys\/([^/]+)\/limit$/)
  if (keyLimitMatch && method === 'PUT') {
    const keyId = decodeURIComponent(keyLimitMatch[1])
    const body = await readJsonBody(req)
    const period = body.period as 'off' | 'day' | 'week' | 'month'
    if (!['off', 'day', 'week', 'month'].includes(period)) {
      sendError(res, 400, 'Invalid limit period')
      return
    }
    const tokens = typeof body.tokens === 'number' && Number.isFinite(body.tokens) ? body.tokens : undefined
    const cost = typeof body.cost === 'number' && Number.isFinite(body.cost) ? body.cost : undefined
    const keys = await updateGatewayKeyLimit(keyId, period, tokens, cost)
    sendJson(res, 200, { keys })
    return
  }

  const keyDeleteMatch = pathname.match(/^\/api\/gateway-keys\/([^/]+)$/)
  if (keyDeleteMatch && method === 'DELETE') {
    const keyId = decodeURIComponent(keyDeleteMatch[1])
    await revokeGatewayKey(keyId)
    const keys = await listGatewayKeys()
    sendJson(res, 200, { keys })
    return
  }

  if (method === 'GET' && pathname === '/api/vendors') {
    const discover = url.searchParams.get('discover') === '1'
    const vendors = await listVendors(discover)
    sendJson(res, 200, { vendors, routes })
    return
  }

  if (method === 'GET' && pathname === '/api/vendors/presets') {
    const presets = await listPresets()
    sendJson(res, 200, { presets })
    return
  }

  if (method === 'POST' && pathname === '/api/vendors/preview') {
    const body = await readJsonBody(req)
    const result = await previewUpstreamModels(body)
    if (result.status !== 200) {
      sendError(res, result.status, 'Invalid preview parameters')
      return
    }
    sendJson(res, 200, result.result)
    return
  }

  if (method === 'POST' && pathname === '/api/vendors') {
    const body = await readJsonBody(req)
    const result = await addVendor(body)
    if (result.status !== 200) {
      sendError(res, result.status, result.error || 'Failed to add provider')
      return
    }
    sendJson(res, 200, { vendors: result.vendors, routes })
    return
  }

  const vendorSubMatch = pathname.match(/^\/api\/vendors\/([^/]+)\/(models|key|routing|refresh|test)$/)
  if (vendorSubMatch) {
    const id = decodeURIComponent(vendorSubMatch[1])
    const action = vendorSubMatch[2]
    const body = await readJsonBody(req)

    if (action === 'models' && method === 'PUT') {
      const models = Array.isArray(body.models) ? body.models.map(String) : []
      const vendors = await updateVendorModels(id, models)
      sendJson(res, 200, { vendors, routes })
      return
    }
    if (action === 'key' && method === 'PUT') {
      const secret = typeof body.secret === 'string' ? body.secret.trim() : ''
      const vendors = await rotateVendorKey(id, secret)
      sendJson(res, 200, { vendors, routes })
      return
    }
    if (action === 'routing' && method === 'PUT') {
      const result = await setVendorRouting(id, String(body.routing ?? ''), String(body.previous ?? ''))
      if (result.status !== 200) {
        sendError(
          res,
          result.status,
          result.status === 409 ? 'Routing strategy changed externally, refresh first' : 'Invalid routing strategy'
        )
        return
      }
      sendJson(res, 200, { vendors: result.vendors, routes })
      return
    }
    if (action === 'refresh' && method === 'POST') {
      const vendors = await refreshVendor(id)
      sendJson(res, 200, { vendors, routes })
      return
    }
    if (action === 'test' && method === 'POST') {
      const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined
      const result = await testVendor(id, model)
      sendJson(res, 200, result)
      return
    }
  }

  const vendorDeleteMatch = pathname.match(/^\/api\/vendors\/([^/]+)$/)
  if (vendorDeleteMatch && method === 'DELETE') {
    const id = decodeURIComponent(vendorDeleteMatch[1])
    const vendors = await deleteVendor(id)
    sendJson(res, 200, { vendors, routes })
    return
  }

  if (method === 'GET' && pathname === '/api/groups') {
    const groups = await listGroups()
    sendJson(res, 200, { groups, routes })
    return
  }

  if (method === 'POST' && pathname === '/api/groups') {
    const body = await readJsonBody(req)
    const result = await saveGroup(body)
    if (result.status !== 200) {
      sendError(res, result.status, 'Invalid routing group payload')
      return
    }
    sendJson(res, 200, { groups: result.groups, routes })
    return
  }

  const groupDeleteMatch = pathname.match(/^\/api\/groups\/([^/]+)$/)
  if (groupDeleteMatch && method === 'DELETE') {
    const id = decodeURIComponent(groupDeleteMatch[1])
    const groups = await deleteGroup(id)
    sendJson(res, 200, { groups, routes })
    return
  }

  if (method === 'GET' && pathname === '/api/settings') {
    const fields = await readSettings()
    sendJson(res, 200, { hub: getHub().name, fields })
    return
  }

  const settingPutMatch = pathname.match(/^\/api\/settings\/([^/]+)$/)
  if (settingPutMatch && method === 'PUT') {
    const key = decodeURIComponent(settingPutMatch[1])
    const body = await readJsonBody(req)
    const value = body.value === null ? null : String(body.value ?? '')
    const previous = String(body.previous ?? '')
    const result = await updateSetting(key, value, previous)
    if (result.status !== 200) {
      sendError(
        res,
        result.status,
        result.status === 409 ? 'Setting changed externally, refresh first' : 'Invalid setting value'
      )
      return
    }
    sendJson(res, 200, { field: result.field })
    return
  }

  if (method === 'GET' && pathname === '/api/telemetry') {
    const rawWindow = Number(url.searchParams.get('window') || 24)
    const windowHours = [24, 72, 168].includes(rawWindow) ? rawWindow : 24
    const summary = await readTelemetry(windowHours)
    sendJson(res, 200, summary)
    return
  }

  sendError(res, 404, `Unknown API route: ${method} ${pathname}`)
}

const server = createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || `${host}:${port}`}`)
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((error) => {
      const message = error instanceof Error ? error.message : 'Internal server error'
      if (!res.headersSent) {
        sendError(res, 500, message)
      } else if (!res.writableEnded) {
        res.end()
      }
    })
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405)
    res.end('Method not allowed')
    return
  }
  serveStatic(res, url.pathname)
})

function shutdown() {
  disconnectManagement()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 2000).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

server.listen(port, host, () => {
  console.log(`Magpie Fleet V2 listening at http://${host}:${port}`)
})
