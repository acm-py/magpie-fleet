import React, { useState } from 'react'
import { ArrowRight, Server } from 'lucide-react'
import type { InventoryResponse } from '../../shared/contracts.js'
import { api } from '../api.js'
import { useI18n } from '../i18n.tsx'
import { useToast } from './Toast.tsx'

export function SetupWizard({ onCompleted }: { onCompleted: (inv: InventoryResponse) => void }) {
  const { t, locale, setLocale } = useI18n()
  const toast = useToast()
  const [gateway, setGateway] = useState('100.64.0.1:3425')
  const [https, setHttps] = useState(false)
  const [name, setName] = useState('hub-node')
  const [region, setRegion] = useState('Shanghai')
  const [host, setHost] = useState('root@100.64.0.1')
  const [alias, setAlias] = useState('')
  const [magpie, setMagpie] = useState('/usr/local/bin/magpie')
  const [cli, setCli] = useState('codex')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await api.setupFleet({
        gateway: gateway.trim(),
        https,
        nodes: [
          {
            name: name.trim(),
            region: region.trim(),
            host: host.trim(),
            alias: alias.trim() || undefined,
            magpie: magpie.trim(),
            cli: cli.trim() || 'codex'
          }
        ]
      })
      toast.success(locale === 'zh' ? '中心网关配置已保存' : 'Hub configuration saved')
      onCompleted(res.inventory)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to initialize')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6" style={{ backgroundColor: 'var(--bg-shell)' }}>
      <div className="w-full max-w-xl surface-card p-7">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-[18px] font-semibold tracking-tight m-0">{t('setup.title')}</h1>
              <p className="text-[12.5px] mt-1 mb-0" style={{ color: 'var(--text-muted)' }}>
                {t('setup.desc')}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
          >
            {locale === 'zh' ? 'EN' : '中文'}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.gateway')}
              </label>
              <input
                className="field-input font-mono-num"
                value={gateway}
                onChange={(e) => setGateway(e.target.value)}
                required
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
                <input type="checkbox" checked={https} onChange={(e) => setHttps(e.target.checked)} />
                {t('setup.https')}
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.hubName')}
              </label>
              <input className="field-input" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.hubRegion')}
              </label>
              <input className="field-input" value={region} onChange={(e) => setRegion(e.target.value)} required />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.hubHost')}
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
                {t('setup.hubAlias')}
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
                {t('setup.hubMagpie')}
              </label>
              <input
                className="field-input font-mono-num"
                value={magpie}
                onChange={(e) => setMagpie(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.hubCli')}
              </label>
              <input className="field-input font-mono-num" value={cli} onChange={(e) => setCli(e.target.value)} required />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <span>{busy ? t('common.saving') : t('setup.submit')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
