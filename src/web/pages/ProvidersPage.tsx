import React, { useEffect, useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Cpu,
  FlaskConical,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  XCircle
} from 'lucide-react'
import type {
  PresetVendor,
  ProviderTestResult,
  RoutingStrategy,
  UpstreamPreviewResult,
  Vendor,
  VendorProtocol
} from '../../shared/contracts.js'
import { api } from '../api.ts'
import { ConfirmDialog, Modal } from '../components/Modal.tsx'
import { useToast } from '../components/Toast.tsx'
import { formatMs } from '../format.ts'
import { useI18n } from '../i18n.tsx'

type ProvidersPageProps = {
  vendors: Vendor[]
  routes: RoutingStrategy[]
  selectedVendorId: string | null
  onSelectVendor: (id: string | null) => void
  onVendorsUpdated: (vendors: Vendor[], routes?: RoutingStrategy[]) => void
  loading: boolean
}

export function ProvidersPage({
  vendors,
  routes,
  selectedVendorId,
  onSelectVendor,
  onVendorsUpdated,
  loading
}: ProvidersPageProps) {
  const { t, locale } = useI18n()
  const toast = useToast()

  const [vendorSearch, setVendorSearch] = useState('')
  const [modelSearch, setModelSearch] = useState('')
  const [draftModels, setDraftModels] = useState<string[]>([])
  const [savingModels, setSavingModels] = useState(false)
  const [refreshingId, setRefreshingId] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null)
  const [routingBusy, setRoutingBusy] = useState(false)

  const [addOpen, setAddOpen] = useState(false)
  const [rotateOpen, setRotateOpen] = useState(false)
  const [rotateSecret, setRotateSecret] = useState('')
  const [rotating, setRotating] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase()
    if (!q) return vendors
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.id.toLowerCase().includes(q) ||
        v.endpoint.toLowerCase().includes(q)
    )
  }, [vendors, vendorSearch])

  const activeVendor = useMemo(() => {
    if (selectedVendorId) {
      const found = vendors.find((v) => v.id === selectedVendorId)
      if (found) return found
    }
    return vendors[0] ?? null
  }, [vendors, selectedVendorId])

  useEffect(() => {
    if (activeVendor) {
      setDraftModels(activeVendor.models)
      setTestResult(null)
      setModelSearch('')
    }
  }, [activeVendor?.id, activeVendor?.models.join(',')])

  const allKnownModels = useMemo(() => {
    if (!activeVendor) return []
    const set = new Set<string>([
      ...activeVendor.models,
      ...(activeVendor.upstream ?? [])
    ])
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [activeVendor])

  const visibleModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase()
    if (!q) return allKnownModels
    return allKnownModels.filter((m) => m.toLowerCase().includes(q))
  }, [allKnownModels, modelSearch])

  const delistedSet = useMemo(() => new Set(activeVendor?.delisted ?? []), [activeVendor])
  const draftSet = useMemo(() => new Set(draftModels), [draftModels])

  const modelsDirty = useMemo(() => {
    if (!activeVendor) return false
    if (draftModels.length !== activeVendor.models.length) return true
    const saved = new Set(activeVendor.models)
    return draftModels.some((m) => !saved.has(m))
  }, [activeVendor, draftModels])

  const toggleModel = (model: string) => {
    setDraftModels((prev) =>
      prev.includes(model) ? prev.filter((item) => item !== model) : [...prev, model]
    )
  }

  const handleSaveModels = async () => {
    if (!activeVendor) return
    setSavingModels(true)
    try {
      const res = await api.updateVendorModels(activeVendor.id, draftModels)
      onVendorsUpdated(res.vendors, res.routes)
      toast.success(t('providers.modelsSaved'))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update models')
    } finally {
      setSavingModels(false)
    }
  }

  const handleRefreshUpstream = async () => {
    if (!activeVendor) return
    setRefreshingId(activeVendor.id)
    try {
      const res = await api.refreshVendor(activeVendor.id)
      onVendorsUpdated(res.vendors, res.routes)
      toast.success(locale === 'zh' ? '上游模型目录已刷新' : 'Upstream models refreshed')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to refresh upstream')
    } finally {
      setRefreshingId(null)
    }
  }

  const handleTest = async () => {
    if (!activeVendor) return
    setTesting(true)
    setTestResult(null)
    try {
      const result = await api.testVendor(activeVendor.id, activeVendor.models[0])
      setTestResult(result)
      if (result.ok) {
        toast.success(`${activeVendor.name} OK (${formatMs(result.latencyMs)})`)
      } else {
        toast.error(result.output || 'Connectivity check failed')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Connectivity test failed')
    } finally {
      setTesting(false)
    }
  }

  const handleRoutingChange = async (nextRouting: string) => {
    if (!activeVendor || nextRouting === activeVendor.routing) return
    setRoutingBusy(true)
    try {
      const res = await api.setVendorRouting(activeVendor.id, nextRouting, activeVendor.routing)
      onVendorsUpdated(res.vendors, res.routes)
      toast.success(`${t('providers.routing')}: ${nextRouting}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update routing')
    } finally {
      setRoutingBusy(false)
    }
  }

  const handleRotateKey = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!activeVendor || !rotateSecret.trim()) return
    setRotating(true)
    try {
      const res = await api.rotateVendorKey(activeVendor.id, rotateSecret.trim())
      onVendorsUpdated(res.vendors, res.routes)
      setRotateSecret('')
      setRotateOpen(false)
      toast.success(locale === 'zh' ? '中心网关 API Key 已轮换' : 'Provider API key rotated')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to rotate key')
    } finally {
      setRotating(false)
    }
  }

  const handleDelete = async () => {
    if (!activeVendor) return
    setDeleting(true)
    try {
      const res = await api.deleteVendor(activeVendor.id)
      onVendorsUpdated(res.vendors, res.routes)
      onSelectVendor(res.vendors[0]?.id ?? null)
      setDeleteOpen(false)
      toast.success(locale === 'zh' ? '供应商已移除' : 'Provider removed')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete provider')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="h-full flex flex-col gap-4">
      <div className="flex flex-col lg:flex-row gap-4 flex-1 min-h-0">
        <div className="w-full lg:w-[290px] shrink-0 surface-card flex flex-col overflow-hidden">
          <div className="p-3 border-b space-y-2.5" style={{ borderColor: 'var(--border)' }}>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="w-full btn btn-primary justify-center"
            >
              <Plus className="w-4 h-4" />
              <span>{t('providers.add')}</span>
            </button>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                className="field-input pl-8 py-1.5 text-[12.5px]"
                placeholder={t('providers.search')}
                value={vendorSearch}
                onChange={(e) => setVendorSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {loading && vendors.length === 0 ? (
              <div className="p-2 space-y-2">
                <div className="skeleton h-14 w-full" />
                <div className="skeleton h-14 w-full" />
              </div>
            ) : filteredVendors.length === 0 ? (
              <div className="py-10 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                {t('common.empty')}
              </div>
            ) : (
              filteredVendors.map((vendor) => {
                const selected = activeVendor?.id === vendor.id
                const upstreamCount = vendor.upstream?.length ?? vendor.models.length
                return (
                  <button
                    key={vendor.id}
                    type="button"
                    onClick={() => onSelectVendor(vendor.id)}
                    className="w-full text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-1.5"
                    style={{
                      backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
                      borderColor: selected ? 'var(--accent)' : 'transparent'
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold truncate">{vendor.name}</span>
                      <span className="badge badge-neutral font-mono-num">{vendor.protocol}</span>
                    </div>
                    <div className="text-[11.5px] font-mono-num truncate" style={{ color: 'var(--text-muted)' }}>
                      {vendor.host || vendor.endpoint}
                    </div>
                    <div className="flex items-center justify-between text-[11.5px] font-mono-num">
                      <span style={{ color: 'var(--accent)' }}>
                        {vendor.models.length} / {upstreamCount} models
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>{vendor.routing}</span>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        <div className="flex-1 min-w-0 surface-card flex flex-col overflow-hidden">
          {!activeVendor ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-3">
              <Cpu className="w-8 h-8" style={{ color: 'var(--text-muted)' }} />
              <div className="text-[14px] font-medium">{t('common.empty')}</div>
              <button type="button" className="btn btn-primary" onClick={() => setAddOpen(true)}>
                <Plus className="w-4 h-4" />
                {t('providers.add')}
              </button>
            </div>
          ) : (
            <>
              <div className="p-4 sm:p-5 border-b space-y-4" style={{ borderColor: 'var(--border)' }}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-[16px] font-semibold m-0">{activeVendor.name}</h2>
                      <span className="badge badge-accent font-mono-num">{activeVendor.protocol}</span>
                      <span className="badge badge-neutral font-mono-num">{activeVendor.id}</span>
                    </div>
                    <div className="text-[12px] font-mono-num mt-1 break-all" style={{ color: 'var(--text-muted)' }}>
                      {activeVendor.endpoint}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTest}
                      disabled={testing}
                      className="btn btn-secondary btn-sm"
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span>{testing ? t('providers.testing') : t('providers.test')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRefreshUpstream}
                      disabled={refreshingId === activeVendor.id}
                      className="btn btn-secondary btn-sm"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${refreshingId === activeVendor.id ? 'animate-spin' : ''}`}
                      />
                      <span>{t('providers.refreshUpstream')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotateOpen(true)}
                      className="btn btn-secondary btn-sm"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{t('providers.rotateKey')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteOpen(true)}
                      className="btn btn-danger-soft btn-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="subtle-card px-3 py-2.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('providers.keyMask')}
                    </div>
                    <div className="text-[12.5px] font-mono-num mt-0.5 truncate">
                      {activeVendor.keyMask || '••••••••'}
                      {activeVendor.extraKeysCount ? ` (+${activeVendor.extraKeysCount})` : ''}
                    </div>
                  </div>
                  <div className="subtle-card px-3 py-2.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('providers.enabledCount')} / {t('providers.upstreamCount')}
                    </div>
                    <div className="text-[13px] font-mono-num font-semibold mt-0.5">
                      {draftModels.length} / {allKnownModels.length}
                    </div>
                  </div>
                  <div className="subtle-card px-3 py-2">
                    <label className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('providers.routing')}
                    </label>
                    <select
                      className="w-full bg-transparent text-[13px] font-mono-num font-medium outline-none mt-0.5 cursor-pointer"
                      value={activeVendor.routing}
                      disabled={routingBusy}
                      onChange={(e) => handleRoutingChange(e.target.value)}
                    >
                      {(routes.length ? routes : ['smart', 'order', 'rotate', 'fast', 'free']).map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {testResult && (
                  <div
                    className="rounded-xl border px-3.5 py-2.5 text-[12px] flex items-start gap-2.5"
                    style={{
                      borderColor: testResult.ok ? 'var(--success)' : 'var(--danger)',
                      backgroundColor: testResult.ok ? 'var(--success-soft)' : 'var(--danger-soft)'
                    }}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--success)' }} />
                    ) : (
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--danger)' }} />
                    )}
                    <div className="min-w-0 flex-1 font-mono-num">
                      <div className="font-semibold">
                        {testResult.ok ? 'PASS' : 'FAIL'} · {formatMs(testResult.latencyMs)}
                        {testResult.model ? ` · ${testResult.model}` : ''}
                      </div>
                      {testResult.output && (
                        <pre className="m-0 mt-1 whitespace-pre-wrap break-all text-[11.5px] opacity-90">
                          {testResult.output}
                        </pre>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div
                className="px-4 sm:px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-subtle)' }}
              >
                <div className="relative flex-1 min-w-[180px] max-w-sm">
                  <Search
                    className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    className="field-input pl-8 py-1.5 text-[12.5px]"
                    placeholder={t('providers.modelsSearch')}
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setDraftModels(allKnownModels)}
                  >
                    {t('providers.selectAll')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setDraftModels([])}
                  >
                    {t('providers.selectNone')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!modelsDirty || savingModels}
                    onClick={handleSaveModels}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{savingModels ? t('common.saving') : t('providers.saveModels')}</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5">
                {visibleModels.length === 0 ? (
                  <div className="py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                    {t('common.empty')}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {visibleModels.map((model) => {
                      const enabled = draftSet.has(model)
                      const delisted = delistedSet.has(model)
                      return (
                        <label
                          key={model}
                          className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border cursor-pointer transition-colors"
                          style={{
                            backgroundColor: enabled ? 'var(--bg-active)' : 'var(--bg-surface)',
                            borderColor: enabled ? 'var(--accent)' : 'var(--border)'
                          }}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() => toggleModel(model)}
                              className="cursor-pointer"
                            />
                            <span className="font-mono-num text-[12.5px] truncate">{model}</span>
                          </div>
                          {delisted && (
                            <span className="badge badge-warning shrink-0">{t('providers.delisted')}</span>
                          )}
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <AddProviderModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(nextVendors, nextRoutes) => {
          onVendorsUpdated(nextVendors, nextRoutes)
          if (nextVendors.length > 0) {
            onSelectVendor(nextVendors[nextVendors.length - 1].id)
          }
          setAddOpen(false)
        }}
      />

      <Modal
        open={rotateOpen}
        onClose={() => setRotateOpen(false)}
        title={t('providers.rotateModal.title')}
        subtitle={t('providers.rotateModal.desc')}
        widthClass="max-w-md"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setRotateOpen(false)}>
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              form="rotate-key-form"
              className="btn btn-primary"
              disabled={rotating || !rotateSecret.trim()}
            >
              {rotating ? t('common.saving') : t('common.save')}
            </button>
          </>
        }
      >
        <form id="rotate-key-form" onSubmit={handleRotateKey} className="space-y-3">
          <label className="block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            API Key
          </label>
          <input
            type="password"
            className="field-input font-mono-num"
            value={rotateSecret}
            onChange={(e) => setRotateSecret(e.target.value)}
            placeholder="sk-..."
            autoComplete="off"
            required
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
        title={t('providers.deleteTitle')}
        description={t('providers.deleteDesc')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        busy={deleting}
      />
    </div>
  )
}

function AddProviderModal({
  open,
  onClose,
  onAdded
}: {
  open: boolean
  onClose: () => void
  onAdded: (vendors: Vendor[], routes: RoutingStrategy[]) => void
}) {
  const { t, locale } = useI18n()
  const toast = useToast()

  const [mode, setMode] = useState<'preset' | 'custom'>('custom')
  const [presets, setPresets] = useState<PresetVendor[]>([])
  const [presetSearch, setPresetSearch] = useState('')
  const [presetId, setPresetId] = useState('')
  const [name, setName] = useState('')
  const [protocol, setProtocol] = useState<VendorProtocol>('responses')
  const [endpoint, setEndpoint] = useState('')
  const [secret, setSecret] = useState('')
  const [manualModels, setManualModels] = useState('')
  const [previewing, setPreviewing] = useState(false)
  const [preview, setPreview] = useState<UpstreamPreviewResult | null>(null)
  const [pickedModels, setPickedModels] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setPreview(null)
    setPickedModels([])
    setSecret('')
    if (presets.length === 0) {
      api
        .listPresets()
        .then((res) => {
          setPresets(res.presets)
          if (res.presets[0] && !presetId) setPresetId(res.presets[0].id)
        })
        .catch(() => undefined)
    }
  }, [open])

  const filteredPresets = useMemo(() => {
    const q = presetSearch.trim().toLowerCase()
    if (!q) return presets
    return presets.filter(
      (p) => p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)
    )
  }, [presets, presetSearch])

  const handlePreview = async () => {
    if (!endpoint.trim() || !secret.trim()) {
      toast.error(locale === 'zh' ? '请先填写 Base URL 与 API Key' : 'Enter Base URL and API key first')
      return
    }
    setPreviewing(true)
    setPreview(null)
    try {
      const result = await api.previewUpstreamModels({
        protocol,
        endpoint: endpoint.trim(),
        secret: secret.trim()
      })
      setPreview(result)
      if (result.ok) {
        setPickedModels(result.models)
      } else if (result.error) {
        toast.error(result.error)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Preview failed')
    } finally {
      setPreviewing(false)
    }
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      const manual = manualModels
        .split(/[\s,]+/)
        .map((m) => m.trim())
        .filter(Boolean)
      const selected = pickedModels.length > 0 ? pickedModels : manual.length > 0 ? manual : undefined

      const res = await api.addVendor(
        mode === 'preset'
          ? {
              mode: 'preset',
              preset: presetId,
              secret: secret.trim(),
              models: selected
            }
          : {
              mode: 'custom',
              name: name.trim(),
              protocol,
              endpoint: endpoint.trim(),
              secret: secret.trim(),
              models: selected
            }
      )
      toast.success(locale === 'zh' ? '供应商已添加到中心网关' : 'Provider added to hub gateway')
      onAdded(res.vendors, res.routes)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to add provider')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('providers.addModal.title')}
      widthClass="max-w-2xl"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="add-provider-form" className="btn btn-primary" disabled={saving}>
            {saving ? t('common.saving') : t('providers.add')}
          </button>
        </>
      }
    >
      <form id="add-provider-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="inline-flex p-1 rounded-xl border" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}>
          <button
            type="button"
            onClick={() => setMode('custom')}
            className="px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium cursor-pointer"
            style={{
              backgroundColor: mode === 'custom' ? 'var(--bg-surface)' : 'transparent',
              color: mode === 'custom' ? 'var(--text-primary)' : 'var(--text-muted)'
            }}
          >
            {t('providers.addModal.customTab')}
          </button>
          <button
            type="button"
            onClick={() => setMode('preset')}
            className="px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium cursor-pointer"
            style={{
              backgroundColor: mode === 'preset' ? 'var(--bg-surface)' : 'transparent',
              color: mode === 'preset' ? 'var(--text-primary)' : 'var(--text-muted)'
            }}
          >
            {t('providers.addModal.presetTab')}
          </button>
        </div>

        {mode === 'preset' ? (
          <div className="space-y-2.5">
            <label className="block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              {t('providers.addModal.presetPick')}
            </label>
            <input
              className="field-input text-[12.5px]"
              placeholder={t('providers.search')}
              value={presetSearch}
              onChange={(e) => setPresetSearch(e.target.value)}
            />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[180px] overflow-y-auto p-0.5">
              {filteredPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setPresetId(preset.id)}
                  className="text-left px-3 py-2 rounded-lg border text-[12.5px] cursor-pointer"
                  style={{
                    backgroundColor: presetId === preset.id ? 'var(--bg-active)' : 'var(--bg-surface)',
                    borderColor: presetId === preset.id ? 'var(--accent)' : 'var(--border)'
                  }}
                >
                  <div className="font-medium truncate">{preset.name}</div>
                  <div className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                    {preset.id}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('providers.addModal.name')}
              </label>
              <input
                className="field-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="my-relay"
                required
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('providers.addModal.protocol')}
              </label>
              <select
                className="field-input font-mono-num"
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as VendorProtocol)}
              >
                <option value="responses">responses (OpenAI Responses)</option>
                <option value="url">url (OpenAI Chat Completions)</option>
                <option value="anthropic">anthropic (Claude Messages)</option>
                <option value="gemini">gemini (Google Gemini)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('providers.addModal.endpoint')}
              </label>
              <input
                className="field-input font-mono-num"
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="https://api.example.com/v1"
                required
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            {t('providers.addModal.secret')}
          </label>
          <div className="flex gap-2">
            <input
              type="password"
              className="field-input font-mono-num"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="sk-..."
              autoComplete="off"
              required
            />
            {mode === 'custom' && (
              <button
                type="button"
                onClick={handlePreview}
                disabled={previewing}
                className="btn btn-secondary shrink-0"
              >
                {previewing ? t('providers.addModal.previewing') : t('providers.addModal.preview')}
              </button>
            )}
          </div>
        </div>

        {preview && (
          <div className="subtle-card p-3 space-y-2.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium">
                {t('providers.addModal.discovered')} ({pickedModels.length} / {preview.models.length})
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {formatMs(preview.latencyMs)}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setPickedModels(preview.models)}
                >
                  {t('providers.selectAll')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setPickedModels([])}
                >
                  {t('providers.selectNone')}
                </button>
              </div>
            </div>
            {preview.models.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[180px] overflow-y-auto">
                {preview.models.map((m) => (
                  <label
                    key={m}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[12px] font-mono-num cursor-pointer"
                    style={{
                      backgroundColor: pickedModels.includes(m) ? 'var(--bg-active)' : 'var(--bg-surface)',
                      borderColor: pickedModels.includes(m) ? 'var(--accent)' : 'var(--border)'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={pickedModels.includes(m)}
                      onChange={() =>
                        setPickedModels((prev) =>
                          prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
                        )
                      }
                    />
                    <span className="truncate">{m}</span>
                  </label>
                ))}
              </div>
            ) : (
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {preview.error || t('common.empty')}
              </div>
            )}
          </div>
        )}

        {(!preview || preview.models.length === 0) && (
          <div>
            <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {t('providers.addModal.manualModels')}
            </label>
            <textarea
              className="field-input font-mono-num text-[12px]"
              rows={2}
              value={manualModels}
              onChange={(e) => setManualModels(e.target.value)}
              placeholder="gpt-5.4, claude-sonnet-4-6"
            />
          </div>
        )}
      </form>
    </Modal>
  )
}
