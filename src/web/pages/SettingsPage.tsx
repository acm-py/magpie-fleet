import { useEffect, useState } from 'react'
import {
  ArrowUpCircle,
  Check,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Server
} from 'lucide-react'
import type { HubStatus, SettingField } from '../../shared/contracts.js'
import { api } from '../api.ts'
import { useToast } from '../components/Toast.tsx'
import { useI18n } from '../i18n.tsx'

type SettingsPageProps = {
  hubStatus: HubStatus | null
  fields: SettingField[]
  loading: boolean
  upgradingHub: boolean
  manageOpen: boolean
  onFieldUpdated: (field: SettingField) => void
  onCheckHubUpdate: () => Promise<void>
  onUpgradeHub: () => Promise<void>
  onToggleManage: () => Promise<void>
}

const groupOrder: Array<SettingField['group']> = ['privacy', 'routing', 'media', 'telemetry']

export function SettingsPage({
  hubStatus,
  fields,
  loading,
  upgradingHub,
  manageOpen,
  onFieldUpdated,
  onCheckHubUpdate,
  onUpgradeHub,
  onToggleManage
}: SettingsPageProps) {
  const { t } = useI18n()
  const toast = useToast()

  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)

  useEffect(() => {
    const next: Record<string, string> = {}
    for (const field of fields) next[field.key] = field.value
    setDrafts(next)
  }, [fields])

  const handleSave = async (field: SettingField) => {
    const nextValue = drafts[field.key] ?? field.value
    setBusyKey(field.key)
    try {
      const res = await api.updateSetting(field.key, nextValue, field.value)
      onFieldUpdated(res.field)
      toast.success(t('settings.saved'))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update setting')
    } finally {
      setBusyKey(null)
    }
  }

  const handleReset = async (field: SettingField) => {
    setBusyKey(field.key)
    try {
      const res = await api.updateSetting(field.key, null, field.value)
      onFieldUpdated(res.field)
      toast.success(t('settings.saved'))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to reset setting')
    } finally {
      setBusyKey(null)
    }
  }

  const handleCheck = async () => {
    setCheckingUpdate(true)
    try {
      await onCheckHubUpdate()
    } finally {
      setCheckingUpdate(false)
    }
  }

  return (
    <div className="space-y-5 max-w-4xl">
      <section className="surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Server className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[15px] font-semibold m-0">
                  {hubStatus?.name || t('hub.status')}
                </h2>
                <span className={`badge ${hubStatus?.active ? 'badge-success' : 'badge-warning'}`}>
                  {hubStatus?.active ? t('hub.active') : t('hub.inactive')}
                </span>
                {hubStatus?.version && (
                  <span className="badge badge-neutral font-mono-num">v{hubStatus.version}</span>
                )}
                {hubStatus?.updateAvailable && (
                  <span className="badge badge-accent font-mono-num">
                    {t('hub.updateAvailable')} {hubStatus.latestVersion}
                  </span>
                )}
              </div>
              <div className="text-[12px] font-mono-num mt-1" style={{ color: 'var(--text-muted)' }}>
                {hubStatus?.gatewayUrl || '—'}
                {hubStatus?.pid ? ` · PID ${hubStatus.pid}` : ''}
                {hubStatus?.started ? ` · up since ${hubStatus.started}` : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCheck}
              disabled={checkingUpdate}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
              <span>{t('hub.checkUpdate')}</span>
            </button>

            {hubStatus?.updateAvailable && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onUpgradeHub}
                disabled={upgradingHub}
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>{upgradingHub ? t('hub.upgrading') : t('hub.upgrade')}</span>
              </button>
            )}

            <button type="button" className="btn btn-secondary btn-sm" onClick={onToggleManage}>
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{manageOpen ? t('hub.closeWeb') : t('hub.openWeb')}</span>
            </button>
          </div>
        </div>
      </section>

      {loading && fields.length === 0 ? (
        <div className="space-y-3">
          <div className="skeleton h-32 w-full" />
          <div className="skeleton h-32 w-full" />
        </div>
      ) : (
        groupOrder.map((group) => {
          const groupFields = fields.filter((f) => f.group === group)
          if (groupFields.length === 0) return null
          const groupLabel =
            group === 'privacy'
              ? t('settings.group.privacy')
              : group === 'routing'
                ? t('settings.group.routing')
                : group === 'media'
                  ? t('settings.group.media')
                  : t('settings.group.telemetry')
          return (
            <section key={group} className="surface-card overflow-hidden">
              <div
                className="px-4 py-3 border-b text-[13.5px] font-semibold"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-subtle)' }}
              >
                {groupLabel}
              </div>
              <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                {groupFields.map((field) => {
                  const draft = drafts[field.key] ?? field.value
                  const dirty = draft !== field.value
                  const nonDefault = field.value !== field.defaultValue
                  const isBusy = busyKey === field.key
                  return (
                    <div
                      key={field.key}
                      className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-[13px] font-medium">{field.key}</span>
                          {nonDefault && <span className="badge badge-accent">custom</span>}
                        </div>
                        <div className="text-[11.5px] font-mono-num mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {t('settings.default')} {field.defaultValue || 'auto'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {field.type === 'enum' && field.choices ? (
                          <select
                            className="field-input w-auto min-w-[130px] py-1.5 text-[12.5px] font-mono-num"
                            value={draft}
                            disabled={isBusy}
                            onChange={(e) =>
                              setDrafts((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                          >
                            {field.choices.map((choice) => (
                              <option key={choice} value={choice}>
                                {choice}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="number"
                            className="field-input w-28 py-1.5 text-[12.5px] font-mono-num"
                            value={draft}
                            disabled={isBusy}
                            placeholder="auto"
                            onChange={(e) =>
                              setDrafts((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                          />
                        )}

                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={!dirty || isBusy}
                          onClick={() => handleSave(field)}
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{t('common.save')}</span>
                        </button>

                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={!nonDefault || isBusy}
                          onClick={() => handleReset(field)}
                          title={t('common.reset')}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })
      )}
    </div>
  )
}
