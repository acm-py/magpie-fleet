import type {
  AgentConfigDiff,
  AgentKind,
  FleetConfig,
  GatewayKeyInfo,
  HubStatus,
  InventoryResponse,
  NodeConfig,
  NodeInspection,
  OnboardPayload,
  PresetVendor,
  ProviderTestResult,
  RoutingGroup,
  RoutingStrategy,
  SettingField,
  SettingsResponse,
  SseEvent,
  TelemetrySummary,
  UpstreamPreviewResult,
  Vendor,
  VendorProtocol
} from '../shared/contracts.js'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init?.headers as Record<string, string> | undefined)
  }
  if (init?.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }
  const res = await fetch(path, { ...init, headers })
  const text = await res.text()
  let data: unknown = {}
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { error: text }
    }
  }
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data !== null && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`
    throw new ApiError(res.status, msg)
  }
  return data as T
}

export const api = {
  getInventory: () => request<InventoryResponse>('/api/inventory'),
  setupFleet: (config: FleetConfig) =>
    request<{ inventory: InventoryResponse }>('/api/setup', {
      method: 'POST',
      body: JSON.stringify(config)
    }),
  getHubStatus: (checkUpdate = false) =>
    request<HubStatus>(`/api/hub/status${checkUpdate ? '?checkUpdate=1' : ''}`),
  upgradeHub: () =>
    request<{ output: string; status: HubStatus }>('/api/hub/upgrade', { method: 'POST' }),
  syncCatalog: () => request<{ ok: boolean }>('/api/sync', { method: 'POST' }),
  getManageStatus: () => request<{ open: boolean }>('/api/manage'),
  openManage: () => request<{ open: boolean; url: string }>('/api/manage', { method: 'POST' }),
  closeManage: () => request<{ open: boolean }>('/api/manage', { method: 'DELETE' }),

  getNodes: () =>
    request<{ revision: string; hubModels: string[]; nodes: NodeInspection[] }>('/api/nodes'),
  getNode: (index: number) => request<NodeInspection>(`/api/nodes/${index}`),
  addNode: (revision: string, node: NodeConfig) =>
    request<{ inventory: InventoryResponse }>('/api/nodes', {
      method: 'POST',
      body: JSON.stringify({ revision, node })
    }),
  updateNode: (index: number, revision: string, node: NodeConfig) =>
    request<{ inventory: InventoryResponse }>(`/api/nodes/${index}`, {
      method: 'PUT',
      body: JSON.stringify({ revision, node })
    }),
  deleteNode: (index: number, revision: string, revokeKey: boolean) =>
    request<{ inventory: InventoryResponse; keyRevoked: boolean }>(`/api/nodes/${index}`, {
      method: 'DELETE',
      body: JSON.stringify({ revision, revokeKey })
    }),

  previewAgentConfig: (
    nodeIndex: number,
    agent: AgentKind,
    options?: { model?: string; effort?: string; keyMode?: 'env' | 'inline' }
  ) =>
    request<AgentConfigDiff>(`/api/nodes/${nodeIndex}/agents/${agent}/preview`, {
      method: 'POST',
      body: JSON.stringify(options ?? {})
    }),
  applyAgentConfig: (
    nodeIndex: number,
    agent: AgentKind,
    options?: { model?: string; effort?: string; keyMode?: 'env' | 'inline'; token?: string }
  ) =>
    request<{ node: NodeInspection; inventory: InventoryResponse }>(
      `/api/nodes/${nodeIndex}/agents/${agent}/apply`,
      {
        method: 'POST',
        body: JSON.stringify(options ?? {})
      }
    ),
  rollbackAgentConfig: (nodeIndex: number, agent: AgentKind) =>
    request<{ node: NodeInspection }>(`/api/nodes/${nodeIndex}/agents/${agent}/rollback`, {
      method: 'POST',
      body: JSON.stringify({})
    }),
  setAgentModel: (nodeIndex: number, agent: AgentKind, model: string, effort?: string) =>
    request<{ node: NodeInspection }>(`/api/nodes/${nodeIndex}/agents/${agent}/model`, {
      method: 'POST',
      body: JSON.stringify({ model, effort })
    }),
  installAgentCli: (nodeIndex: number, agent: AgentKind) =>
    request<{ installed: { installedPath: string; version: string }; node: NodeInspection }>(
      `/api/nodes/${nodeIndex}/agents/${agent}/install`,
      {
        method: 'POST',
        body: JSON.stringify({})
      }
    ),

  listGatewayKeys: () => request<{ keys: GatewayKeyInfo[] }>('/api/gateway-keys'),
  createGatewayKey: (name: string) =>
    request<{ created: { id: string; name: string; secret: string }; keys: GatewayKeyInfo[] }>(
      '/api/gateway-keys',
      {
        method: 'POST',
        body: JSON.stringify({ name })
      }
    ),
  updateGatewayKeyModels: (keyId: string, models: string[]) =>
    request<{ keys: GatewayKeyInfo[] }>(`/api/gateway-keys/${encodeURIComponent(keyId)}/models`, {
      method: 'PUT',
      body: JSON.stringify({ models })
    }),
  updateGatewayKeyLimit: (
    keyId: string,
    period: 'off' | 'day' | 'week' | 'month',
    tokens?: number,
    cost?: number
  ) =>
    request<{ keys: GatewayKeyInfo[] }>(`/api/gateway-keys/${encodeURIComponent(keyId)}/limit`, {
      method: 'PUT',
      body: JSON.stringify({ period, tokens, cost })
    }),
  revokeGatewayKey: (keyId: string) =>
    request<{ keys: GatewayKeyInfo[] }>(`/api/gateway-keys/${encodeURIComponent(keyId)}`, {
      method: 'DELETE'
    }),

  listVendors: (discover = false) =>
    request<{ vendors: Vendor[]; routes: RoutingStrategy[] }>(
      `/api/vendors${discover ? '?discover=1' : ''}`
    ),
  listPresets: () => request<{ presets: PresetVendor[] }>('/api/vendors/presets'),
  previewUpstreamModels: (payload: { protocol: VendorProtocol; endpoint: string; secret: string }) =>
    request<UpstreamPreviewResult>('/api/vendors/preview', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  addVendor: (payload: {
    mode: 'preset' | 'custom'
    preset?: string
    name?: string
    protocol?: VendorProtocol
    endpoint?: string
    secret: string
    models?: string[]
  }) =>
    request<{ vendors: Vendor[]; routes: RoutingStrategy[] }>('/api/vendors', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  updateVendorModels: (id: string, models: string[]) =>
    request<{ vendors: Vendor[]; routes: RoutingStrategy[] }>(
      `/api/vendors/${encodeURIComponent(id)}/models`,
      {
        method: 'PUT',
        body: JSON.stringify({ models })
      }
    ),
  rotateVendorKey: (id: string, secret: string) =>
    request<{ vendors: Vendor[]; routes: RoutingStrategy[] }>(
      `/api/vendors/${encodeURIComponent(id)}/key`,
      {
        method: 'PUT',
        body: JSON.stringify({ secret })
      }
    ),
  setVendorRouting: (id: string, routing: string, previous: string) =>
    request<{ vendors: Vendor[]; routes: RoutingStrategy[] }>(
      `/api/vendors/${encodeURIComponent(id)}/routing`,
      {
        method: 'PUT',
        body: JSON.stringify({ routing, previous })
      }
    ),
  refreshVendor: (id: string) =>
    request<{ vendors: Vendor[]; routes: RoutingStrategy[] }>(
      `/api/vendors/${encodeURIComponent(id)}/refresh`,
      { method: 'POST', body: JSON.stringify({}) }
    ),
  testVendor: (id: string, model?: string) =>
    request<ProviderTestResult>(`/api/vendors/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      body: JSON.stringify({ model })
    }),
  deleteVendor: (id: string) =>
    request<{ vendors: Vendor[]; routes: RoutingStrategy[] }>(
      `/api/vendors/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  listGroups: () => request<{ groups: RoutingGroup[]; routes: RoutingStrategy[] }>('/api/groups'),
  saveGroup: (payload: { name: string; models: string[]; routing: string; note?: string }) =>
    request<{ groups: RoutingGroup[]; routes: RoutingStrategy[] }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deleteGroup: (id: string) =>
    request<{ groups: RoutingGroup[]; routes: RoutingStrategy[] }>(
      `/api/groups/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  getSettings: () => request<SettingsResponse>('/api/settings'),
  updateSetting: (key: string, value: string | null, previous: string) =>
    request<{ field: SettingField }>(`/api/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value, previous })
    }),

  getTelemetry: (windowHours: 24 | 72 | 168 = 24) =>
    request<TelemetrySummary>(`/api/telemetry?window=${windowHours}`)
}

export async function streamOnboardNode(
  payload: OnboardPayload,
  onEvent: (event: SseEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch('/api/nodes/onboard', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream'
    },
    body: JSON.stringify(payload),
    signal
  })
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    throw new Error(text || `Onboarding stream failed (${res.status})`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop() ?? ''
    for (const part of parts) {
      const lines = part.split(/\r?\n/)
      for (const line of lines) {
        if (line.startsWith('data:')) {
          const raw = line.slice(5).trim()
          if (!raw) continue
          try {
            const parsed = JSON.parse(raw) as SseEvent
            onEvent(parsed)
          } catch {
            // ignore malformed chunks
          }
        }
      }
    }
  }
}
