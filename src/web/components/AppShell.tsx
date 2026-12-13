import React, { useState } from 'react'
import {
  Activity,
  ArrowUpCircle,
  Command,
  Cpu,
  ExternalLink,
  LayoutDashboard,
  Layers,
  Menu,
  Monitor,
  Moon,
  RefreshCw,
  Server,
  Settings,
  Sun,
  X
} from 'lucide-react'
import type { HubStatus } from '../../shared/contracts.js'
import { useI18n } from '../i18n.tsx'
import { useTheme, type ThemePreference } from '../theme.tsx'
import type { NavPage } from './CommandPalette.tsx'

type AppShellProps = {
  page: NavPage
  onNavigate: (page: NavPage) => void
  hubStatus: HubStatus | null
  gatewayDisplay: string
  syncing: boolean
  refreshing: boolean
  upgradingHub: boolean
  manageOpen: boolean
  onSyncCatalog: () => void
  onRefresh: () => void
  onUpgradeHub: () => void
  onToggleManage: () => void
  onOpenPalette: () => void
  driftCount: number
  children: React.ReactNode
}

export function AppShell({
  page,
  onNavigate,
  hubStatus,
  gatewayDisplay,
  syncing,
  refreshing,
  upgradingHub,
  manageOpen,
  onSyncCatalog,
  onRefresh,
  onUpgradeHub,
  onToggleManage,
  onOpenPalette,
  driftCount,
  children
}: AppShellProps) {
  const { t, locale, setLocale } = useI18n()
  const { preference, setPreference } = useTheme()
  const [drawerOpen, setDrawerOpen] = useState(false)

  const pageTitles: Record<NavPage, { title: string; desc: string }> = {
    overview: { title: t('overview.title'), desc: t('overview.desc') },
    nodes: { title: t('nodes.title'), desc: t('nodes.desc') },
    providers: { title: t('providers.title'), desc: t('providers.desc') },
    models: { title: t('models.title'), desc: t('models.desc') },
    usage: { title: t('usage.title'), desc: t('usage.desc') },
    settings: { title: t('settings.title'), desc: t('settings.desc') }
  }

  const navGroups: Array<{
    label: string
    items: Array<{ id: NavPage; label: string; icon: React.ReactNode; badge?: number }>
  }> = [
    {
      label: t('nav.section.control'),
      items: [
        { id: 'overview', label: t('nav.overview'), icon: <LayoutDashboard className="w-4 h-4" /> },
        {
          id: 'nodes',
          label: t('nav.nodes'),
          icon: <Server className="w-4 h-4" />,
          badge: driftCount > 0 ? driftCount : undefined
        }
      ]
    },
    {
      label: t('nav.section.gateway'),
      items: [
        { id: 'providers', label: t('nav.providers'), icon: <Cpu className="w-4 h-4" /> },
        { id: 'models', label: t('nav.models'), icon: <Layers className="w-4 h-4" /> }
      ]
    },
    {
      label: t('nav.section.observability'),
      items: [
        { id: 'usage', label: t('nav.usage'), icon: <Activity className="w-4 h-4" /> },
        { id: 'settings', label: t('nav.settings'), icon: <Settings className="w-4 h-4" /> }
      ]
    }
  ]

  const cycleTheme = (pref: ThemePreference) => setPreference(pref)

  const sidebarContent = (
    <div className="flex flex-col h-full select-none">
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <div className="flex items-center gap-2.5">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-surface)' }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 16.5L11.2 6.5L14.5 11.2L20 5.5L16.5 17.5H4Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold tracking-tight leading-tight">Magpie Fleet</div>
            <div className="text-[11px] font-mono-num truncate" style={{ color: 'var(--text-muted)' }}>
              {gatewayDisplay}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="lg:hidden btn btn-ghost p-1.5"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-5">
        {navGroups.map((group) => (
          <div key={group.label}>
            <div
              className="px-2.5 mb-1.5 text-[11px] font-medium uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = page === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.id)
                      setDrawerOpen(false)
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      boxShadow: active ? 'var(--shadow-sm)' : 'none',
                      border: active ? '1px solid var(--border)' : '1px solid transparent'
                    }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}>
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className="badge badge-warning font-mono-num">{item.badge}</span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 space-y-2.5 border-t" style={{ borderColor: 'var(--border)' }}>
        <div className="subtle-card p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                  backgroundColor: hubStatus?.active ? 'var(--success)' : 'var(--warning)'
                }}
              />
              <span className="text-[12px] font-medium truncate">
                {hubStatus?.name || t('hub.status')}
              </span>
            </div>
            <span className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
              {hubStatus?.version ? `v${hubStatus.version}` : '...'}
            </span>
          </div>
          {hubStatus?.updateAvailable && (
            <button
              type="button"
              onClick={onUpgradeHub}
              disabled={upgradingHub}
              className="w-full btn btn-primary btn-sm justify-center"
            >
              <ArrowUpCircle className="w-3.5 h-3.5" />
              <span>
                {upgradingHub
                  ? t('hub.upgrading')
                  : `${t('hub.upgrade')} (${hubStatus.latestVersion})`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleManage}
            className="w-full btn btn-secondary btn-sm justify-between"
          >
            <span className="truncate">{manageOpen ? t('hub.closeWeb') : t('hub.openWeb')}</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-1.5">
          <div
            className="inline-flex items-center p-0.5 rounded-lg border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
          >
            {(
              [
                ['light', Sun, t('theme.light')],
                ['dark', Moon, t('theme.dark')],
                ['system', Monitor, t('theme.system')]
              ] as const
            ).map(([key, Icon, label]) => (
              <button
                key={key}
                type="button"
                title={label}
                aria-label={label}
                onClick={() => cycleTheme(key)}
                className="p-1.5 rounded-md cursor-pointer transition-colors"
                style={{
                  backgroundColor: preference === key ? 'var(--bg-hover)' : 'transparent',
                  color: preference === key ? 'var(--text-primary)' : 'var(--text-muted)'
                }}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>

          <div
            className="inline-flex items-center p-0.5 rounded-lg border text-[11.5px] font-medium"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
          >
            <button
              type="button"
              onClick={() => setLocale('zh')}
              className="px-2 py-1 rounded-md cursor-pointer"
              style={{
                backgroundColor: locale === 'zh' ? 'var(--bg-hover)' : 'transparent',
                color: locale === 'zh' ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              中文
            </button>
            <button
              type="button"
              onClick={() => setLocale('en')}
              className="px-2 py-1 rounded-md cursor-pointer"
              style={{
                backgroundColor: locale === 'en' ? 'var(--bg-hover)' : 'transparent',
                color: locale === 'en' ? 'var(--text-primary)' : 'var(--text-muted)'
              }}
            >
              EN
            </button>
          </div>
        </div>
      </div>
    </div>
  )

  const current = pageTitles[page]

  return (
    <div className="h-screen w-screen flex overflow-hidden" style={{ backgroundColor: 'var(--bg-shell)' }}>
      <aside className="hidden lg:flex w-[240px] shrink-0 flex-col">{sidebarContent}</aside>

      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.45)' }}
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-[260px] h-full border-r"
            style={{ backgroundColor: 'var(--bg-shell)', borderColor: 'var(--border)' }}
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 lg:p-2.5 lg:pl-0">
        <main
          className="flex-1 flex flex-col min-h-0 lg:rounded-2xl border overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
            boxShadow: 'var(--shadow-sm)'
          }}
        >
          <header
            className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b"
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                className="lg:hidden btn btn-ghost p-1.5"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open navigation"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-[16px] font-semibold tracking-tight m-0 truncate">
                  {current.title}
                </h1>
                <p
                  className="hidden sm:block text-[12px] mt-0.5 mb-0 truncate"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {current.desc}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenPalette}
                className="hidden md:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[12px] cursor-pointer transition-colors"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-muted)'
                }}
              >
                <Command className="w-3.5 h-3.5" />
                <span>{t('common.command')}</span>
                <kbd className="font-mono-num text-[10.5px] opacity-80">Ctrl+K</kbd>
              </button>

              <button
                type="button"
                onClick={onSyncCatalog}
                disabled={syncing}
                className="btn btn-secondary btn-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{syncing ? t('common.syncing') : t('common.sync')}</span>
              </button>

              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                className="btn btn-primary btn-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{t('common.refresh')}</span>
              </button>
            </div>
          </header>

          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5">{children}</div>
        </main>
      </div>
    </div>
  )
}
