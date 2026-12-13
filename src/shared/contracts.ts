export type AgentKind = 'codex' | 'claude' | 'opencode'

export type VendorProtocol = 'url' | 'responses' | 'anthropic' | 'gemini'

export type RoutingStrategy =
  | 'smart'
  | 'order'
  | 'rotate'
  | 'usage'
  | 'pace'
  | 'weight'
  | 'free'
  | 'fast'
  | 'drain'

export type NodeConfig = {
  name: string
  region: string
  host: string
  cli: string
  alias?: string
  user?: string
  magpie?: string
  gatewayKeyId?: string
  gatewayKeyName?: string
}

export type FleetConfig = {
  gateway: string
  https?: boolean
  nodes: NodeConfig[]
}

export type InventoryNode = NodeConfig & {
  index: number
  hub: boolean
  address: string
}

export type InventoryResponse = {
  configured: boolean
  revision: string
  gateway: string
  https: boolean
  configPath: string
  nodes: InventoryNode[]
}

export type DetectedCli = {
  id: string
  label: string
  installed: boolean
  path?: string
  version?: string
  managed: boolean
}

export type AgentState = {
  agent: AgentKind
  label: string
  installed: boolean
  path?: string
  version?: string
  configured: boolean
  gatewayMatch: boolean
  drift: boolean
  driftReasons: string[]
  model?: string
  effort?: string
  modelsCount?: number
  models?: string[]
  catalogLatencyMs?: number
  hasBackup: boolean
  configPath: string
  error?: string
}

export type NodeInspection = {
  index: number
  name: string
  region: string
  host: string
  address: string
  cli: string
  alias?: string
  user?: string
  hub: boolean
  gatewayKeyId?: string
  gatewayKeyName?: string
  reachable: boolean
  os?: string
  arch?: string
  version?: string
  model?: string
  latency?: number
  models?: string[]
  agents: AgentState[]
  extraClis: DetectedCli[]
  error?: string
  checkedAt: string
}

export type HubStatus = {
  name: string
  address: string
  gatewayUrl: string
  version: string
  latestVersion?: string
  updateAvailable: boolean
  pid?: number
  started?: string
  active: boolean
  serves?: string
  supportsAgentConfig: boolean
}

export type GatewayKeyInfo = {
  id: string
  name: string
  state: string
  maskedKey: string
  limit: string
  models: string
  accounts: string
  access: string
}

export type Vendor = {
  id: string
  name: string
  host: string
  endpoint: string
  protocol: VendorProtocol
  models: string[]
  upstream?: string[] | null
  delisted?: string[]
  routing: string
  keyMask?: string
  extraKeysCount?: number
}

export type PresetVendor = {
  id: string
  name: string
  category: 'vendor' | 'partner'
}

export type UpstreamPreviewResult = {
  ok: boolean
  models: string[]
  latencyMs: number
  error?: string
}

export type ProviderTestResult = {
  ok: boolean
  model?: string
  latencyMs: number
  output: string
}

export type RoutingGroup = {
  id: string
  name: string
  note?: string
  routing: string
  models: string[]
  source: 'custom' | 'found'
}

export type ConfigFileDiff = {
  path: string
  exists: boolean
  before: string
  after: string
  changed: boolean
}

export type AgentConfigDiff = {
  agent: AgentKind
  model: string
  files: ConfigFileDiff[]
  notes: string[]
}

export type SettingField = {
  key: string
  group: 'privacy' | 'routing' | 'media' | 'telemetry'
  type: 'enum' | 'number'
  value: string
  defaultValue: string
  choices?: string[]
}

export type SettingsResponse = {
  hub: string
  fields: SettingField[]
}

export type QuotaWindow = {
  name?: string
  used?: number
  limit?: number
  pct?: number
  resetAt?: string
}

export type QuotaInfo = {
  provider: string
  name: string
  kind: string
  balance?: string
  readAt?: string
  lastServedAt?: string
  windows: QuotaWindow[]
}

export type UsageRecord = {
  t: string
  agent: string
  provider: string
  model: string
  callerKeyName: string
  status: number
  ms: number
  ttftMs: number
  inTokens: number
  outTokens: number
  cacheRead: number
  cacheWrite: number
  effort?: string
  stop?: string
}

export type NodeTelemetry = {
  name: string
  requests: number
  errors: number
  inTokens: number
  outTokens: number
  cacheRead: number
  cacheHitRate: number
  ttftP50: number
  ttftP95: number
}

export type TelemetrySummary = {
  windowHours: number
  totalRequests: number
  successRate: number
  errorCount: number
  totalInTokens: number
  totalOutTokens: number
  totalCacheRead: number
  cacheHitRate: number
  ttftP50: number
  ttftP95: number
  hourly: Array<{ hour: string; requests: number; errors: number; tokens: number }>
  byNode: NodeTelemetry[]
  byAgent: Array<{ agent: string; requests: number; tokens: number; errors: number }>
  byModel: Array<{ model: string; requests: number; tokens: number; errors: number; ttftP50: number }>
  recentErrors: UsageRecord[]
  recentLogs: UsageRecord[]
  quotas: QuotaInfo[]
}

export type SseEvent = {
  step: string
  status: 'running' | 'done' | 'error' | 'info'
  message: string
  detail?: string
  durationMs?: number
  payload?: unknown
}

export type OnboardPayload = {
  name: string
  region: string
  host: string
  alias?: string
  user?: string
  cli?: string
  agents: AgentKind[]
  installMissing: boolean
  keyMode: 'env' | 'inline'
  defaultModel?: string
  verifyModelCall: boolean
}
