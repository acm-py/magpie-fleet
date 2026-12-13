import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  Settings2,
  Shield,
  Sparkles,
  Terminal,
  Trash2,
  XCircle
} from 'lucide-react'
import type {
  AgentConfigDiff,
  AgentKind,
  AgentState,
  GatewayKeyInfo,
  InventoryResponse,
  NodeConfig,
  NodeInspection,
  SseEvent
} from '../../shared/contracts.js'
import { api, streamOnboardNode } from '../api.ts'
import { DiffViewer } from '../components/DiffViewer.tsx'
import { ConfirmDialog, Modal } from '../components/Modal.tsx'
import { useToast } from '../components/Toast.tsx'
import { formatMs } from '../format.ts'
import { useI18n } from '../i18n.tsx'

type NodesPageProps = {
  nodes: NodeInspection[]
  inventory: InventoryResponse | null
  hubModels: string[]
  selectedNodeIndex: number
  onSelectNode: (index: number) => void
  onNodeUpdated: (node: NodeInspection) => void
  onReloadAll: () => Promise<void>
  loading: boolean
  onboardSignal: number
}

type SubTab = 'agents' | 'keys' | 'config'

function describeDriftReason(code: string, locale: 'zh' | 'en'): string {
  const zhMap: Record<string, string> = {
    base_url_mismatch: '当前接口地址未指向中心 Magpie 网关',
    catalog_url_mismatch: '模型目录 URL 与中心网关不一致',
    codex_below_0_166: 'Codex 版本低于 0.166.0，建议升级',
    default_model_missing: '当前默认模型不在中心网关已启用列表中',
    catalog_unreachable: '节点无法从中心网关拉取模型目录',
    missing_gateway_key: '未在配置或环境变量中找到网关密钥',
    catalog_outdated: '本地模型清单落后于中心网关，可一键同步更新'
  }
  const enMap: Record<string, string> = {
    base_url_mismatch: 'Base URL does not point to the center Magpie gateway',
    catalog_url_mismatch: 'Model catalog URL does not match the center gateway',
    codex_below_0_166: 'Codex CLI is below 0.166.0',
    default_model_missing: 'Default model is absent from the hub enabled list',
    catalog_unreachable: 'Node failed to fetch the model catalog from hub',
    missing_gateway_key: 'No gateway key found in config or environment',
    catalog_outdated: 'Local model list is behind the center gateway catalog'
  }
  return (locale === 'zh' ? zhMap[code] : enMap[code]) || code
}

export function NodesPage({
  nodes,
  inventory,
  hubModels,
  selectedNodeIndex,
  onSelectNode,
  onNodeUpdated,
  onReloadAll,
  loading,
  onboardSignal
}: NodesPageProps) {
  const { t, locale } = useI18n()
  const toast = useToast()

  const [subTab, setSubTab] = useState<SubTab>('agents')
  const [inspectingSingle, setInspectingSingle] = useState(false)
  const [onboardOpen, setOnboardOpen] = useState(false)
  const [registerOpen, setRegisterOpen] = useState(false)

  const [diffTarget, setDiffTarget] = useState<{ nodeIndex: number; agent: AgentState } | null>(null)
  const [rollbackTarget, setRollbackTarget] = useState<{ nodeIndex: number; agent: AgentState } | null>(null)
  const [rollingBack, setRollingBack] = useState(false)
  const [installingKey, setInstallingKey] = useState<string | null>(null)
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({})
  const [switchingModelKey, setSwitchingModelKey] = useState<string | null>(null)

  const [keys, setKeys] = useState<GatewayKeyInfo[]>([])
  const [loadingKeys, setLoadingKeys] = useState(false)

  useEffect(() => {
    if (onboardSignal > 0) setOnboardOpen(true)
  }, [onboardSignal])

  const activeNode = useMemo(() => {
    return nodes.find((n) => n.index === selectedNodeIndex) ?? nodes[0] ?? null
  }, [nodes, selectedNodeIndex])

  const loadKeys = async () => {
    setLoadingKeys(true)
    try {
      const res = await api.listGatewayKeys()
      setKeys(res.keys)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load gateway keys')
    } finally {
      setLoadingKeys(false)
    }
  }

  useEffect(() => {
    if (subTab === 'keys') {
      void loadKeys()
    }
  }, [subTab])

  const handleInspectSingle = async () => {
    if (!activeNode) return
    setInspectingSingle(true)
    try {
      const updated = await api.getNode(activeNode.index)
      onNodeUpdated(updated)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to inspect node')
    } finally {
      setInspectingSingle(false)
    }
  }

  const handleSwitchModel = async (nodeIndex: number, agent: AgentState) => {
    const draftKey = `${nodeIndex}:${agent.agent}`
    const chosen = modelDrafts[draftKey] || agent.model || hubModels[0]
    if (!chosen) return
    setSwitchingModelKey(draftKey)
    try {
      const res = await api.setAgentModel(nodeIndex, agent.agent, chosen)
      onNodeUpdated(res.node)
      toast.success(
        locale === 'zh'
          ? `${agent.label} 默认模型已切换为 ${chosen}`
          : `${agent.label} default model set to ${chosen}`
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to switch model')
    } finally {
      setSwitchingModelKey(null)
    }
  }

  const handleInstallCli = async (nodeIndex: number, agent: AgentState) => {
    const key = `${nodeIndex}:${agent.agent}`
    setInstallingKey(key)
    try {
      const res = await api.installAgentCli(nodeIndex, agent.agent)
      onNodeUpdated(res.node)
      toast.success(
        `${agent.label} ${res.installed.version || 'installed'} (${res.installed.installedPath})`
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Failed to install ${agent.label}`)
    } finally {
      setInstallingKey(null)
    }
  }

  const handleConfirmRollback = async () => {
    if (!rollbackTarget) return
    setRollingBack(true)
    try {
      const res = await api.rollbackAgentConfig(rollbackTarget.nodeIndex, rollbackTarget.agent.agent)
      onNodeUpdated(res.node)
      setRollbackTarget(null)
      toast.success(
        locale === 'zh'
          ? `${rollbackTarget.agent.label} 配置已回滚到最近备份`
          : `${rollbackTarget.agent.label} rolled back to latest backup`
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Rollback failed')
    } finally {
      setRollingBack(false)
    }
  }

  return (
    <div className="h-full flex flex-col lg:flex-row gap-4 min-h-0">
      <div className="w-full lg:w-[290px] shrink-0 surface-card flex flex-col overflow-hidden">
        <div className="p-3 border-b space-y-2" style={{ borderColor: 'var(--border)' }}>
          <button
            type="button"
            onClick={() => setOnboardOpen(true)}
            className="w-full btn btn-primary justify-center"
          >
            <Sparkles className="w-4 h-4" />
            <span>{t('nodes.onboard')}</span>
          </button>
          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            className="w-full btn btn-secondary btn-sm justify-center"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('nodes.register')}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {loading && nodes.length === 0 ? (
            <div className="p-2 space-y-2">
              <div className="skeleton h-16 w-full" />
              <div className="skeleton h-16 w-full" />
              <div className="skeleton h-16 w-full" />
            </div>
          ) : (
            nodes.map((node) => {
              const selected = activeNode?.index === node.index
              const hasDrift = node.agents.some((a) => a.drift)
              return (
                <button
                  key={node.index}
                  type="button"
                  onClick={() => onSelectNode(node.index)}
                  className="w-full text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-2"
                  style={{
                    backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
                    borderColor: selected ? 'var(--accent)' : 'transparent'
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: node.reachable ? 'var(--success)' : 'var(--danger)'
                        }}
                      />
                      <span className="text-[13.5px] font-semibold truncate">{node.name}</span>
                    </div>
                    {node.hub ? (
                      <span className="badge badge-accent">{t('common.hub')}</span>
                    ) : hasDrift ? (
                      <span className="badge badge-warning">{t('common.drift')}</span>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                    <span className="truncate">{node.region} · {node.address}</span>
                    <span className="shrink-0">{formatMs(node.latency)}</span>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {node.agents
                      .filter((a) => a.installed)
                      .map((a) => (
                        <span
                          key={a.agent}
                          className={`badge ${
                            a.drift
                              ? 'badge-warning'
                              : a.configured
                                ? 'badge-success'
                                : 'badge-neutral'
                          }`}
                        >
                          {a.label}
                        </span>
                      ))}
                  </div>
                </button>
              )
            })
          )}
        </div>
      </div>

      <div className="flex-1 min-w-0 surface-card flex flex-col overflow-hidden">
        {!activeNode ? (
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-3">
            <Server className="w-8 h-8" style={{ color: 'var(--text-muted)' }} />
            <div className="text-[14px] font-medium">{t('common.empty')}</div>
          </div>
        ) : (
          <>
            <div className="p-4 sm:p-5 border-b space-y-3" style={{ borderColor: 'var(--border)' }}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{
                        backgroundColor: activeNode.reachable ? 'var(--success)' : 'var(--danger)'
                      }}
                    />
                    <h2 className="text-[16px] font-semibold m-0">{activeNode.name}</h2>
                    <span className="badge badge-neutral">{activeNode.region}</span>
                    {activeNode.hub && <span className="badge badge-accent">{t('common.hub')}</span>}
                    {activeNode.os && (
                      <span className="badge badge-neutral font-mono-num">
                        {activeNode.os}/{activeNode.arch}
                      </span>
                    )}
                  </div>
                  <div className="text-[12px] font-mono-num mt-1" style={{ color: 'var(--text-muted)' }}>
                    {activeNode.host}
                    {activeNode.user ? ` (run-as ${activeNode.user})` : ''}
                    {activeNode.gatewayKeyName ? ` · key: ${activeNode.gatewayKeyName}` : ''}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleInspectSingle}
                  disabled={inspectingSingle}
                  className="btn btn-secondary btn-sm"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${inspectingSingle ? 'animate-spin' : ''}`} />
                  <span>{t('common.refresh')}</span>
                </button>
              </div>

              {activeNode.error && (
                <div
                  className="rounded-xl border px-3 py-2 text-[12px] flex items-center gap-2"
                  style={{
                    borderColor: 'var(--danger)',
                    backgroundColor: 'var(--danger-soft)',
                    color: 'var(--danger)'
                  }}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="font-mono-num break-all">{activeNode.error}</span>
                </div>
              )}

              <div className="flex items-center gap-1 pt-1">
                {(
                  [
                    ['agents', Terminal, t('nodes.tab.agents')],
                    ['keys', KeyRound, t('nodes.tab.keys')],
                    ['config', Settings2, t('nodes.tab.config')]
                  ] as const
                ).map(([key, Icon, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSubTab(key)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor: subTab === key ? 'var(--bg-active)' : 'transparent',
                      color: subTab === key ? 'var(--accent)' : 'var(--text-secondary)'
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              {subTab === 'agents' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3.5">
                    {activeNode.agents.map((agent) => {
                      const draftKey = `${activeNode.index}:${agent.agent}`
                      const selectedModel = modelDrafts[draftKey] ?? agent.model ?? hubModels[0] ?? ''
                      const modelOptions = Array.from(
                        new Set([...(agent.model ? [agent.model] : []), ...hubModels])
                      )
                      const isInstalling = installingKey === draftKey
                      const isSwitching = switchingModelKey === draftKey

                      return (
                        <div key={agent.agent} className="subtle-card p-4 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[14.5px] font-semibold">{agent.label}</span>
                                {!agent.installed ? (
                                  <span className="badge badge-neutral">{t('common.notInstalled')}</span>
                                ) : agent.drift ? (
                                  <span className="badge badge-warning">{t('common.drift')}</span>
                                ) : agent.configured ? (
                                  <span className="badge badge-success">{t('common.synced')}</span>
                                ) : (
                                  <span className="badge badge-neutral">{t('common.unconfigured')}</span>
                                )}
                                {agent.version && (
                                  <span className="text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                                    {agent.version}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11.5px] font-mono-num mt-1 break-all" style={{ color: 'var(--text-muted)' }}>
                                {agent.path || t('common.notInstalled')} · {t('nodes.agent.configFile')}{' '}
                                {agent.configPath}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={!activeNode.reachable}
                                onClick={() => setDiffTarget({ nodeIndex: activeNode.index, agent })}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>
                                  {agent.configured
                                    ? t('nodes.agent.previewSync')
                                    : t('nodes.agent.syncNow')}
                                </span>
                              </button>

                              {agent.hasBackup && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setRollbackTarget({ nodeIndex: activeNode.index, agent })}
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>{t('nodes.agent.rollback')}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={isInstalling || !activeNode.reachable}
                                onClick={() => handleInstallCli(activeNode.index, agent)}
                              >
                                {isInstalling ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {isInstalling ? t('nodes.agent.installing') : t('nodes.agent.install')}
                                </span>
                              </button>
                            </div>
                          </div>

                          {agent.drift && agent.driftReasons.length > 0 && (
                            <div
                              className="rounded-lg border px-3 py-2 text-[12px] space-y-1"
                              style={{
                                borderColor: 'var(--warning)',
                                backgroundColor: 'var(--warning-soft)',
                                color: 'var(--warning)'
                              }}
                            >
                              <div className="font-medium flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>{t('nodes.agent.driftReasons')}</span>
                              </div>
                              <ul className="m-0 pl-4 space-y-0.5 font-mono-num text-[11.5px]">
                                {agent.driftReasons.map((reason, i) => (
                                  <li key={i}>{describeDriftReason(reason, locale)}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {agent.configured && (
                            <div
                              className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t"
                              style={{ borderColor: 'var(--border)' }}
                            >
                              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                                <span style={{ color: 'var(--text-muted)' }}>{t('nodes.agent.model')}</span>
                                <select
                                  className="field-input w-auto min-w-[210px] py-1 text-[12px] font-mono-num"
                                  value={selectedModel}
                                  onChange={(e) =>
                                    setModelDrafts((prev) => ({
                                      ...prev,
                                      [draftKey]: e.target.value
                                    }))
                                  }
                                >
                                  {modelOptions.map((m) => (
                                    <option key={m} value={m}>
                                      {m}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={isSwitching || !selectedModel || selectedModel === agent.model}
                                  onClick={() => handleSwitchModel(activeNode.index, agent)}
                                >
                                  {isSwitching ? t('common.saving') : t('nodes.agent.applyModel')}
                                </button>
                              </div>

                              <div className="flex items-center gap-3 text-[11.5px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                                {agent.modelsCount !== undefined && (
                                  <span>{agent.modelsCount} models</span>
                                )}
                                {agent.catalogLatencyMs !== undefined && (
                                  <span>
                                    {t('nodes.agent.catalogLatency')} {formatMs(agent.catalogLatencyMs)}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  <div className="subtle-card p-4 space-y-2.5">
                    <div className="text-[12.5px] font-semibold">{t('nodes.extraClis')}</div>
                    <div className="flex flex-wrap gap-2">
                      {activeNode.extraClis.map((cli) => (
                        <div
                          key={cli.id}
                          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[12px]"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: cli.installed ? 'var(--border-strong)' : 'var(--border)',
                            opacity: cli.installed ? 1 : 0.55
                          }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{
                              backgroundColor: cli.installed ? 'var(--success)' : 'var(--text-muted)'
                            }}
                          />
                          <span className="font-medium">{cli.label}</span>
                          {cli.version && (
                            <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {cli.version}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {subTab === 'keys' && (
                <GatewayKeysPanel
                  keys={keys}
                  loading={loadingKeys}
                  hubModels={hubModels}
                  highlightKeyName={activeNode.gatewayKeyName}
                  onKeysUpdated={setKeys}
                  onRefresh={loadKeys}
                />
              )}

              {subTab === 'config' && inventory && (
                <NodeConfigPanel
                  node={activeNode}
                  revision={inventory.revision}
                  onUpdated={async () => {
                    await onReloadAll()
                  }}
                  onDeleted={async () => {
                    onSelectNode(0)
                    await onReloadAll()
                  }}
                />
              )}
            </div>
          </>
        )}
      </div>

      {diffTarget && (
        <AgentDiffModal
          nodeIndex={diffTarget.nodeIndex}
          agent={diffTarget.agent}
          hubModels={hubModels}
          onClose={() => setDiffTarget(null)}
          onApplied={(updated) => {
            onNodeUpdated(updated)
            setDiffTarget(null)
          }}
        />
      )}

      <ConfirmDialog
        open={rollbackTarget !== null}
        onClose={() => setRollbackTarget(null)}
        onConfirm={handleConfirmRollback}
        title={t('nodes.agent.rollback')}
        description={
          rollbackTarget
            ? locale === 'zh'
              ? `将远端 ${rollbackTarget.agent.configPath} 恢复至最近一次自动备份？`
              : `Restore remote ${rollbackTarget.agent.configPath} from the latest timestamped backup?`
            : ''
        }
        confirmLabel={t('nodes.agent.rollback')}
        cancelLabel={t('common.cancel')}
        busy={rollingBack}
      />

      <OnboardModal
        open={onboardOpen}
        onClose={() => setOnboardOpen(false)}
        hubModels={hubModels}
        onCompleted={async (newIndex) => {
          setOnboardOpen(false)
          await onReloadAll()
          if (newIndex !== undefined) onSelectNode(newIndex)
        }}
      />

      {inventory && (
        <RegisterNodeModal
          open={registerOpen}
          revision={inventory.revision}
          onClose={() => setRegisterOpen(false)}
          onAdded={async () => {
            setRegisterOpen(false)
            await onReloadAll()
          }}
        />
      )}
    </div>
  )
}

function AgentDiffModal({
  nodeIndex,
  agent,
  hubModels,
  onClose,
  onApplied
}: {
  nodeIndex: number
  agent: AgentState
  hubModels: string[]
  onClose: () => void
  onApplied: (node: NodeInspection) => void
}) {
  const { t, locale } = useI18n()
  const toast = useToast()

  const [keyMode, setKeyMode] = useState<'inline' | 'env'>('inline')
  const [model, setModel] = useState(agent.model || hubModels[0] || '')
  const [diff, setDiff] = useState<AgentConfigDiff | null>(null)
  const [loading, setLoading] = useState(true)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadPreview = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.previewAgentConfig(nodeIndex, agent.agent, {
        model: model || undefined,
        keyMode
      })
      setDiff(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadPreview()
  }, [keyMode, model])

  const handleApply = async () => {
    setApplying(true)
    try {
      const res = await api.applyAgentConfig(nodeIndex, agent.agent, {
        model: model || undefined,
        keyMode
      })
      toast.success(
        locale === 'zh'
          ? `${agent.label} 配置已备份并推送生效`
          : `${agent.label} backed up and applied`
      )
      onApplied(res.node)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Apply failed')
    } finally {
      setApplying(false)
    }
  }

  const modelOptions = Array.from(new Set([...(agent.model ? [agent.model] : []), ...hubModels]))

  return (
    <Modal
      open
      onClose={applying ? () => undefined : onClose}
      title={`${t('nodes.diff.title')} · ${agent.label}`}
      subtitle={t('nodes.diff.backupNote')}
      widthClass="max-w-3xl"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={applying}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleApply}
            disabled={applying || loading || Boolean(error)}
          >
            {applying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
            <span>{applying ? t('common.saving') : t('nodes.diff.apply')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.diff.model')}
            </label>
            <select
              className="field-input font-mono-num text-[12.5px]"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              {modelOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.diff.keyMode')}
            </label>
            <select
              className="field-input text-[12.5px]"
              value={keyMode}
              onChange={(e) => setKeyMode(e.target.value as 'inline' | 'env')}
            >
              <option value="inline">{t('nodes.diff.inline')}</option>
              <option value="env">{t('nodes.diff.env')}</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2">
            <div className="skeleton h-10 w-full" />
            <div className="skeleton h-48 w-full" />
          </div>
        ) : error ? (
          <div
            className="rounded-xl border p-3.5 text-[12.5px]"
            style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            {error}
          </div>
        ) : diff ? (
          <div className="space-y-3">
            {diff.notes.length > 0 && (
              <div className="subtle-card px-3.5 py-2.5 text-[12px] space-y-1" style={{ color: 'var(--text-secondary)' }}>
                {diff.notes.map((note, idx) => (
                  <div key={idx}>• {note}</div>
                ))}
              </div>
            )}
            {diff.files.map((file) => (
              <DiffViewer key={file.path} file={file} />
            ))}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}

function GatewayKeysPanel({
  keys,
  loading,
  hubModels,
  highlightKeyName,
  onKeysUpdated,
  onRefresh
}: {
  keys: GatewayKeyInfo[]
  loading: boolean
  hubModels: string[]
  highlightKeyName?: string
  onKeysUpdated: (keys: GatewayKeyInfo[]) => void
  onRefresh: () => void
}) {
  const { t, locale } = useI18n()
  const toast = useToast()

  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [createdSecret, setCreatedSecret] = useState<{ name: string; secret: string } | null>(null)
  const [copied, setCopied] = useState(false)

  const [modelsKey, setModelsKey] = useState<GatewayKeyInfo | null>(null)
  const [allowAll, setAllowAll] = useState(true)
  const [pickedModels, setPickedModels] = useState<string[]>([])
  const [savingModels, setSavingModels] = useState(false)

  const [limitKey, setLimitKey] = useState<GatewayKeyInfo | null>(null)
  const [period, setPeriod] = useState<'off' | 'day' | 'week' | 'month'>('off')
  const [tokensLimit, setTokensLimit] = useState('')
  const [costLimit, setCostLimit] = useState('')
  const [savingLimit, setSavingLimit] = useState(false)

  const [revokeKey, setRevokeKey] = useState<GatewayKeyInfo | null>(null)
  const [revoking, setRevoking] = useState(false)

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!newName.trim()) return
    setCreating(true)
    try {
      const res = await api.createGatewayKey(newName.trim())
      onKeysUpdated(res.keys)
      setCreateOpen(false)
      setNewName('')
      setCreatedSecret({ name: res.created.name, secret: res.created.secret })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to issue key')
    } finally {
      setCreating(false)
    }
  }

  const openModelsModal = (item: GatewayKeyInfo) => {
    setModelsKey(item)
    const isAll = item.models === 'all' || !item.models
    setAllowAll(isAll)
    setPickedModels(
      isAll ? [] : item.models.split(/[\s,]+/).filter(Boolean)
    )
  }

  const handleSaveKeyModels = async () => {
    if (!modelsKey) return
    setSavingModels(true)
    try {
      const res = await api.updateGatewayKeyModels(modelsKey.id, allowAll ? ['all'] : pickedModels)
      onKeysUpdated(res.keys)
      setModelsKey(null)
      toast.success(locale === 'zh' ? '密钥模型权限已更新' : 'Key model allowlist updated')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update key models')
    } finally {
      setSavingModels(false)
    }
  }

  const handleSaveLimit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!limitKey) return
    setSavingLimit(true)
    try {
      const tok = tokensLimit.trim() ? Number(tokensLimit) : undefined
      const cst = costLimit.trim() ? Number(costLimit) : undefined
      const res = await api.updateGatewayKeyLimit(limitKey.id, period, tok, cst)
      onKeysUpdated(res.keys)
      setLimitKey(null)
      toast.success(locale === 'zh' ? '密钥额度限制已更新' : 'Key quota limit updated')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update limit')
    } finally {
      setSavingLimit(false)
    }
  }

  const handleRevoke = async () => {
    if (!revokeKey) return
    setRevoking(true)
    try {
      const res = await api.revokeGatewayKey(revokeKey.id)
      onKeysUpdated(res.keys)
      setRevokeKey(null)
      toast.success(locale === 'zh' ? '网关密钥已吊销' : 'Gateway key revoked')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to revoke key')
    } finally {
      setRevoking(false)
    }
  }

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[13.5px] font-semibold">{t('nodes.keys.title')}</div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            <span>{t('nodes.keys.create')}</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl border overflow-x-auto" style={{ borderColor: 'var(--border)' }}>
        <table className="w-full text-left border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-subtle)' }}>
              <th className="py-2.5 px-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                {t('nodes.keys.name')}
              </th>
              <th className="py-2.5 px-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                {t('nodes.keys.state')}
              </th>
              <th className="py-2.5 px-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                {t('nodes.keys.models')}
              </th>
              <th className="py-2.5 px-3 font-medium" style={{ color: 'var(--text-muted)' }}>
                {t('nodes.keys.limit')}
              </th>
              <th className="py-2.5 px-3 font-medium text-right" style={{ color: 'var(--text-muted)' }}>
                {t('nodes.keys.actions')}
              </th>
            </tr>
          </thead>
          <tbody>
            {keys.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                  {loading ? t('common.loading') : t('common.empty')}
                </td>
              </tr>
            ) : (
              keys.map((item) => {
                const isCurrent = highlightKeyName && item.name === highlightKeyName
                return (
                  <tr
                    key={item.id}
                    className="border-b last:border-b-0"
                    style={{
                      borderColor: 'var(--border)',
                      backgroundColor: isCurrent ? 'var(--bg-active)' : 'transparent'
                    }}
                  >
                    <td className="py-2.5 px-3">
                      <div className="font-mono-num font-medium">{item.name}</div>
                      <div className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                        {item.id} · {item.maskedKey}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`badge ${
                          item.state === 'active' || item.state === 'enabled'
                            ? 'badge-success'
                            : 'badge-neutral'
                        }`}
                      >
                        {item.state}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-[12px]">{item.models}</td>
                    <td className="py-2.5 px-3 font-mono-num text-[12px]">{item.limit}</td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openModelsModal(item)}
                        >
                          {t('nodes.keys.editModels')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setLimitKey(item)
                            setPeriod('day')
                            setTokensLimit('')
                            setCostLimit('')
                          }}
                        >
                          {t('nodes.keys.editLimit')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-soft btn-sm"
                          onClick={() => setRevokeKey(item)}
                        >
                          {t('nodes.keys.revoke')}
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('nodes.keys.create')}
        widthClass="max-w-md"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              form="create-gw-key-form"
              className="btn btn-primary"
              disabled={creating || !newName.trim()}
            >
              {creating ? t('common.saving') : t('nodes.keys.create')}
            </button>
          </>
        }
      >
        <form id="create-gw-key-form" onSubmit={handleCreate} className="space-y-3">
          <label className="block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            {t('nodes.keys.name')}
          </label>
          <input
            className="field-input font-mono-num"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="fleet-worker-01"
            required
          />
        </form>
      </Modal>

      <Modal
        open={createdSecret !== null}
        onClose={() => {
          setCreatedSecret(null)
          setCopied(false)
        }}
        title={createdSecret ? `Gateway Key · ${createdSecret.name}` : ''}
        subtitle={t('nodes.keys.createdHint')}
        widthClass="max-w-md"
        footer={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setCreatedSecret(null)
              setCopied(false)
            }}
          >
            {t('common.close')}
          </button>
        }
      >
        {createdSecret && (
          <div className="flex items-center gap-2">
            <code
              className="flex-1 p-2.5 rounded-lg border font-mono-num text-[12px] break-all"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
            >
              {createdSecret.secret}
            </code>
            <button
              type="button"
              className="btn btn-secondary btn-sm shrink-0"
              onClick={() => {
                navigator.clipboard.writeText(createdSecret.secret).then(() => setCopied(true))
              }}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? t('common.copied') : t('common.copy')}</span>
            </button>
          </div>
        )}
      </Modal>

      <Modal
        open={modelsKey !== null}
        onClose={() => setModelsKey(null)}
        title={`${t('nodes.keys.editModels')} · ${modelsKey?.name ?? ''}`}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setModelsKey(null)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSaveKeyModels}
              disabled={savingModels}
            >
              {savingModels ? t('common.saving') : t('common.save')}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
            <input type="checkbox" checked={allowAll} onChange={(e) => setAllowAll(e.target.checked)} />
            <span>{t('common.all')}</span>
          </label>
          {!allowAll && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[240px] overflow-y-auto">
              {hubModels.map((slug) => (
                <label
                  key={slug}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[12px] font-mono-num cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <input
                    type="checkbox"
                    checked={pickedModels.includes(slug)}
                    onChange={() =>
                      setPickedModels((prev) =>
                        prev.includes(slug) ? prev.filter((x) => x !== slug) : [...prev, slug]
                      )
                    }
                  />
                  <span className="truncate">{slug}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={limitKey !== null}
        onClose={() => setLimitKey(null)}
        title={`${t('nodes.keys.editLimit')} · ${limitKey?.name ?? ''}`}
        widthClass="max-w-md"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setLimitKey(null)}>
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              form="key-limit-form"
              className="btn btn-primary"
              disabled={savingLimit}
            >
              {savingLimit ? t('common.saving') : t('common.save')}
            </button>
          </>
        }
      >
        <form id="key-limit-form" onSubmit={handleSaveLimit} className="space-y-3">
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Period
            </label>
            <select
              className="field-input"
              value={period}
              onChange={(e) => setPeriod(e.target.value as 'off' | 'day' | 'week' | 'month')}
            >
              <option value="off">Off (unlimited)</option>
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
          </div>
          {period !== 'off' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Max Tokens
                </label>
                <input
                  type="number"
                  min="0"
                  className="field-input font-mono-num"
                  value={tokensLimit}
                  onChange={(e) => setTokensLimit(e.target.value)}
                  placeholder="5000000"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Max Cost (USD)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="field-input font-mono-num"
                  value={costLimit}
                  onChange={(e) => setCostLimit(e.target.value)}
                  placeholder="25.00"
                />
              </div>
            </div>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={revokeKey !== null}
        onClose={() => setRevokeKey(null)}
        onConfirm={handleRevoke}
        title={t('nodes.keys.revoke')}
        description={
          revokeKey
            ? locale === 'zh'
              ? `确认吊销网关密钥 ${revokeKey.name}？使用该密钥的节点将立即失去访问权限。`
              : `Revoke gateway key ${revokeKey.name}? Nodes using it will immediately receive 401 responses.`
            : ''
        }
        confirmLabel={t('nodes.keys.revoke')}
        cancelLabel={t('common.cancel')}
        danger
        busy={revoking}
      />
    </div>
  )
}

function NodeConfigPanel({
  node,
  revision,
  onUpdated,
  onDeleted
}: {
  node: NodeInspection
  revision: string
  onUpdated: () => Promise<void>
  onDeleted: () => Promise<void>
}) {
  const { t, locale } = useI18n()
  const toast = useToast()

  const [name, setName] = useState(node.name)
  const [region, setRegion] = useState(node.region)
  const [host, setHost] = useState(node.host)
  const [alias, setAlias] = useState(node.alias || '')
  const [user, setUser] = useState(node.user || '')
  const [cli, setCli] = useState(node.cli)
  const [saving, setSaving] = useState(false)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [revokeKeyOnDelete, setRevokeKeyOnDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    setName(node.name)
    setRegion(node.region)
    setHost(node.host)
    setAlias(node.alias || '')
    setUser(node.user || '')
    setCli(node.cli)
  }, [node.index, node.name, node.host])

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      const payload: NodeConfig = {
        name: name.trim(),
        region: region.trim(),
        host: host.trim(),
        cli: cli.trim() || 'codex',
        alias: alias.trim() || undefined,
        user: user.trim() || undefined,
        gatewayKeyId: node.gatewayKeyId,
        gatewayKeyName: node.gatewayKeyName
      }
      await api.updateNode(node.index, revision, payload)
      toast.success(locale === 'zh' ? '节点配置已更新' : 'Node configuration saved')
      await onUpdated()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update node')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await api.deleteNode(node.index, revision, revokeKeyOnDelete)
      setDeleteOpen(false)
      toast.success(locale === 'zh' ? '节点已移除' : 'Node removed')
      await onDeleted()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete node')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.name')}
            </label>
            <input className="field-input" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.region')}
            </label>
            <input className="field-input" value={region} onChange={(e) => setRegion(e.target.value)} required />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.host')}
            </label>
            <input
              className="field-input font-mono-num"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.alias')}
            </label>
            <input
              className="field-input font-mono-num"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.user')}
            </label>
            <input className="field-input font-mono-num" value={user} onChange={(e) => setUser(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.cli')}
            </label>
            <input className="field-input font-mono-num" value={cli} onChange={(e) => setCli(e.target.value)} required />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? t('common.saving') : t('common.save')}
          </button>
        </div>
      </form>

      {!node.hub && (
        <div
          className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-soft)' }}
        >
          <div>
            <div className="text-[13.5px] font-semibold" style={{ color: 'var(--danger)' }}>
              {t('nodes.config.deleteNode')}
            </div>
            <div className="text-[12px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.deleteDesc')}
            </div>
          </div>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t('nodes.config.deleteNode')}</span>
          </button>
        </div>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
        title={t('nodes.config.deleteNode')}
        description={t('nodes.config.deleteDesc')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        busy={deleting}
        extraContent={
          node.gatewayKeyId ? (
            <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer">
              <input
                type="checkbox"
                checked={revokeKeyOnDelete}
                onChange={(e) => setRevokeKeyOnDelete(e.target.checked)}
              />
              <span>{t('nodes.config.revokeKeyCheck')}</span>
            </label>
          ) : null
        }
      />
    </div>
  )
}

function RegisterNodeModal({
  open,
  revision,
  onClose,
  onAdded
}: {
  open: boolean
  revision: string
  onClose: () => void
  onAdded: () => Promise<void>
}) {
  const { t, locale } = useI18n()
  const toast = useToast()

  const [name, setName] = useState('')
  const [region, setRegion] = useState('')
  const [host, setHost] = useState('')
  const [alias, setAlias] = useState('')
  const [user, setUser] = useState('')
  const [cli, setCli] = useState('codex')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      await api.addNode(revision, {
        name: name.trim(),
        region: region.trim(),
        host: host.trim(),
        cli: cli.trim() || 'codex',
        alias: alias.trim() || undefined,
        user: user.trim() || undefined
      })
      toast.success(locale === 'zh' ? '节点已加入清单' : 'Node registered')
      setName('')
      setRegion('')
      setHost('')
      setAlias('')
      setUser('')
      setCli('codex')
      await onAdded()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to register node')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('nodes.register')}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="register-node-form" className="btn btn-primary" disabled={saving}>
            {saving ? t('common.saving') : t('common.add')}
          </button>
        </>
      }
    >
      <form id="register-node-form" onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.name')}
            </label>
            <input className="field-input" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.region')}
            </label>
            <input className="field-input" value={region} onChange={(e) => setRegion(e.target.value)} required />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.host')}
            </label>
            <input
              className="field-input font-mono-num"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="ubuntu@100.x.x.x"
              required
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.alias')}
            </label>
            <input className="field-input font-mono-num" value={alias} onChange={(e) => setAlias(e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.user')}
            </label>
            <input className="field-input font-mono-num" value={user} onChange={(e) => setUser(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.config.cli')}
            </label>
            <input className="field-input font-mono-num" value={cli} onChange={(e) => setCli(e.target.value)} required />
          </div>
        </div>
      </form>
    </Modal>
  )
}

function OnboardModal({
  open,
  onClose,
  hubModels,
  onCompleted
}: {
  open: boolean
  onClose: () => void
  hubModels: string[]
  onCompleted: (newNodeIndex?: number) => Promise<void>
}) {
  const { t } = useI18n()
  const toast = useToast()

  const [name, setName] = useState('')
  const [region, setRegion] = useState('')
  const [host, setHost] = useState('')
  const [alias, setAlias] = useState('')
  const [user, setUser] = useState('')
  const [agents, setAgents] = useState<AgentKind[]>(['codex', 'claude', 'opencode'])
  const [installMissing, setInstallMissing] = useState(false)
  const [keyMode, setKeyMode] = useState<'inline' | 'env'>('inline')
  const [defaultModel, setDefaultModel] = useState('')
  const [verifyModelCall, setVerifyModelCall] = useState(true)

  const [running, setRunning] = useState(false)
  const [events, setEvents] = useState<SseEvent[]>([])
  const [finished, setFinished] = useState(false)
  const [finishedNodeIndex, setFinishedNodeIndex] = useState<number | undefined>(undefined)

  useEffect(() => {
    if (!open) {
      setEvents([])
      setRunning(false)
      setFinished(false)
      setFinishedNodeIndex(undefined)
    }
  }, [open])

  const toggleAgent = (agent: AgentKind) => {
    setAgents((prev) =>
      prev.includes(agent) ? prev.filter((item) => item !== agent) : [...prev, agent]
    )
  }

  const handleStart = async (event: React.FormEvent) => {
    event.preventDefault()
    if (agents.length === 0) return
    setRunning(true)
    setFinished(false)
    setEvents([])
    try {
      await streamOnboardNode(
        {
          name: name.trim(),
          region: region.trim(),
          host: host.trim(),
          alias: alias.trim() || undefined,
          user: user.trim() || undefined,
          agents,
          installMissing,
          keyMode,
          defaultModel: defaultModel || hubModels[0] || undefined,
          verifyModelCall
        },
        (evt) => {
          setEvents((prev) => [...prev, evt])
          if (evt.step === 'complete' && evt.status === 'done') {
            const payload = evt.payload as { index?: number } | undefined
            setFinishedNodeIndex(payload?.index)
            setFinished(true)
          }
          if (evt.step === 'complete' && evt.status === 'error') {
            setFinished(true)
          }
        }
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Onboarding failed')
      setFinished(true)
    } finally {
      setRunning(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={running ? () => undefined : onClose}
      title={t('nodes.onboardModal.title')}
      subtitle={t('nodes.onboardModal.desc')}
      widthClass="max-w-2xl"
      footer={
        events.length === 0 ? (
          <>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              form="onboard-node-form"
              className="btn btn-primary"
              disabled={running || agents.length === 0}
            >
              <Sparkles className="w-4 h-4" />
              <span>{t('nodes.onboardModal.start')}</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={running}
            onClick={() => onCompleted(finishedNodeIndex)}
          >
            {running ? t('nodes.onboardModal.running') : t('nodes.onboardModal.done')}
          </button>
        )
      }
    >
      {events.length === 0 ? (
        <form id="onboard-node-form" onSubmit={handleStart} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                {t('nodes.config.name')}
              </label>
              <input
                className="field-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Tokyo Worker"
                required
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                {t('nodes.config.region')}
              </label>
              <input
                className="field-input"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="Tokyo"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                {t('nodes.config.host')}
              </label>
              <input
                className="field-input font-mono-num"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="ubuntu@100.x.x.x"
                required
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                {t('nodes.config.user')}
              </label>
              <input className="field-input font-mono-num" value={user} onChange={(e) => setUser(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                {t('nodes.config.alias')}
              </label>
              <input className="field-input font-mono-num" value={alias} onChange={(e) => setAlias(e.target.value)} />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                {t('nodes.diff.model')}
              </label>
              <select
                className="field-input font-mono-num text-[12.5px]"
                value={defaultModel || hubModels[0] || ''}
                onChange={(e) => setDefaultModel(e.target.value)}
              >
                {hubModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.onboardModal.agents')}
            </label>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['codex', 'Codex CLI'],
                  ['claude', 'Claude Code'],
                  ['opencode', 'OpenCode']
                ] as const
              ).map(([id, label]) => (
                <label
                  key={id}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-[12.5px] cursor-pointer"
                  style={{
                    backgroundColor: agents.includes(id) ? 'var(--bg-active)' : 'var(--bg-surface)',
                    borderColor: agents.includes(id) ? 'var(--accent)' : 'var(--border)'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={agents.includes(id)}
                    onChange={() => toggleAgent(id)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              {t('nodes.diff.keyMode')}
            </label>
            <select
              className="field-input text-[12.5px]"
              value={keyMode}
              onChange={(e) => setKeyMode(e.target.value as 'inline' | 'env')}
            >
              <option value="inline">{t('nodes.diff.inline')}</option>
              <option value="env">{t('nodes.diff.env')}</option>
            </select>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
              <input
                type="checkbox"
                checked={installMissing}
                onChange={(e) => setInstallMissing(e.target.checked)}
              />
              <span>{t('nodes.onboardModal.installMissing')}</span>
            </label>
            <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
              <input
                type="checkbox"
                checked={verifyModelCall}
                onChange={(e) => setVerifyModelCall(e.target.checked)}
              />
              <span>{t('nodes.onboardModal.verifyCall')}</span>
            </label>
          </div>
        </form>
      ) : (
        <div className="space-y-2">
          {events.map((evt, idx) => (
            <div
              key={`${evt.step}-${idx}`}
              className="subtle-card px-3.5 py-2.5 flex items-start gap-2.5 text-[12.5px]"
            >
              {evt.status === 'running' && (
                <Loader2 className="w-4 h-4 mt-0.5 shrink-0 animate-spin" style={{ color: 'var(--accent)' }} />
              )}
              {evt.status === 'done' && (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--success)' }} />
              )}
              {evt.status === 'error' && (
                <XCircle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--danger)' }} />
              )}
              {evt.status === 'info' && (
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--warning)' }} />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{evt.message}</span>
                  {evt.durationMs !== undefined && (
                    <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {formatMs(evt.durationMs)}
                    </span>
                  )}
                </div>
                {evt.detail && (
                  <div className="font-mono-num text-[11.5px] mt-0.5 break-all" style={{ color: 'var(--text-muted)' }}>
                    {evt.detail}
                  </div>
                )}
              </div>
            </div>
          ))}
          {finished && (
            <div className="text-[12px] pt-1" style={{ color: 'var(--text-muted)' }}>
              Pipeline completed.
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
