import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Cpu,
  Globe,
  LayoutDashboard,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  SunMoon
} from 'lucide-react'
import type { NodeInspection, Vendor } from '../../shared/contracts.js'
import { useI18n } from '../i18n.tsx'

export type NavPage = 'overview' | 'nodes' | 'providers' | 'models' | 'usage' | 'settings'

type PaletteItem = {
  id: string
  label: string
  meta?: string
  icon: React.ReactNode
  action: () => void
}

export function CommandPalette({
  open,
  onClose,
  nodes,
  vendors,
  onNavigate,
  onSelectNode,
  onSelectVendor,
  onSyncCatalog,
  onOpenOnboard,
  onToggleTheme,
  onToggleLocale
}: {
  open: boolean
  onClose: () => void
  nodes: NodeInspection[]
  vendors: Vendor[]
  onNavigate: (page: NavPage) => void
  onSelectNode: (index: number) => void
  onSelectVendor: (id: string) => void
  onSyncCatalog: () => void
  onOpenOnboard: () => void
  onToggleTheme: () => void
  onToggleLocale: () => void
}) {
  const { t, locale } = useI18n()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setActiveIndex(0)
      setTimeout(() => inputRef.current?.focus(), 10)
    }
  }, [open])

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [
      { id: 'nav-overview', label: t('nav.overview'), meta: 'Page', icon: <LayoutDashboard className="w-4 h-4" />, action: () => onNavigate('overview') },
      { id: 'nav-nodes', label: t('nav.nodes'), meta: 'Page', icon: <Server className="w-4 h-4" />, action: () => onNavigate('nodes') },
      { id: 'nav-providers', label: t('nav.providers'), meta: 'Page', icon: <Cpu className="w-4 h-4" />, action: () => onNavigate('providers') },
      { id: 'nav-models', label: t('nav.models'), meta: 'Page', icon: <Layers className="w-4 h-4" />, action: () => onNavigate('models') },
      { id: 'nav-usage', label: t('nav.usage'), meta: 'Page', icon: <Activity className="w-4 h-4" />, action: () => onNavigate('usage') },
      { id: 'nav-settings', label: t('nav.settings'), meta: 'Page', icon: <Settings className="w-4 h-4" />, action: () => onNavigate('settings') },
      { id: 'act-onboard', label: t('nodes.onboard'), meta: 'Action', icon: <Plus className="w-4 h-4" />, action: onOpenOnboard },
      { id: 'act-sync', label: t('common.sync'), meta: 'Action', icon: <RefreshCw className="w-4 h-4" />, action: onSyncCatalog },
      { id: 'act-theme', label: locale === 'zh' ? '切换浅色 / 深色主题' : 'Toggle Light / Dark Theme', meta: 'Preference', icon: <SunMoon className="w-4 h-4" />, action: onToggleTheme },
      { id: 'act-locale', label: locale === 'zh' ? 'Switch to English' : '切换为简体中文', meta: 'Preference', icon: <Globe className="w-4 h-4" />, action: onToggleLocale }
    ]

    for (const node of nodes) {
      list.push({
        id: `node-${node.index}`,
        label: node.name,
        meta: `${node.region} · ${node.address}`,
        icon: <Server className="w-4 h-4" />,
        action: () => onSelectNode(node.index)
      })
    }

    for (const vendor of vendors) {
      list.push({
        id: `vendor-${vendor.id}`,
        label: vendor.name,
        meta: `${vendor.protocol} · ${vendor.models.length} models`,
        icon: <Cpu className="w-4 h-4" />,
        action: () => onSelectVendor(vendor.id)
      })
    }

    const q = query.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || (item.meta && item.meta.toLowerCase().includes(q))
    )
  }, [nodes, vendors, query, t, locale, onNavigate, onSelectNode, onSelectVendor, onSyncCatalog, onOpenOnboard, onToggleTheme, onToggleLocale])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0))
      } else if (event.key === 'Enter' && items[activeIndex]) {
        event.preventDefault()
        items[activeIndex].action()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, items, activeIndex, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(3px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-lg)'
        }}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('palette.placeholder')}
            className="flex-1 bg-transparent border-none outline-none text-[13.5px]"
            style={{ color: 'var(--text-primary)' }}
          />
          <kbd
            className="text-[11px] font-mono-num px-1.5 py-0.5 rounded border"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
          >
            ESC
          </kbd>
        </div>
        <div className="max-h-[340px] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              {t('palette.noResults')}
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  item.action()
                  onClose()
                }}
                className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left text-[13px] cursor-pointer"
                style={{
                  backgroundColor: idx === activeIndex ? 'var(--bg-hover)' : 'transparent',
                  color: 'var(--text-primary)'
                }}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span style={{ color: 'var(--text-muted)' }}>{item.icon}</span>
                  <span className="truncate font-medium">{item.label}</span>
                </span>
                {item.meta && (
                  <span className="text-[11.5px] font-mono-num shrink-0" style={{ color: 'var(--text-muted)' }}>
                    {item.meta}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
