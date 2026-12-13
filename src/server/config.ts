import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { FleetConfig, InventoryResponse, NodeConfig } from '../shared/contracts.js'

export const configPath =
  process.env.FLEET_CONFIG || join(homedir(), '.magpie-fleet', 'config.json')

const executablePattern = /^(?:\/[\w.+-]+)+$|^[\w][\w.-]*$/
const hostPattern = /^(?:\w[\w.-]*@)?[\w][\w.-]*$/
const identifierPattern = /^\w[\w.-]*$/
const gatewayPattern = /^[\w.-]+:\d{1,5}$/

export function valid(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

export function validateNode(node: NodeConfig): void {
  if (
    !valid(node.host, hostPattern) ||
    !valid(node.cli, executablePattern) ||
    (node.magpie !== undefined && !valid(node.magpie, executablePattern)) ||
    (node.user !== undefined && !valid(node.user, identifierPattern)) ||
    (node.alias !== undefined && !valid(node.alias, identifierPattern)) ||
    (node.gatewayKeyId !== undefined && !valid(node.gatewayKeyId, /^[\w-]{1,64}$/)) ||
    (node.gatewayKeyName !== undefined && !valid(node.gatewayKeyName, /^[\w.-]{1,64}$/)) ||
    typeof node.name !== 'string' ||
    !node.name.trim() ||
    typeof node.region !== 'string' ||
    !node.region.trim()
  ) {
    throw new Error('Invalid node config')
  }
}

export function validateFleetConfig(raw: unknown): FleetConfig {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid fleet config')
  const candidate = raw as Partial<FleetConfig>
  const https = candidate.https ?? false
  if (!Array.isArray(candidate.nodes) || !valid(candidate.gateway, gatewayPattern) || typeof https !== 'boolean') {
    throw new Error('Invalid fleet config')
  }
  for (const node of candidate.nodes) validateNode(node)
  const hubs = candidate.nodes.filter((node) => Boolean(node.magpie))
  if (hubs.length !== 1) throw new Error('Set magpie on exactly one node')
  return {
    gateway: candidate.gateway,
    https,
    nodes: candidate.nodes.map((node) => ({ ...node }))
  }
}

type RuntimeState = {
  configured: boolean
  config: FleetConfig
  configText: string
  revision: string
}

function loadInitialState(): RuntimeState {
  if (!existsSync(configPath)) {
    return {
      configured: false,
      config: { gateway: '', https: false, nodes: [] },
      configText: '',
      revision: randomUUID()
    }
  }
  const rawText = readFileSync(configPath, 'utf8')
  const parsed = validateFleetConfig(JSON.parse(rawText.replace(/^\uFEFF/, '')))
  return {
    configured: true,
    config: parsed,
    configText: rawText,
    revision: randomUUID()
  }
}

let state: RuntimeState = loadInitialState()

function writeConfigAtomically(nextConfig: FleetConfig): void {
  mkdirSync(dirname(configPath), { recursive: true })
  const text = JSON.stringify(nextConfig, null, 2) + '\n'
  const tempFile = `${configPath}.${randomUUID()}.tmp`
  try {
    writeFileSync(tempFile, text, { flag: 'wx', mode: 0o600 })
    renameSync(tempFile, configPath)
  } finally {
    rmSync(tempFile, { force: true })
  }
  state = {
    configured: true,
    config: nextConfig,
    configText: text,
    revision: randomUUID()
  }
}

export function isConfigured(): boolean {
  return state.configured
}

export function getRevision(): string {
  return state.revision
}

export function getNodes(): NodeConfig[] {
  return state.config.nodes
}

export function getHub(): NodeConfig {
  const hub = state.config.nodes.find((node) => Boolean(node.magpie))
  if (!hub) throw new Error('Fleet is not configured')
  return hub
}

export function getGateway(): string {
  return state.config.gateway
}

export function isHttps(): boolean {
  return Boolean(state.config.https)
}

export function getGatewayUrl(): string {
  return `${isHttps() ? 'https' : 'http'}://${getGateway()}`
}

export function getMagpieCmd(): string {
  const hub = getHub()
  return `MAGPIE_ADDR=${getGateway()} ${hub.magpie}`
}

export function getInventory(): InventoryResponse {
  return {
    configured: state.configured,
    revision: state.revision,
    gateway: state.config.gateway,
    https: Boolean(state.config.https),
    configPath,
    nodes: state.config.nodes.map((node, index) => ({
      ...node,
      index,
      hub: Boolean(node.magpie),
      address: node.host.split('@').at(-1) ?? node.host
    }))
  }
}

export function initializeFleetConfig(input: FleetConfig): InventoryResponse {
  const validated = validateFleetConfig(input)
  writeConfigAtomically(validated)
  return getInventory()
}

export type NodeChange = {
  revision: string
  index: number
  action: 'add' | 'edit' | 'delete'
  node?: NodeConfig
}

export function changeNode(
  change: NodeChange,
  onHubChange: () => void
): { status: number; removedNode?: NodeConfig } {
  if (!state.configured) return { status: 400 }
  const { index, action, node } = change
  if (change.revision !== state.revision || readFileSync(configPath, 'utf8') !== state.configText) {
    return { status: 409 }
  }
  if (!Number.isInteger(index) || (action !== 'add' && !state.config.nodes[index])) {
    return { status: 400 }
  }
  const next = state.config.nodes.map((item) => ({ ...item }))
  const existing = next[index]
  let removedNode: NodeConfig | undefined

  if (action === 'delete') {
    if (existing.magpie) return { status: 403 }
    removedNode = existing
    next.splice(index, 1)
  } else if (action === 'add' || action === 'edit') {
    if (
      !node ||
      ![node.name, node.host, node.cli, node.region].every(
        (value) => typeof value === 'string' && value.trim().length > 0
      )
    ) {
      return { status: 400 }
    }
    const updated: NodeConfig = {
      ...(action === 'edit' ? existing : {}),
      name: node.name.trim(),
      region: node.region.trim(),
      host: node.host.trim(),
      cli: node.cli.trim(),
      alias: node.alias?.trim() || undefined,
      user: node.user?.trim() || undefined,
      gatewayKeyId: node.gatewayKeyId?.trim() || (action === 'edit' ? existing.gatewayKeyId : undefined),
      gatewayKeyName: node.gatewayKeyName?.trim() || (action === 'edit' ? existing.gatewayKeyName : undefined)
    }
    try {
      validateNode(updated)
    } catch {
      return { status: 400 }
    }
    if (
      next.some(
        (item, position) =>
          (action === 'add' || position !== index) &&
          (item.host === updated.host || item.name === updated.name)
      )
    ) {
      return { status: 422 }
    }
    if (action === 'add') next.push(updated)
    else next[index] = updated
  } else {
    return { status: 400 }
  }

  const editedHub = action === 'edit' && Boolean(existing?.magpie)
  writeConfigAtomically({ ...state.config, nodes: next })
  if (editedHub) onHubChange()
  return { status: 200, removedNode }
}

export function appendOnboardedNode(node: NodeConfig): number {
  validateNode(node)
  const next = state.config.nodes.map((item) => ({ ...item }))
  const existingIndex = next.findIndex((item) => item.host === node.host || item.name === node.name)
  if (existingIndex >= 0) {
    next[existingIndex] = { ...next[existingIndex], ...node }
    writeConfigAtomically({ ...state.config, nodes: next })
    return existingIndex
  }
  next.push(node)
  writeConfigAtomically({ ...state.config, nodes: next })
  return next.length - 1
}

export function attachNodeGatewayKey(index: number, gatewayKeyId: string, gatewayKeyName: string): void {
  const next = state.config.nodes.map((item) => ({ ...item }))
  if (!next[index]) return
  next[index].gatewayKeyId = gatewayKeyId
  next[index].gatewayKeyName = gatewayKeyName
  writeConfigAtomically({ ...state.config, nodes: next })
}
